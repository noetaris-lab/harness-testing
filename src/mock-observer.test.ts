import { describe, it, expect, expectTypeOf } from 'vitest'
import { createHarness, createAgent, composeObservers } from '@noetaris/harness'
import type { SessionStore, StepContext, StepSettledEvent, StoredRun } from '@noetaris/harness'
import { MockObserver, type OnRunEndCall, type OnStepSettledCall } from './mock-observer.js'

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

    it('has all eight calls arrays empty after construction', () => {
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
      expect(obs.calls.onStepSettled).toEqual([])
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

    it('clears all eight arrays after reset', () => {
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
      obs.onStepSettled(stepCtx, { outcome: 'ok', durationMs: 1, next: { kind: 'end' } })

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
      expect(obs.calls.onStepSettled).toEqual([])
      expect(obs.settled()).toEqual([])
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

    it('all eight lifecycle methods complete without throwing', () => {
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
      expect(() => obs.onStepSettled(stepCtx, {
        outcome: 'ok', durationMs: 0, next: { kind: 'end' }, update: { fn: () => 1, list: [[1]] },
      })).not.toThrow()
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


  // -----------------------------------------------------------------------
  // Group 7: onStepSettled
  // -----------------------------------------------------------------------

  describe('onStepSettled', () => {

    const stepCtx = (stepName: string, branchPath?: readonly string[]): StepContext =>
      ({ agentId: 'a', sessionId: 's', runId: 'r', stepName, ...(branchPath !== undefined ? { branchPath } : {}) })

    it('records ctx by reference and the event fields', () => {
      // arrange
      const obs = new MockObserver()
      const ctx = stepCtx('think')

      // act
      obs.onStepSettled(ctx, { outcome: 'ok', durationMs: 5, signal: 'go', next: { kind: 'step', name: 'act' }, update: { n: 1 } })

      // assert
      expect(obs.calls.onStepSettled).toHaveLength(1)
      expect(obs.calls.onStepSettled[0]!.ctx).toBe(ctx)
      expect(obs.calls.onStepSettled[0]!.event).toEqual({
        outcome: 'ok', durationMs: 5, signal: 'go', next: { kind: 'step', name: 'act' }, update: { n: 1 },
      })
    })

    it('keeps the event as passed when it has no update', () => {
      // arrange
      const obs = new MockObserver()
      const event: StepSettledEvent = { outcome: 'ok', durationMs: 1, next: { kind: 'end' } }

      // act
      obs.onStepSettled(stepCtx('route-only'), event)

      // assert
      const recorded = obs.calls.onStepSettled[0]!.event
      expect(recorded).toBe(event)
      expect('update' in recorded).toBe(false)
    })

    it('copies the update when the step settles', () => {
      // arrange
      const obs = new MockObserver()
      const list = [1]
      const map = new Map([['k', 1]])
      const update = { list, when: new Date(0), map }

      // act
      obs.onStepSettled(stepCtx('think'), { outcome: 'ok', durationMs: 1, next: { kind: 'end' }, update })
      list.push(2)
      map.set('k', 2)

      // assert
      const recorded = obs.calls.onStepSettled[0]!.event.update!
      expect(recorded).not.toBe(update)
      expect(recorded['list']).toEqual([1])
      expect((recorded['map'] as Map<string, number>).get('k')).toBe(1) // as: the test wrote a Map under this key
      expect(recorded['when']).toBeInstanceOf(Date)
      expect((recorded['when'] as Date).getTime()).toBe(0) // as: checked to be a Date on the line above
    })

    it('keeps the reference of a key it cannot clone and copies the others', () => {
      // arrange
      const obs = new MockObserver()
      const fn = () => 1
      const list = [1]

      // act
      obs.onStepSettled(stepCtx('think'), { outcome: 'ok', durationMs: 1, next: { kind: 'end' }, update: { fn, list } })
      list.push(2)

      // assert
      const recorded = obs.calls.onStepSettled[0]!.event.update!
      expect(recorded['fn']).toBe(fn)
      expect(recorded['list']).toEqual([1])
    })

    it('keeps error, interrupt and fork by reference', () => {
      // arrange
      const obs = new MockObserver()
      const error = new Error('boom')
      const fork = { branches: [{ name: 'x', status: 'done' as const, touchedKeys: ['k'] }] }
      const interrupt = { interruptId: 'q1', prompt: { ask: 'ok?' } }

      // act
      obs.onStepSettled(stepCtx('fan'), { outcome: 'error', durationMs: 1, next: { kind: 'pause' }, error, fork, update: { k: 1 } })
      obs.onStepSettled(stepCtx('ask'), { outcome: 'interrupt', durationMs: 1, next: { kind: 'pause' }, interrupt })

      // assert
      expect(obs.calls.onStepSettled[0]!.event.error).toBe(error)
      expect(obs.calls.onStepSettled[0]!.event.fork).toBe(fork)
      expect(obs.calls.onStepSettled[1]!.event.interrupt).toBe(interrupt)
    })

  })

  // -----------------------------------------------------------------------
  // Group 8: settled() filter
  // -----------------------------------------------------------------------

  describe('settled()', () => {

    function observed(): MockObserver {
      const obs = new MockObserver()
      const settle = (stepName: string, branchPath?: readonly string[]): void =>
        obs.onStepSettled(
          { agentId: 'a', sessionId: 's', runId: 'r', stepName, ...(branchPath !== undefined ? { branchPath } : {}) },
          { outcome: 'ok', durationMs: 1, next: { kind: 'end' } },
        )
      settle('a')
      settle('x1', ['x'])
      settle('y1', ['y'])
      settle('i1', ['x', 'i1'])
      settle('x2', ['x'])
      settle('fan')
      return obs
    }
    const names = (calls: OnStepSettledCall[]): string[] => calls.map(c => c.ctx.stepName)

    it('returns top-level steps by default', () => {
      // arrange
      const obs = observed()

      // act / assert
      expect(names(obs.settled())).toEqual(['a', 'fan'])
      expect(names(obs.settled([]))).toEqual(['a', 'fan'])
    })

    it('matches the scope exactly', () => {
      // arrange
      const obs = observed()

      // act / assert
      expect(names(obs.settled(['x']))).toEqual(['x1', 'x2'])
      expect(names(obs.settled(['x', 'i1']))).toEqual(['i1'])
      expect(names(obs.settled(['y']))).toEqual(['y1'])
    })

    it('returns a new array of the recorded calls', () => {
      // arrange
      const obs = observed()

      // act
      const inX = obs.settled(['x'])
      inX.push(inX[0]!)

      // assert
      expect(inX[0]).toBe(obs.calls.onStepSettled[1])
      expect(obs.calls.onStepSettled).toHaveLength(6)
      expect(obs.settled(['x'])).toHaveLength(2)
    })

    it('returns an empty array for a scope with no steps', () => {
      // arrange
      const obs = observed()

      // act / assert
      expect(obs.settled(['z'])).toEqual([])
      expect(obs.settled(['x', 'nope'])).toEqual([])
    })

  })

  // -----------------------------------------------------------------------
  // Group 9: onStepSettled with a real agent
  // -----------------------------------------------------------------------

  describe('onStepSettled with a real agent', () => {

    type S = Record<string, unknown>

    it('records the path, signals, next steps and updates of a linear agent', async () => {
      // arrange
      const harness = createHarness<Record<string, never>>()({}).loop((l: any) => { // any: loop builder inferred per harness
        l.start()
          .step('a', { run: async () => ({ a: 1 }), route: () => 'go' })
          .on('go').to('b')
          .step('b', { run: async () => ({ b: 2 }) })
          .step('c', { run: async () => ({ c: 3 }), route: () => 'done' })
          .on('done').end()
      })
      const obs = new MockObserver()

      // act
      await createAgent('linear', harness, {}).run({}, { observer: obs })

      // assert
      const steps = obs.settled()
      expect(steps.map(c => c.ctx.stepName)).toEqual(['a', 'b', 'c'])
      expect(steps.map(c => c.event.outcome)).toEqual(['ok', 'ok', 'ok'])
      expect(steps.map(c => c.event.signal)).toEqual(['go', undefined, 'done'])
      expect('signal' in steps[1]!.event).toBe(false)
      expect(steps.map(c => c.event.next)).toEqual([{ kind: 'step', name: 'b' }, { kind: 'step', name: 'c' }, { kind: 'end' }])
      expect(steps.map(c => c.event.update)).toEqual([{ a: 1 }, { b: 2 }, { c: 3 }])
    })

    it('records each branch\'s path and updates of a fork agent', async () => {
      // arrange
      const push = (key: string, name: string) => async (s: S) => ({ [key]: [...((s[key] as string[] | undefined) ?? []), name] }) // as: the key is only ever written as a string array
      const harness = createHarness<Record<string, never>>()({}).loop((l: any) => { // any: loop builder inferred per harness
        l.start()
          .step('prep', { run: async () => ({ prepared: true }) })
          .fork('fan')
          .branch('x', (br: any) => br.start() // any: branch builder
            .step('sx1', { run: push('xs', 'sx1') })
            .step('sx2', { run: push('xs', 'sx2'), route: () => 'done' })
            .on('done').end())
          .branch('y', (br: any) => br.start() // any: branch builder
            .step('sy1', { run: push('ys', 'sy1') })
            .step('sy2', { run: push('ys', 'sy2'), route: () => 'done' })
            .on('done').end())
          .step('merge', { run: async () => ({ merged: true }), route: () => 'done' })
          .on('done').end()
      })
      const obs = new MockObserver()

      // act
      await createAgent('forked', harness, {}).run({}, { observer: obs })

      // assert
      expect(obs.settled().map(c => c.ctx.stepName)).toEqual(['prep', 'fan', 'merge'])
      expect(obs.settled(['x']).map(c => c.ctx.stepName)).toEqual(['sx1', 'sx2'])
      expect(obs.settled(['y']).map(c => c.ctx.stepName)).toEqual(['sy1', 'sy2'])
      expect(obs.settled(['x']).map(c => c.event.update)).toEqual([{ xs: ['sx1'] }, { xs: ['sx1', 'sx2'] }])
      expect(obs.settled(['y']).map(c => c.event.update)).toEqual([{ ys: ['sy1'] }, { ys: ['sy1', 'sy2'] }])
      expect(obs.settled(['x'])[1]!.event.next).toEqual({ kind: 'end' })
      const fan = obs.settled()[1]!.event
      expect(fan.next).toEqual({ kind: 'step', name: 'merge' })
      expect(fan.fork!.branches.map(b => [b.name, b.status])).toEqual([['x', 'done'], ['y', 'done']])
    })

    it('keeps a step\'s update as returned when a later step changes state in place', async () => {
      // arrange
      const harness = createHarness<Record<string, never>>()({}).loop((l: any) => { // any: loop builder inferred per harness
        l.start()
          .step('a', { run: async () => ({ list: [1] }) })
          .step('b', { run: async (s: S) => { (s['list'] as number[]).push(2); return { seen: true } }, route: () => 'done' }) // as: step a wrote a number array
          .on('done').end()
      })
      const obs = new MockObserver()

      // act
      const outcome = await createAgent('aliasing', harness, {}).run({}, { observer: obs })

      // assert
      expect(outcome.state['list']).toEqual([1, 2])
      expect(obs.settled()[0]!.event.update).toEqual({ list: [1] })
    })

    it('records the steps of a resumed run on the same observer', async () => {
      // arrange
      type Interrupt = (prompt: unknown, id: string) => Promise<unknown>
      const harness = createHarness<Record<string, never>>()({}).loop((l: any) => { // any: loop builder inferred per harness
        l.start()
          .step('ask', { run: async (_s: S, ctx: { interrupt: Interrupt }) => ({ answer: await ctx.interrupt('ok?', 'q1') }) })
          .step('after', { run: async () => ({ done: true }), route: () => 'done' })
          .on('done').end()
      })
      const obs = new MockObserver()
      const handle = createAgent('asking', harness, {}).run({}, { observer: obs })
      const paused = await handle

      // act
      await handle.resume('yes', 'q1')

      // assert
      expect(paused.signal).toBe('$interrupt')
      const steps = obs.settled()
      expect(steps.map(c => c.ctx.stepName)).toEqual(['ask', 'ask', 'after'])
      expect(steps[0]!.event.outcome).toBe('interrupt')
      expect(steps[0]!.event.next).toEqual({ kind: 'pause' })
      expect(steps[1]!.event.update).toEqual({ answer: 'yes' })
      expect(steps[1]!.ctx.runId).not.toBe(steps[0]!.ctx.runId)
      expect(steps[2]!.ctx.runId).toBe(steps[1]!.ctx.runId)
    })

  })

})
