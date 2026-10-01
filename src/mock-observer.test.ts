import { describe, it, expect, expectTypeOf } from 'vitest'
import { createHarness, createAgent, composeObservers } from '@noetaris/harness'
import type { SessionStore, StoredRun } from '@noetaris/harness'
import { MockObserver, type OnRunEndCall } from './mock-observer.js'

// -----------------------------------------------------------------------
// Minimal hand-rolled SessionStore stub for integration tests
// -----------------------------------------------------------------------

function makeStubStore(): SessionStore {
  const records = new Map<string, StoredRun>()
  return {
    load: async (_agentId: string, sessionId: string): Promise<StoredRun | null> => {
      return records.get(sessionId) ?? null
    },
    save: async (_agentId: string, sessionId: string, run: StoredRun): Promise<void> => {
      records.set(sessionId, run)
    },
  }
}

// -----------------------------------------------------------------------
// Minimal harness factory for integration tests
// -----------------------------------------------------------------------

function makeMinimalHarness() {
  return createHarness<Record<string, never>>()({})
    .loop((l) => {
      l.start()
        .step('think', {
          run: async () => ({}),
          route: () => 'done',
        })
        .on('done')
        .end()
    })
}

// -----------------------------------------------------------------------
// Group 1: Construction
// -----------------------------------------------------------------------

describe('MockObserver', () => {

  describe('construction', () => {

    it('has all seven calls arrays empty after construction', () => {
      // arrange / act
      const obs = new MockObserver()

      // assert
      expect(obs.calls.onRunStart).toEqual([])
      expect(obs.calls.onRunEnd).toEqual([])
      expect(obs.calls.onStepStart).toEqual([])
      expect(obs.calls.onStepEnd).toEqual([])
      expect(obs.calls.onStepError).toEqual([])
      expect(obs.calls.onInterrupt).toEqual([])
      expect(obs.calls.onEvent).toEqual([])
    })

  })

  // -----------------------------------------------------------------------
  // Group 2: Recording lifecycle calls
  // -----------------------------------------------------------------------

  describe('recording lifecycle calls', () => {

    it('records ctx when onRunStart is called', () => {
      // arrange
      const obs = new MockObserver()
      const ctx = { agentId: 'a', sessionId: 's', runId: 'r' }

      // act
      obs.onRunStart(ctx)

      // assert
      expect(obs.calls.onRunStart).toHaveLength(1)
      expect(obs.calls.onRunStart[0]).toEqual({ ctx: { agentId: 'a', sessionId: 's', runId: 'r' } })
    })

    it('records ctx and event when onRunEnd is called', () => {
      // arrange
      const obs = new MockObserver()
      const ctx = { agentId: 'a', sessionId: 's', runId: 'r' }
      const event = { signal: 'done', durationMs: 42 }

      // act
      obs.onRunEnd(ctx, event)

      // assert
      expect(obs.calls.onRunEnd).toHaveLength(1)
      expect(obs.calls.onRunEnd[0]).toEqual({ ctx, event: { signal: 'done', durationMs: 42 } })
    })

    it('accumulates multiple onStepStart calls in call order', () => {
      // arrange
      const obs = new MockObserver()
      const ctx1 = { agentId: 'a', sessionId: 's', runId: 'r', stepName: 'step1' }
      const ctx2 = { agentId: 'a', sessionId: 's', runId: 'r', stepName: 'step2' }

      // act
      obs.onStepStart(ctx1)
      obs.onStepStart(ctx2)

      // assert
      expect(obs.calls.onStepStart).toHaveLength(2)
      expect(obs.calls.onStepStart[0]!.ctx).toBe(ctx1)
      expect(obs.calls.onStepStart[1]!.ctx).toBe(ctx2)
    })

    it('records ctx and event when onStepEnd is called', () => {
      // arrange
      const obs = new MockObserver()
      const ctx = { agentId: 'a', sessionId: 's', runId: 'r', stepName: 'think' }

      // act
      obs.onStepEnd(ctx, { durationMs: 10 })

      // assert
      expect(obs.calls.onStepEnd).toHaveLength(1)
      expect(obs.calls.onStepEnd[0]).toEqual({ ctx, event: { durationMs: 10 } })
    })

    it('stores the original error instance by reference in onStepError', () => {
      // arrange
      const obs = new MockObserver()
      const ctx = { agentId: 'a', sessionId: 's', runId: 'r', stepName: 'act' }
      const err = new Error('boom')

      // act
      obs.onStepError(ctx, { error: err, durationMs: 5 })

      // assert
      expect(obs.calls.onStepError).toHaveLength(1)
      expect(obs.calls.onStepError[0]!.event.error).toBe(err)
      expect(obs.calls.onStepError[0]!.event.durationMs).toBe(5)
    })

    it('records ctx and event when onInterrupt is called', () => {
      // arrange
      const obs = new MockObserver()
      const ctx = { agentId: 'a', sessionId: 's', runId: 'r', stepName: 'ask' }

      // act
      obs.onInterrupt(ctx, { prompt: 'Choose?', interruptId: 'lang' })

      // assert
      expect(obs.calls.onInterrupt).toHaveLength(1)
      expect(obs.calls.onInterrupt[0]!.event).toEqual({ prompt: 'Choose?', interruptId: 'lang' })
      expect(obs.calls.onInterrupt[0]!.ctx).toBe(ctx)
    })

    it('records ctx, name, and payload when onEvent is called', () => {
      // arrange
      const obs = new MockObserver()
      const ctx = { agentId: 'a', sessionId: 's', runId: 'r', stepName: 'think' }

      // act
      obs.onEvent(ctx, 'llm.response', { tokens: 42 })

      // assert
      expect(obs.calls.onEvent).toHaveLength(1)
      expect(obs.calls.onEvent[0]).toEqual({ ctx, name: 'llm.response', payload: { tokens: 42 } })
    })

    it('stores undefined payload when onEvent is called with undefined', () => {
      // arrange
      const obs = new MockObserver()
      const ctx = { agentId: 'a', sessionId: 's', runId: 'r', stepName: 'think' }

      // act
      obs.onEvent(ctx, 'tool.call', undefined)

      // assert
      expect(obs.calls.onEvent[0]!.payload).toBeUndefined()
    })

  })

  describe('onRunEnd error', () => {

    it('types the recorded and accepted event with an optional unknown error', () => {
      type RunEndEvent = { signal: string; durationMs: number; error?: unknown }
      expectTypeOf<OnRunEndCall['event']>().toEqualTypeOf<RunEndEvent>()
      expectTypeOf<Parameters<MockObserver['onRunEnd']>[1]>().toEqualTypeOf<RunEndEvent>()
    })

    it('records the run error as passed', () => {
      // arrange
      const obs = new MockObserver()
      const failure = new Error('step failed')

      // act
      obs.onRunEnd({ agentId: 'a', sessionId: 's', runId: 'r' }, { signal: '$error', durationMs: 1, error: failure })

      // assert
      expect(obs.calls.onRunEnd[0]!.event.error).toBe(failure)
    })

    it.each([
      ['without an error', { signal: 'done', durationMs: 1 }, false],
      ['with an undefined error', { signal: '$error', durationMs: 1, error: undefined }, true],
    ])('keeps the error key as passed for an event %s', (_name, event, hasError) => {
      // arrange
      const obs = new MockObserver()

      // act
      obs.onRunEnd({ agentId: 'a', sessionId: 's', runId: 'r' }, event)

      // assert
      expect('error' in obs.calls.onRunEnd[0]!.event).toBe(hasError)
    })
  })

  // -----------------------------------------------------------------------
  // Group 3: events() filter
  // -----------------------------------------------------------------------

  describe('events() filter', () => {

    it('returns only matching payloads in emission order', () => {
      // arrange
      const obs = new MockObserver()
      const ctx = { agentId: 'a', sessionId: 's', runId: 'r', stepName: 'think' }
      const p1 = { tokens: 10 }
      const p2 = { toolName: 'search' }
      const p3 = { tokens: 20 }
      obs.onEvent(ctx, 'llm.response', p1)
      obs.onEvent(ctx, 'tool.call', p2)
      obs.onEvent(ctx, 'llm.response', p3)

      // act
      const result = obs.events('llm.response')

      // assert
      expect(result).toHaveLength(2)
      expect(result[0]).toBe(p1)
      expect(result[1]).toBe(p3)
    })

    it('returns empty array when no events match the name', () => {
      // arrange
      const obs = new MockObserver()
      const ctx = { agentId: 'a', sessionId: 's', runId: 'r', stepName: 'think' }
      obs.onEvent(ctx, 'tool.call', { toolName: 'search' })

      // act
      const result = obs.events('llm.response')

      // assert
      expect(result).toEqual([])
    })

    it('returns a new array copy each call — mutations do not affect subsequent calls', () => {
      // arrange
      const obs = new MockObserver()
      const ctx = { agentId: 'a', sessionId: 's', runId: 'r', stepName: 'think' }
      const p1 = { tokens: 10 }
      const p2 = { tokens: 20 }
      obs.onEvent(ctx, 'llm.response', p1)
      obs.onEvent(ctx, 'llm.response', p2)

      // act
      const first = obs.events('llm.response')
      first.push('mutated')
      const second = obs.events('llm.response')

      // assert
      expect(second).toHaveLength(2)
      expect(second[0]).toBe(p1)
      expect(second[1]).toBe(p2)
    })

  })

  // -----------------------------------------------------------------------
  // Group 4: reset()
  // -----------------------------------------------------------------------

  describe('reset()', () => {

    it('clears all seven arrays after reset', () => {
      // arrange
      const obs = new MockObserver()
      const runCtx = { agentId: 'a', sessionId: 's', runId: 'r' }
      const stepCtx = { agentId: 'a', sessionId: 's', runId: 'r', stepName: 'think' }
      obs.onRunStart(runCtx)
      obs.onRunEnd(runCtx, { signal: 'done', durationMs: 1 })
      obs.onStepStart(stepCtx)
      obs.onStepEnd(stepCtx, { durationMs: 1 })
      obs.onStepError(stepCtx, { error: new Error('e'), durationMs: 1 })
      obs.onInterrupt(stepCtx, { prompt: 'Q?', interruptId: 'q' })
      obs.onEvent(stepCtx, 'ev', 1)

      // act
      obs.reset()

      // assert
      expect(obs.calls.onRunStart).toEqual([])
      expect(obs.calls.onRunEnd).toEqual([])
      expect(obs.calls.onStepStart).toEqual([])
      expect(obs.calls.onStepEnd).toEqual([])
      expect(obs.calls.onStepError).toEqual([])
      expect(obs.calls.onInterrupt).toEqual([])
      expect(obs.calls.onEvent).toEqual([])
      expect(obs.events('ev')).toEqual([])
    })

    it('re-accumulates calls from zero after reset', () => {
      // arrange
      const obs = new MockObserver()
      const runCtx = { agentId: 'a', sessionId: 's', runId: 'r' }
      obs.onRunStart(runCtx)
      obs.reset()

      // act
      obs.onRunStart(runCtx)

      // assert
      expect(obs.calls.onRunStart).toHaveLength(1)
      expect(obs.calls.onRunStart[0]).toEqual({ ctx: runCtx })
    })

    it('reset replaces arrays — references held before reset are not cleared', () => {
      // arrange
      const obs = new MockObserver()
      const runCtx = { agentId: 'a', sessionId: 's', runId: 'r' }
      obs.onRunStart(runCtx)
      const snapshot = obs.calls.onRunStart

      // act
      obs.reset()

      // assert
      expect(snapshot).toHaveLength(1)
      expect(obs.calls.onRunStart).toEqual([])
      expect(obs.calls.onRunStart).not.toBe(snapshot)
    })

  })

  // -----------------------------------------------------------------------
  // Group 5: Lifecycle methods never throw
  // -----------------------------------------------------------------------

  describe('lifecycle methods never throw', () => {

    it('all seven lifecycle methods complete without throwing', () => {
      // arrange
      const obs = new MockObserver()
      const runCtx = { agentId: 'a', sessionId: 's', runId: 'r' }
      const stepCtx = { agentId: 'a', sessionId: 's', runId: 'r', stepName: 'think' }

      // act / assert
      expect(() => obs.onRunStart(runCtx)).not.toThrow()
      expect(() => obs.onRunEnd(runCtx, { signal: 'done', durationMs: 0 })).not.toThrow()
      expect(() => obs.onStepStart(stepCtx)).not.toThrow()
      expect(() => obs.onStepEnd(stepCtx, { durationMs: 0 })).not.toThrow()
      expect(() => obs.onStepError(stepCtx, { error: new Error('e'), durationMs: 0 })).not.toThrow()
      expect(() => obs.onInterrupt(stepCtx, { prompt: null, interruptId: 'i' })).not.toThrow()
      expect(() => obs.onEvent(stepCtx, 'ev', undefined)).not.toThrow()
    })

  })

  // -----------------------------------------------------------------------
  // Group 6: Integration — Observer contract with a real agent
  // -----------------------------------------------------------------------

  describe('integration — Observer contract with a real agent', () => {

    it('records paired run and step calls when wired into a real agent run', async () => {
      // arrange
      const harness = makeMinimalHarness()
      const sessionStore = makeStubStore()
      const obs = new MockObserver()
      const agent = createAgent('test-agent', harness, {})

      // act
      await agent.run({}, { sessionId: 'test-session', observer: obs })

      // assert
      expect(obs.calls.onRunStart).toHaveLength(1)
      expect(obs.calls.onRunEnd).toHaveLength(1)
      expect(obs.calls.onRunEnd[0]!.event.signal).toBe('done')
      expect(obs.calls.onStepStart).toHaveLength(1)
      expect(obs.calls.onStepEnd).toHaveLength(1)
      expect(obs.calls.onStepStart.length).toBe(obs.calls.onStepEnd.length)
      expect(obs.calls.onStepError).toHaveLength(0)

      // use sessionStore to avoid unused variable warning
      void sessionStore
    })

    it('receives same calls when used inside composeObservers', async () => {
      // arrange
      const harness = makeMinimalHarness()
      const obs = new MockObserver()
      const noop = new MockObserver()
      const composed = composeObservers([obs, noop])
      const agent = createAgent('test-agent', harness, {})

      // act
      await agent.run({}, { sessionId: 'test-session-2', observer: composed })

      // assert
      expect(obs.calls.onRunStart).toHaveLength(1)
      expect(obs.calls.onRunEnd).toHaveLength(1)
      expect(obs.calls.onStepStart).toHaveLength(1)
      expect(obs.calls.onStepEnd).toHaveLength(1)
    })

  })

})
