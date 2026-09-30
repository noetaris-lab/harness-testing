import { randomUUID } from 'node:crypto'
import { isForkDef, type Harness, type LoopNode } from '@noetaris/harness'

// -----------------------------------------------------------------------
// Public interfaces
// -----------------------------------------------------------------------

/**
 * Options for {@link runStep}.
 *
 * @template S  - User-defined state type
 * @template Ctx - User-defined context type (slot shape)
 */
export interface RunStepOptions<S, Ctx> {
  /** User-defined context slots — passed through to the step's ctx argument. */
  slots: Ctx
  /** Initial state snapshot passed to the step as its first argument. */
  state: Partial<S>
  /**
   * Pre-loaded interrupt responses, keyed by interrupt ID.
   * When a step calls `ctx.interrupt(prompt, id)` and this map contains the key,
   * the response is returned immediately (replay mode).
   * When the key is absent, the interrupt is captured and execution stops
   * (pause mode — `StepResult.interrupted` is populated).
   */
  interruptResponses?: Record<string, unknown>
  /** Session ID injected as `ctx.sessionId`. Defaults to `"test-session"`. */
  sessionId?: string
  /** Agent ID injected as `ctx.agentId`. Defaults to `"test-agent"`. */
  agentId?: string
  /**
   * Run ID injected as `ctx.runId`.
   * Defaults to a new `crypto.randomUUID()` value per call.
   */
  runId?: string
  /**
   * Abort signal injected as `ctx.signal`.
   * Defaults to a signal that never aborts.
   */
  signal?: AbortSignal
}

/**
 * The outcome of a {@link runStep} call.
 *
 * Exactly one of `state`, `interrupted`, or `error` is non-null per call.
 *
 * @template S - User-defined state type
 */
export interface StepResult<S> {
  /** Partial state update returned by the step. Null if interrupted or errored. */
  state: Partial<S> | null
  /** Interrupt capture. Non-null only when step paused via ctx.interrupt(). */
  interrupted: { interruptId: string; prompt: unknown } | null
  /** Error thrown by the step. Non-null only when step threw a non-interrupt error. */
  error: Error | null
  /** All events emitted by `ctx.emit()` during the step, in call order. */
  events: Array<{ name: string; payload: unknown }>
}

/**
 * Options for {@link runRoute}.
 *
 * @template S - User-defined state type
 */
export interface RunRouteOptions<S> {
  /** State snapshot passed to the route function. */
  state: Partial<S>
}

// -----------------------------------------------------------------------
// Error classes
// -----------------------------------------------------------------------

/** Thrown when the step name does not exist in the harness loop definition. */
export class StepNotFoundError extends Error {
  constructor(stepName: string) {
    super(`step not found in loop definition: "${stepName}"`)
    this.name = 'StepNotFoundError'
  }
}

/** Thrown by {@link runStep} when the named step has no `run` function (decision-only step). */
export class NoRunFunctionError extends Error {
  constructor(stepName: string) {
    super(`step "${stepName}" has no run function — it is a decision-only step`)
    this.name = 'NoRunFunctionError'
  }
}

/** Thrown by {@link runRoute} when the named step has no `route` function. */
export class NoRouteFunctionError extends Error {
  constructor(stepName: string) {
    super(`step "${stepName}" has no route function`)
    this.name = 'NoRouteFunctionError'
  }
}

// -----------------------------------------------------------------------
// Internal interrupt signal — module-private, not exported
// -----------------------------------------------------------------------

class InterruptSignal extends Error {
  readonly interruptId: string
  readonly prompt: unknown

  constructor(interruptId: string, prompt: unknown) {
    super(`interrupt: ${interruptId}`)
    this.name = 'InterruptSignal'
    this.interruptId = interruptId
    this.prompt = prompt
  }
}

// -----------------------------------------------------------------------
// Internal helpers
// -----------------------------------------------------------------------

function makeInterruptFn(
  responses: Record<string, unknown> | undefined,
  autoCounter: { count: number },
): (prompt: unknown, id?: string) => Promise<unknown> {
  return async (prompt: unknown, id?: string): Promise<unknown> => {
    const effectiveId = id !== undefined ? id : `$auto:${autoCounter.count++}`
    if (responses !== undefined && effectiveId in responses) {
      return responses[effectiveId]
    }
    throw new InterruptSignal(effectiveId, prompt)
  }
}

function makeEmitFn(
  events: Array<{ name: string; payload: unknown }>,
): (name: string, payload?: unknown) => void {
  return (name: string, payload?: unknown): void => {
    events.push({ name, payload })
  }
}

/**
 * Recursively locate a named node anywhere in the loop's nested structure — top-level steps,
 * a fork itself (by its own name), or a step declared inside any of its branches, at any depth.
 * Step names (and fork names) are globally unique across the whole nested structure — enforced
 * by the validator — so a flat name search is unambiguous regardless of nesting.
 */
function findNode(nodes: readonly LoopNode[], stepName: string): LoopNode | undefined {
  for (const node of nodes) {
    if (node.name === stepName) {
      return node
    }
    if (isForkDef(node)) {
      for (const branch of node.branches) {
        const found = findNode(branch.definition.steps, stepName)
        if (found !== undefined) {
          return found
        }
      }
    }
  }
  return undefined
}

/** ctx.within under runStep: there is no observer, so the callback just runs. */
function passthroughWithin<T>(_type: string, _payload: unknown, fn: () => Promise<T>): Promise<T> {
  return fn()
}

function makeNoopKeepAlive(): (options?: { every: number }) => Promise<void> | (() => void) {
  return function keepAlive(options?: { every: number }): Promise<void> | (() => void) {
    if (options !== undefined && typeof options === 'object' && 'every' in options) {
      // background mode — return a no-op stop function
      return function stop(): void { /* no-op */ }
    }
    // one-shot mode — return a resolved promise
    return Promise.resolve()
  }
}

// -----------------------------------------------------------------------
// Public functions
// -----------------------------------------------------------------------

/**
 * Execute a single named step in isolation using a synthetic ctx.
 * Always resolves — interrupt pauses and step errors are captured in {@link StepResult}.
 *
 * @template S   - User-defined state type
 * @template Ctx - User-defined context type (slot shape)
 */
export async function runStep<S, Ctx>(
  harness: Harness<Ctx, S, any, any>, // any: Req and Run are not relevant for step isolation
  stepName: string,
  options: RunStepOptions<S, Ctx>,
): Promise<StepResult<S>> {
  // setup-time: propagates LoopNotDefinedError if loop not yet defined
  const def = harness.definition()

  const node = findNode(def.steps, stepName)
  if (node === undefined) {
    throw new StepNotFoundError(stepName)
  }

  // a fork has no run function of its own — same "decision-only node" treatment as a
  // step with no run, just via a structural node type rather than an undefined field
  if (isForkDef(node)) {
    throw new NoRunFunctionError(stepName)
  }
  const step = node

  if (step.run === undefined) {
    throw new NoRunFunctionError(stepName)
  }

  const events: Array<{ name: string; payload: unknown }> = []
  const autoCounter = { count: 0 }
  const interruptFn = makeInterruptFn(options.interruptResponses, autoCounter)
  const emitFn = makeEmitFn(events)
  const keepAliveFn = makeNoopKeepAlive()

  // build synthetic ctx: slots spread first, framework fields override after
  const ctx = {
    ...options.slots,
    agentId: options.agentId ?? 'test-agent',
    sessionId: options.sessionId ?? 'test-session',
    runId: options.runId ?? randomUUID(),
    signal: options.signal ?? new AbortController().signal,
    interrupt: interruptFn,
    emit: emitFn,
    within: passthroughWithin,
    keepAlive: keepAliveFn,
  }

  // build step state with framework fields injected
  const stepState = {
    $error: null,
    $interrupt: null,
    ...options.state,
  } as Parameters<typeof step.run>[0]

  try {
    const stateUpdate = await step.run(stepState, ctx as Parameters<typeof step.run>[1])
    return {
      state: stateUpdate as Partial<S>,
      interrupted: null,
      error: null,
      events,
    }
  } catch (thrown: unknown) {
    if (thrown instanceof InterruptSignal) {
      return {
        state: null,
        interrupted: { interruptId: thrown.interruptId, prompt: thrown.prompt },
        error: null,
        events,
      }
    }

    const error = thrown instanceof Error ? thrown : new Error(String(thrown))
    return {
      state: null,
      interrupted: null,
      error,
      events,
    }
  }
}

/**
 * Invoke the `route` function of a named step synchronously with a synthetic state snapshot.
 *
 * @template S   - User-defined state type
 * @template Ctx - User-defined context type (slot shape)
 */
export function runRoute<S, Ctx>(
  harness: Harness<Ctx, S, any, any>, // any: Req and Run are not relevant for route testing
  stepName: string,
  options: RunRouteOptions<S>,
): string {
  // setup-time: propagates LoopNotDefinedError if loop not yet defined
  const def = harness.definition()

  const node = findNode(def.steps, stepName)
  if (node === undefined) {
    throw new StepNotFoundError(stepName)
  }

  // a fork has no route function of its own — same treatment as runStep's fork/run case
  if (isForkDef(node)) {
    throw new NoRouteFunctionError(stepName)
  }
  const step = node

  if (step.route === undefined) {
    throw new NoRouteFunctionError(stepName)
  }

  // inject $interrupt: null as default; $error is excluded per RouteFn<S> signature
  const routeState = { $interrupt: null, ...options.state } as Parameters<typeof step.route>[0]
  return step.route(routeState)
}
