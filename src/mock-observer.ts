import type { Observer, RunContext, StepContext } from '@noetaris/harness'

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
}
