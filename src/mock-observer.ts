import type { Observer, RunContext, StepContext, StepSettledEvent } from '@noetaris/harness'

// -----------------------------------------------------------------------
// Call record shapes — one per Observer method
// -----------------------------------------------------------------------

/** Record of one onRunStart call. */
export interface OnRunStartCall {
  ctx: RunContext
}

/** Record of one onRunEnd call. */
export interface OnRunEndCall {
  ctx: RunContext
  /** The event as the harness passed it: `error` is present when the run ended with an error. */
  event: { signal: string; durationMs: number; error?: unknown }
}

/** Record of one onStepStart call. */
export interface OnStepStartCall {
  ctx: StepContext
}

/** Record of one onStepEnd call. */
export interface OnStepEndCall {
  ctx: StepContext
  event: { durationMs: number }
}

/** Record of one onStepError call. */
export interface OnStepErrorCall {
  ctx: StepContext
  event: { error: unknown; durationMs: number }
}

/** Record of one onInterrupt call. */
export interface OnInterruptCall {
  ctx: StepContext
  event: { prompt: unknown; interruptId: string }
}

/** Record of one onEvent call. */
export interface OnEventCall {
  ctx: StepContext
  name: string
  payload: unknown
}

/**
 * Record of one onStepSettled call. When the step returned an update, `event.update` is a copy
 * taken when the step settled: each top-level key is copied with `structuredClone`, and a key
 * whose value can't be cloned (a function, for example) keeps its reference. Compare it with
 * `toEqual`, not `toBe`; class instances come back as plain objects.
 */
export interface OnStepSettledCall {
  ctx: StepContext
  event: StepSettledEvent
}

function copyUpdate(update: Record<string, unknown>): Record<string, unknown> {
  const copy: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(update)) {
    try {
      copy[key] = structuredClone(value)
    } catch {
      copy[key] = value
    }
  }
  return copy
}

function sameScope(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((name, i) => name === b[i])
}

// -----------------------------------------------------------------------
// MockObserver
// -----------------------------------------------------------------------

/**
 * Test double implementing {@link Observer}.
 * Records all lifecycle calls for assertion in unit and integration tests.
 *
 * @example
 * ```ts
 * const obs = new MockObserver()
 * await agent.run({}, { observer: obs })
 * expect(obs.calls.onRunStart).toHaveLength(1)
 * expect(obs.events('llm.response')).toHaveLength(1)
 * ```
 */
export class MockObserver implements Observer {
  /**
   * Typed arrays of recorded calls, one per Observer lifecycle method.
   * Populated in call order. Never null — arrays are always present even if empty.
   */
  calls: {
    onRunStart:  OnRunStartCall[]
    onRunEnd:    OnRunEndCall[]
    onStepStart: OnStepStartCall[]
    onStepEnd:   OnStepEndCall[]
    onStepError: OnStepErrorCall[]
    onInterrupt: OnInterruptCall[]
    onEvent:     OnEventCall[]
    onStepSettled: OnStepSettledCall[]
  }

  constructor() {
    this.calls = {
      onRunStart: [],
      onRunEnd: [],
      onStepStart: [],
      onStepEnd: [],
      onStepError: [],
      onInterrupt: [],
      onEvent: [],
      onStepSettled: [],
    }
  }

  /**
   * Filter onEvent records by event name.
   *
   * @param name - The event name to filter on (must be an exact match).
   * @returns An array of payload values for all onEvent calls with this name,
   *   in the order they were emitted. Returns an empty array when no events match.
   */
  events(name: string): unknown[] {
    return this.calls.onEvent
      .filter(c => c.name === name)
      .map(c => c.payload)
  }

  /**
   * Filter onStepSettled records by the scope the step ran in.
   *
   * @param branchPath - The branch path to match exactly (outermost branch first); `[]`, the
   *   default, is the top level, fork nodes included. A nested branch's steps don't match their
   *   enclosing branch's path.
   * @returns A new array of the matching records, in call order, across every run this observer
   *   saw (tell runs apart with `ctx.runId`). Empty when no step ran in that scope.
   */
  settled(branchPath: readonly string[] = []): OnStepSettledCall[] {
    return this.calls.onStepSettled.filter(c => sameScope(c.ctx.branchPath ?? [], branchPath))
  }

  /**
   * Clear all recorded calls.
   * Resets every array in calls to empty.
   */
  reset(): void {
    this.calls = {
      onRunStart: [],
      onRunEnd: [],
      onStepStart: [],
      onStepEnd: [],
      onStepError: [],
      onInterrupt: [],
      onEvent: [],
      onStepSettled: [],
    }
  }

  onRunStart(ctx: RunContext): void {
    this.calls.onRunStart.push({ ctx })
  }

  onRunEnd(ctx: RunContext, event: { signal: string; durationMs: number; error?: unknown }): void {
    this.calls.onRunEnd.push({ ctx, event })
  }

  onStepStart(ctx: StepContext): void {
    this.calls.onStepStart.push({ ctx })
  }

  onStepEnd(ctx: StepContext, event: { durationMs: number }): void {
    this.calls.onStepEnd.push({ ctx, event })
  }

  onStepError(ctx: StepContext, event: { error: unknown; durationMs: number }): void {
    this.calls.onStepError.push({ ctx, event })
  }

  onInterrupt(ctx: StepContext, event: { prompt: unknown; interruptId: string }): void {
    this.calls.onInterrupt.push({ ctx, event })
  }

  onEvent(ctx: StepContext, name: string, payload: unknown): void {
    this.calls.onEvent.push({ ctx, name, payload })
  }

  onStepSettled(ctx: StepContext, event: StepSettledEvent): void {
    const recorded = event.update === undefined ? event : { ...event, update: copyUpdate(event.update) }
    this.calls.onStepSettled.push({ ctx, event: recorded })
  }
}
