import { describe, it, expect, beforeEach } from 'vitest'
import { createHarness, LoopNotDefinedError, type Harness, type LoopDefinition, type StepDef } from '@noetaris/harness'
import { runTool } from '@noetaris/harness-types'
import {
  runStep,
  runRoute,
  StepNotFoundError,
  NoRunFunctionError,
  NoRouteFunctionError,
} from './step-testing.js'

// -----------------------------------------------------------------------
// Harness stub factory helpers
// -----------------------------------------------------------------------

function makeHarnessStub(def: LoopDefinition): Harness<unknown, unknown, never, never> {
  return {
    provide: () => { throw new Error('not implemented') },
    store: () => { throw new Error('not implemented') },
    loop: () => { throw new Error('not implemented') },
    definition: () => def,
  } as unknown as Harness<unknown, unknown, never, never>
}

function makeLoopDef(steps: LoopDefinition['steps']): LoopDefinition {
  return {
    startCalled: true,
    entryStep: steps[0]?.name,
    steps,
    onError: undefined,
  }
}

function makeNotDefinedHarness(): Harness<unknown, unknown, never, never> {
  return {
    provide: () => { throw new Error('not implemented') },
    store: () => { throw new Error('not implemented') },
    loop: () => { throw new Error('not implemented') },
    definition: () => { throw new LoopNotDefinedError() },
  } as unknown as Harness<unknown, unknown, never, never>
}

// -----------------------------------------------------------------------
// Group 1: runStep — core success path
// -----------------------------------------------------------------------

describe('runStep', () => {

  describe('core success path', () => {

    it('returns state from synchronous step run function', async () => {
      // arrange
      const harness = makeHarnessStub(makeLoopDef([{
        name: 'think',
        run: (_state, _ctx) => ({ count: 1 }),
        route: undefined,
        transitions: [],
        next: undefined,
        errorAware: false,
      }]))
      const options = { slots: {}, state: {} }

      // act
      const result = await runStep(harness, 'think', options)

      // assert
      expect(result.state).toEqual({ count: 1 })
      expect(result.interrupted).toBeNull()
      expect(result.error).toBeNull()
      expect(result.events).toEqual([])
    })

    it('returns state from async step run function', async () => {
      // arrange
      const harness = makeHarnessStub(makeLoopDef([{
        name: 'think',
        run: async (_state, _ctx) => ({ answer: 'yes' }),
        route: undefined,
        transitions: [],
        next: undefined,
        errorAware: false,
      }]))
      const options = { slots: {}, state: {} }

      // act
      const result = await runStep(harness, 'think', options)

      // assert
      expect(result.state).toEqual({ answer: 'yes' })
      expect(result.interrupted).toBeNull()
      expect(result.error).toBeNull()
      expect(result.events).toEqual([])
    })

  })

  // -----------------------------------------------------------------------
  // Group 2: runStep — event capture
  // -----------------------------------------------------------------------

  describe('event capture', () => {

    it('captures multiple emit calls in call order with payloads', async () => {
      // arrange
      const harness = makeHarnessStub(makeLoopDef([{
        name: 'think',
        run: (_state, ctx) => {
          ctx.emit('tool.call', { id: '1' })
          ctx.emit('tool.result', { id: '1' })
          return {}
        },
        route: undefined,
        transitions: [],
        next: undefined,
        errorAware: false,
      }]))
      const options = { slots: {}, state: {} }

      // act
      const result = await runStep(harness, 'think', options)

      // assert
      expect(result.events).toEqual([
        { name: 'tool.call', payload: { id: '1' } },
        { name: 'tool.result', payload: { id: '1' } },
      ])
      expect(result.events).toHaveLength(2)
    })

    it('stores undefined payload when emit is called with no second argument', async () => {
      // arrange
      const harness = makeHarnessStub(makeLoopDef([{
        name: 'think',
        run: (_state, ctx) => {
          ctx.emit('ping')
          return {}
        },
        route: undefined,
        transitions: [],
        next: undefined,
        errorAware: false,
      }]))
      const options = { slots: {}, state: {} }

      // act
      const result = await runStep(harness, 'think', options)

      // assert
      expect(result.events).toHaveLength(1)
      expect(result.events[0]!.name).toBe('ping')
      expect(result.events[0]!.payload).toBeUndefined()
    })

  })

  // -----------------------------------------------------------------------
  // Group 3: runStep — ctx assembly (slots and framework fields)
  // -----------------------------------------------------------------------

  describe('ctx assembly', () => {

    it('user slot value is accessible on ctx inside the step', async () => {
      // arrange
      let capturedModel: unknown
      const mockModel = { call: () => Promise.resolve('ok') }
      const harness = makeHarnessStub(makeLoopDef([{
        name: 'think',
        run: (_state, ctx) => {
          capturedModel = (ctx as unknown as { model: unknown }).model
          return {}
        },
        route: undefined,
        transitions: [],
        next: undefined,
        errorAware: false,
      }]))
      const options = { slots: { model: mockModel }, state: {} }

      // act
      const result = await runStep(harness, 'think', options)

      // assert
      expect(result.state).toEqual({})
      expect(capturedModel).toBe(mockModel)
    })

    it('explicit sessionId and agentId options are injected into ctx', async () => {
      // arrange
      const harness = makeHarnessStub(makeLoopDef([{
        name: 'think',
        run: (_state, ctx) => ({ seenSession: ctx.sessionId, seenAgent: ctx.agentId }),
        route: undefined,
        transitions: [],
        next: undefined,
        errorAware: false,
      }]))
      const options = { slots: {}, state: {}, sessionId: 'my-session', agentId: 'my-agent' }

      // act
      const result = await runStep(harness, 'think', options)

      // assert
      expect(result.state).toEqual({ seenSession: 'my-session', seenAgent: 'my-agent' })
    })

    it('sessionId defaults to "test-session" and agentId defaults to "test-agent" when not provided', async () => {
      // arrange
      const harness = makeHarnessStub(makeLoopDef([{
        name: 'think',
        run: (_state, ctx) => ({ seenSession: ctx.sessionId, seenAgent: ctx.agentId }),
        route: undefined,
        transitions: [],
        next: undefined,
        errorAware: false,
      }]))
      const options = { slots: {}, state: {} }

      // act
      const result = await runStep(harness, 'think', options)

      // assert
      expect(result.state).toEqual({ seenSession: 'test-session', seenAgent: 'test-agent' })
    })

    it('runId defaults to a non-empty UUID string when not provided', async () => {
      // arrange
      const harness = makeHarnessStub(makeLoopDef([{
        name: 'think',
        run: (_state, ctx) => ({ seenRunId: ctx.runId }),
        route: undefined,
        transitions: [],
        next: undefined,
        errorAware: false,
      }]))
      const options = { slots: {}, state: {} }

      // act
      const result = await runStep(harness, 'think', options)

      // assert
      expect(typeof (result.state as { seenRunId: unknown }).seenRunId).toBe('string')
      expect((result.state as { seenRunId: string }).seenRunId.length).toBeGreaterThan(0)
    })

    it('explicit runId option is injected into ctx', async () => {
      // arrange
      const harness = makeHarnessStub(makeLoopDef([{
        name: 'think',
        run: (_state, ctx) => ({ seenRunId: ctx.runId }),
        route: undefined,
        transitions: [],
        next: undefined,
        errorAware: false,
      }]))
      const options = { slots: {}, state: {}, runId: 'run-123' }

      // act
      const result = await runStep(harness, 'think', options)

      // assert
      expect((result.state as { seenRunId: string }).seenRunId).toBe('run-123')
    })

  })

  // -----------------------------------------------------------------------
  // Group 4: runStep — interrupt replay
  // -----------------------------------------------------------------------

  describe('ctx.within', () => {

    // A one-step harness whose step runs `run`.
    function harnessWith(run: NonNullable<StepDef['run']>) {
      return makeHarnessStub(makeLoopDef([{
        name: 'work',
        run,
        route: undefined,
        transitions: [],
        next: undefined,
        errorAware: false,
      }]))
    }

    it('runs the callback and returns its value', async () => {
      // arrange
      const harness = harnessWith(async (_s, ctx) => ({ out: await ctx.within('tool.call', { toolCallId: 't1' }, async () => 'v') }))

      // act
      const result = await runStep(harness, 'work', { slots: {}, state: {} })

      // assert
      expect(result.state).toEqual({ out: 'v' })
      expect(result.error).toBeNull()
    })

    it('reports tool.call and tool.result in events for a step that uses runTool', async () => {
      // arrange
      const harness = harnessWith(async (_s, ctx) => ({
        out: await runTool(ctx, { id: 't1', name: 'search', input: { q: 'x' } }, async () => 'found'),
      }))

      // act
      const result = await runStep(harness, 'work', { slots: {}, state: {} })

      // assert
      expect(result.state).toEqual({ out: 'found' })
      expect(result.events).toEqual([
        { name: 'tool.call', payload: { toolName: 'search', toolCallId: 't1' } },
        { name: 'tool.result', payload: { toolName: 'search', toolCallId: 't1', durationMs: expect.any(Number) } },
      ])
    })

    it('surfaces a failing tool as the step error and still reports tool.result with the error', async () => {
      // arrange
      const failure = new Error('tool failed')
      const harness = harnessWith(async (_s, ctx) => ({
        out: await runTool(ctx, { id: 't1', name: 'search', input: {} }, async () => { throw failure }),
      }))

      // act
      const result = await runStep(harness, 'work', { slots: {}, state: {} })

      // assert
      expect(result.error).toBe(failure)
      expect(result.state).toBeNull()
      expect(result.events.map(e => e.name)).toEqual(['tool.call', 'tool.result'])
      expect((result.events[1]!.payload as { error: unknown }).error).toBe(failure)
    })

    it('does not swallow a rejecting callback', async () => {
      // arrange
      const failure = new Error('callback failed')
      const harness = harnessWith(async (_s, ctx) => ({
        out: await ctx.within('tool.call', { toolCallId: 't1' }, async () => { throw failure }),
      }))

      // act
      const result = await runStep(harness, 'work', { slots: {}, state: {} })

      // assert
      expect(result.error).toBe(failure)
    })

    it('keeps the events of concurrent runTool calls apart', async () => {
      // arrange
      const harness = harnessWith(async (_s, ctx) => {
        const [a, b] = await Promise.all([
          runTool(ctx, { id: 't1', name: 'search', input: {} }, async () => 'r1', { captureIO: true }),
          runTool(ctx, { id: 't2', name: 'search', input: {} }, async () => 'r2', { captureIO: true }),
        ])
        return { a, b }
      })

      // act
      const result = await runStep(harness, 'work', { slots: {}, state: {} })

      // assert
      expect(result.state).toEqual({ a: 'r1', b: 'r2' })
      expect(result.events).toHaveLength(4)
      for (const [id, value] of [['t1', 'r1'], ['t2', 'r2']] as const) {
        const own = result.events.filter(e => (e.payload as { toolCallId: string }).toolCallId === id)
        expect(own.map(e => e.name)).toEqual(['tool.call', 'tool.result'])
        expect((own[1]!.payload as { result: unknown }).result).toBe(value)
      }
    })

    it('overrides a slot named within with the framework function', async () => {
      // arrange
      const harness = harnessWith(async (_s, ctx) => ({ out: await ctx.within('x', {}, async () => 1) }))

      // act
      const result = await runStep(harness, 'work', { slots: { within: 'user-value' }, state: {} })

      // assert
      expect(result.state).toEqual({ out: 1 })
    })

    it('gives a step inside a fork branch the same within', async () => {
      // arrange
      const harness = makeHarnessStub(makeLoopDef([
        {
          name: 'review',
          branches: [
            {
              name: 'credit',
              definition: makeLoopDef([{
                name: 'checkCredit',
                run: async (_s, ctx) => ({ score: await ctx.within('tool.call', { toolCallId: 't1' }, async () => 700) }),
                route: undefined,
                transitions: [],
                next: undefined,
                errorAware: false,
              }]),
            },
          ],
          next: undefined,
        },
      ]))

      // act
      const result = await runStep(harness, 'checkCredit', { slots: {}, state: {} })

      // assert
      expect(result.state).toEqual({ score: 700 })
    })

    it('reports an interrupt raised inside within as interrupted', async () => {
      // arrange
      const harness = harnessWith(async (_s, ctx) => ({
        out: await ctx.within('t', {}, async () => ctx.interrupt('q', 'i1')),
      }))

      // act
      const result = await runStep(harness, 'work', { slots: {}, state: {} })

      // assert
      expect(result.interrupted).toEqual({ interruptId: 'i1', prompt: 'q' })
      expect(result.error).toBeNull()
    })

    it('propagates a synchronous throw from the callback synchronously', async () => {
      // arrange
      const failure = new Error('sync')
      const harness = harnessWith((_s, ctx) => {
        let threw = false
        let caught: unknown
        try {
          void ctx.within('x', {}, (() => { throw failure }) as () => Promise<never>)
        } catch (e) {
          threw = true
          caught = e
        }
        return { threw, same: caught === failure }
      })

      // act
      const result = await runStep(harness, 'work', { slots: {}, state: {} })

      // assert
      expect(result.state).toEqual({ threw: true, same: true })
    })
  })

  describe('interrupt replay', () => {

    it('step receives pre-loaded response for matching interrupt ID', async () => {
      // arrange
      const harness = makeHarnessStub(makeLoopDef([{
        name: 'think',
        run: async (_state, ctx) => {
          const lang = await ctx.interrupt('Choose language?', 'lang-choice')
          return { lang }
        },
        route: undefined,
        transitions: [],
        next: undefined,
        errorAware: false,
      }]))
      const options = { slots: {}, state: {}, interruptResponses: { 'lang-choice': 'TypeScript' } }

      // act
      const result = await runStep(harness, 'think', options)

      // assert
      expect(result.state).toEqual({ lang: 'TypeScript' })
      expect(result.interrupted).toBeNull()
      expect(result.error).toBeNull()
    })

    it('same interrupt ID called twice returns the pre-loaded response both times', async () => {
      // arrange
      const harness = makeHarnessStub(makeLoopDef([{
        name: 'think',
        run: async (_state, ctx) => {
          const a = await ctx.interrupt('Q1?', 'lang-choice')
          const b = await ctx.interrupt('Q2?', 'lang-choice')
          return { a, b }
        },
        route: undefined,
        transitions: [],
        next: undefined,
        errorAware: false,
      }]))
      const options = { slots: {}, state: {}, interruptResponses: { 'lang-choice': 'TypeScript' } }

      // act
      const result = await runStep(harness, 'think', options)

      // assert
      expect(result.state).toEqual({ a: 'TypeScript', b: 'TypeScript' })
      expect(result.interrupted).toBeNull()
    })

  })

  // -----------------------------------------------------------------------
  // Group 5: runStep — interrupt pause
  // -----------------------------------------------------------------------

  describe('interrupt pause', () => {

    it('captures interrupt pause with explicit ID when no response pre-loaded', async () => {
      // arrange
      const harness = makeHarnessStub(makeLoopDef([{
        name: 'think',
        run: async (_state, ctx) => {
          await ctx.interrupt('Preferred language?', 'lang-choice')
          return {}
        },
        route: undefined,
        transitions: [],
        next: undefined,
        errorAware: false,
      }]))
      const options = { slots: {}, state: {} }

      // act
      const result = await runStep(harness, 'think', options)

      // assert
      expect(result.interrupted).toEqual({ interruptId: 'lang-choice', prompt: 'Preferred language?' })
      expect(result.state).toBeNull()
      expect(result.error).toBeNull()
    })

    it('auto-id assigns $auto:0 when no explicit ID given and no response pre-loaded', async () => {
      // arrange
      const harness = makeHarnessStub(makeLoopDef([{
        name: 'think',
        run: async (_state, ctx) => {
          await ctx.interrupt('First?')
          return {}
        },
        route: undefined,
        transitions: [],
        next: undefined,
        errorAware: false,
      }]))
      const options = { slots: {}, state: {} }

      // act
      const result = await runStep(harness, 'think', options)

      // assert
      expect(result.interrupted).toEqual({ interruptId: '$auto:0', prompt: 'First?' })
    })

    it('auto-id counter increments per call; first auto-id replays, second pauses', async () => {
      // arrange
      const harness = makeHarnessStub(makeLoopDef([{
        name: 'think',
        run: async (_state, ctx) => {
          const first = await ctx.interrupt('Q1?')
          const second = await ctx.interrupt('Q2?')
          return { first, second }
        },
        route: undefined,
        transitions: [],
        next: undefined,
        errorAware: false,
      }]))
      const options = { slots: {}, state: {}, interruptResponses: { '$auto:0': 'first-response' } }

      // act
      const result = await runStep(harness, 'think', options)

      // assert
      expect(result.interrupted).toEqual({ interruptId: '$auto:1', prompt: 'Q2?' })
      expect(result.state).toBeNull()
      expect(result.error).toBeNull()
    })

  })

  // -----------------------------------------------------------------------
  // Group 6: runStep — error capture
  // -----------------------------------------------------------------------

  describe('error capture', () => {

    it('captures Error instance thrown by step in result.error', async () => {
      // arrange
      const harness = makeHarnessStub(makeLoopDef([{
        name: 'think',
        run: async (_state, ctx) => {
          ctx.emit('before-throw')
          throw new Error('something failed')
        },
        route: undefined,
        transitions: [],
        next: undefined,
        errorAware: false,
      }]))
      const options = { slots: {}, state: {} }

      // act
      const result = await runStep(harness, 'think', options)

      // assert
      expect(result.error).toBeInstanceOf(Error)
      expect(result.error!.message).toBe('something failed')
      expect(result.state).toBeNull()
      expect(result.interrupted).toBeNull()
      expect(result.events).toEqual([{ name: 'before-throw', payload: undefined }])
    })

    it('wraps non-Error thrown value into an Error whose message contains the thrown value', async () => {
      // arrange
      const harness = makeHarnessStub(makeLoopDef([{
        name: 'think',
        run: () => { throw 'oops' },
        route: undefined,
        transitions: [],
        next: undefined,
        errorAware: false,
      }]))
      const options = { slots: {}, state: {} }

      // act
      const result = await runStep(harness, 'think', options)

      // assert
      expect(result.error).toBeInstanceOf(Error)
      expect(result.error!.message).toContain('oops')
      expect(result.state).toBeNull()
    })

  })

  // -----------------------------------------------------------------------
  // Group 7: runStep — ctx.keepAlive
  // -----------------------------------------------------------------------

  describe('ctx.keepAlive', () => {

    it('ctx.keepAlive() with no arguments resolves without error (one-shot mode)', async () => {
      // arrange
      const harness = makeHarnessStub(makeLoopDef([{
        name: 'think',
        run: async (_state, ctx) => {
          await ctx.keepAlive()
          return { done: true }
        },
        route: undefined,
        transitions: [],
        next: undefined,
        errorAware: false,
      }]))
      const options = { slots: {}, state: {} }

      // act
      const result = await runStep(harness, 'think', options)

      // assert
      expect(result.state).toEqual({ done: true })
      expect(result.error).toBeNull()
    })

    it('ctx.keepAlive({ every }) returns a callable stop function (background mode)', async () => {
      // arrange
      const harness = makeHarnessStub(makeLoopDef([{
        name: 'think',
        run: (_state, ctx) => {
          const stop = ctx.keepAlive({ every: 100 })
          stop()
          return { done: true }
        },
        route: undefined,
        transitions: [],
        next: undefined,
        errorAware: false,
      }]))
      const options = { slots: {}, state: {} }

      // act
      const result = await runStep(harness, 'think', options)

      // assert
      expect(result.state).toEqual({ done: true })
      expect(result.error).toBeNull()
    })

  })

  // -----------------------------------------------------------------------
  // Group 9 (runStep portion): setup-time error throws
  // -----------------------------------------------------------------------

  describe('setup-time error throws', () => {

    it('throws LoopNotDefinedError when harness.definition() throws', async () => {
      // arrange
      const harness = makeNotDefinedHarness()
      const options = { slots: {}, state: {} }

      // act / assert
      await expect(runStep(harness, 'think', options)).rejects.toThrow(LoopNotDefinedError)
    })

    it('throws StepNotFoundError with message including the step name', async () => {
      // arrange
      const harness = makeHarnessStub(makeLoopDef([
        {
          name: 'think',
          run: (_s, _c) => ({}),
          route: undefined,
          transitions: [],
          next: undefined,
          errorAware: false,
        },
        {
          name: 'act',
          run: (_s, _c) => ({}),
          route: undefined,
          transitions: [],
          next: undefined,
          errorAware: false,
        },
      ]))
      const options = { slots: {}, state: {} }

      // act
      let thrown: unknown
      try {
        await runStep(harness, 'unknown-step', options)
      } catch (e) {
        thrown = e
      }

      // assert
      expect(thrown).toBeInstanceOf(StepNotFoundError)
      expect((thrown as StepNotFoundError).name).toBe('StepNotFoundError')
      expect((thrown as StepNotFoundError).message).toContain('unknown-step')
    })

    it('throws NoRunFunctionError for a decision-only step', async () => {
      // arrange
      const harness = makeHarnessStub(makeLoopDef([{
        name: 'decide',
        run: undefined,
        route: (_s) => 'done',
        transitions: [],
        next: undefined,
        errorAware: false,
      }]))
      const options = { slots: {}, state: {} }

      // act
      let thrown: unknown
      try {
        await runStep(harness, 'decide', options)
      } catch (e) {
        thrown = e
      }

      // assert
      expect(thrown).toBeInstanceOf(NoRunFunctionError)
      expect((thrown as NoRunFunctionError).name).toBe('NoRunFunctionError')
      expect((thrown as NoRunFunctionError).message).toContain('decide')
    })

  })

  // -----------------------------------------------------------------------
  // Group: fork/branch recursion (Phase 11)
  // -----------------------------------------------------------------------

  describe('fork/branch recursion (Phase 11)', () => {

    it('finds and runs a step declared inside a single fork branch', async () => {
      // arrange
      const harness = makeHarnessStub(makeLoopDef([
        {
          name: 'review',
          branches: [
            {
              name: 'credit',
              definition: makeLoopDef([{
                name: 'checkCredit',
                run: (_s, _c) => ({ creditScore: 700 }),
                route: undefined,
                transitions: [],
                next: undefined,
                errorAware: false,
              }]),
            },
          ],
          next: undefined,
        },
      ]))
      const options = { slots: {}, state: {} }

      // act
      const result = await runStep(harness, 'checkCredit', options)

      // assert
      expect(result.state).toEqual({ creditScore: 700 })
      expect(result.error).toBeNull()
    })

    it('finds a step in the second branch when the first branch does not contain it', async () => {
      // arrange
      const harness = makeHarnessStub(makeLoopDef([
        {
          name: 'review',
          branches: [
            {
              name: 'credit',
              definition: makeLoopDef([{
                name: 'checkCredit',
                run: (_s, _c) => ({ creditScore: 700 }),
                route: undefined,
                transitions: [],
                next: undefined,
                errorAware: false,
              }]),
            },
            {
              name: 'fraud',
              definition: makeLoopDef([{
                name: 'checkFraud',
                run: (_s, _c) => ({ fraudFlag: false }),
                route: undefined,
                transitions: [],
                next: undefined,
                errorAware: false,
              }]),
            },
          ],
          next: undefined,
        },
      ]))
      const options = { slots: {}, state: {} }

      // act
      const result = await runStep(harness, 'checkFraud', options)

      // assert
      expect(result.state).toEqual({ fraudFlag: false })
    })

    it('throws NoRunFunctionError when stepName matches a fork\'s own name', async () => {
      // arrange — a fork node has no run function, same as any decision-only node
      const harness = makeHarnessStub(makeLoopDef([
        {
          name: 'review',
          branches: [
            {
              name: 'credit',
              definition: makeLoopDef([{
                name: 'checkCredit',
                run: (_s, _c) => ({}),
                route: undefined,
                transitions: [],
                next: undefined,
                errorAware: false,
              }]),
            },
          ],
          next: undefined,
        },
      ]))
      const options = { slots: {}, state: {} }

      // act
      let thrown: unknown
      try {
        await runStep(harness, 'review', options)
      } catch (e) {
        thrown = e
      }

      // assert
      expect(thrown).toBeInstanceOf(NoRunFunctionError)
      expect((thrown as NoRunFunctionError).message).toContain('review')
    })

    it('throws StepNotFoundError when the name does not exist anywhere in the nested structure', async () => {
      // arrange
      const harness = makeHarnessStub(makeLoopDef([
        {
          name: 'review',
          branches: [
            {
              name: 'credit',
              definition: makeLoopDef([{
                name: 'checkCredit',
                run: (_s, _c) => ({}),
                route: undefined,
                transitions: [],
                next: undefined,
                errorAware: false,
              }]),
            },
          ],
          next: undefined,
        },
      ]))
      const options = { slots: {}, state: {} }

      // act / assert
      await expect(runStep(harness, 'nonexistent', options)).rejects.toThrow(StepNotFoundError)
    })

    it('finds a step nested two levels deep (fork nested inside a branch)', async () => {
      // arrange — decision #13: nested fork-in-branch is not specially supported or blocked;
      // this confirms lookup itself generalizes, not a full nested-fork execution scenario
      const harness = makeHarnessStub(makeLoopDef([
        {
          name: 'outerReview',
          branches: [
            {
              name: 'outer',
              definition: makeLoopDef([{
                name: 'innerReview',
                branches: [
                  {
                    name: 'inner',
                    definition: makeLoopDef([{
                      name: 'deepStep',
                      run: (_s, _c) => ({ deep: true }),
                      route: undefined,
                      transitions: [],
                      next: undefined,
                      errorAware: false,
                    }]),
                  },
                ],
                next: undefined,
              }]),
            },
          ],
          next: undefined,
        },
      ]))
      const options = { slots: {}, state: {} }

      // act
      const result = await runStep(harness, 'deepStep', options)

      // assert
      expect(result.state).toEqual({ deep: true })
    })

  })

})

// -----------------------------------------------------------------------
// Group 8: runRoute — core behavior
// -----------------------------------------------------------------------

describe('runRoute', () => {

  describe('core behavior', () => {

    it('returns the signal string from the route function based on state', () => {
      // arrange
      const harness = makeHarnessStub(makeLoopDef([{
        name: 'think',
        run: undefined,
        route: (state) => (state as { phase?: string }).phase === 'act' ? 'has-tools' : 'done',
        transitions: [],
        next: undefined,
        errorAware: false,
      }]))
      const options = { state: { phase: 'act' } }

      // act
      const result = runRoute(harness, 'think', options)

      // assert
      expect(result).toBe('has-tools')
    })

    it('returns constant signal string from trivial route function', () => {
      // arrange
      const harness = makeHarnessStub(makeLoopDef([{
        name: 'think',
        run: undefined,
        route: (_state) => 'done',
        transitions: [],
        next: undefined,
        errorAware: false,
      }]))
      const options = { state: {} }

      // act
      const result = runRoute(harness, 'think', options)

      // assert
      expect(result).toBe('done')
    })

    it('absent framework fields default to null in the route state argument', () => {
      // arrange
      let capturedInterrupt: unknown = undefined
      const harness = makeHarnessStub(makeLoopDef([{
        name: 'think',
        run: undefined,
        route: (state) => {
          capturedInterrupt = (state as { $interrupt?: unknown }).$interrupt
          return (state as { $interrupt?: unknown }).$interrupt ? 'interrupted' : 'next'
        },
        transitions: [],
        next: undefined,
        errorAware: false,
      }]))
      const options = { state: {} }

      // act
      const result = runRoute(harness, 'think', options)

      // assert
      expect(result).toBe('next')
      expect(capturedInterrupt).toBeNull()
    })

  })

  // -----------------------------------------------------------------------
  // Group 9 (runRoute portion): setup-time error throws
  // -----------------------------------------------------------------------

  describe('setup-time error throws', () => {

    it('throws NoRouteFunctionError for a step with no route', () => {
      // arrange
      const harness = makeHarnessStub(makeLoopDef([{
        name: 'think',
        run: (_s, _c) => ({}),
        route: undefined,
        transitions: [],
        next: undefined,
        errorAware: false,
      }]))
      const options = { state: {} }

      // act
      let thrown: unknown
      try {
        runRoute(harness, 'think', options)
      } catch (e) {
        thrown = e
      }

      // assert
      expect(thrown).toBeInstanceOf(NoRouteFunctionError)
      expect((thrown as NoRouteFunctionError).name).toBe('NoRouteFunctionError')
      expect((thrown as NoRouteFunctionError).message).toContain('think')
    })

    it('throws StepNotFoundError for unknown step name', () => {
      // arrange
      const harness = makeHarnessStub(makeLoopDef([{
        name: 'think',
        run: (_s, _c) => ({}),
        route: (_s) => 'done',
        transitions: [],
        next: undefined,
        errorAware: false,
      }]))
      const options = { state: {} }

      // act / assert
      expect(() => runRoute(harness, 'unknown-step', options)).toThrow(StepNotFoundError)
    })

    it('throws LoopNotDefinedError when harness.definition() throws', () => {
      // arrange
      const harness = makeNotDefinedHarness()
      const options = { state: {} }

      // act / assert
      expect(() => runRoute(harness, 'think', options)).toThrow(LoopNotDefinedError)
    })

  })

  // -----------------------------------------------------------------------
  // Group: fork/branch recursion (Phase 11)
  // -----------------------------------------------------------------------

  describe('fork/branch recursion (Phase 11)', () => {

    it('invokes the route function of a step declared inside a fork branch', () => {
      // arrange
      const harness = makeHarnessStub(makeLoopDef([
        {
          name: 'review',
          branches: [
            {
              name: 'credit',
              definition: makeLoopDef([{
                name: 'checkCredit',
                run: undefined,
                route: (state) => (state as { creditScore?: number }).creditScore! > 600 ? 'approved' : 'declined',
                transitions: [],
                next: undefined,
                errorAware: false,
              }]),
            },
          ],
          next: undefined,
        },
      ]))
      const options = { state: { creditScore: 700 } }

      // act
      const result = runRoute(harness, 'checkCredit', options)

      // assert
      expect(result).toBe('approved')
    })

    it('throws NoRouteFunctionError when stepName matches a fork\'s own name', () => {
      // arrange
      const harness = makeHarnessStub(makeLoopDef([
        {
          name: 'review',
          branches: [
            {
              name: 'credit',
              definition: makeLoopDef([{
                name: 'checkCredit',
                run: (_s, _c) => ({}),
                route: () => 'done',
                transitions: [],
                next: undefined,
                errorAware: false,
              }]),
            },
          ],
          next: undefined,
        },
      ]))
      const options = { state: {} }

      // act / assert
      expect(() => runRoute(harness, 'review', options)).toThrow(NoRouteFunctionError)
    })

    it('throws StepNotFoundError when the name does not exist anywhere in the nested structure', () => {
      // arrange
      const harness = makeHarnessStub(makeLoopDef([
        {
          name: 'review',
          branches: [
            {
              name: 'credit',
              definition: makeLoopDef([{
                name: 'checkCredit',
                run: (_s, _c) => ({}),
                route: () => 'done',
                transitions: [],
                next: undefined,
                errorAware: false,
              }]),
            },
          ],
          next: undefined,
        },
      ]))
      const options = { state: {} }

      // act / assert
      expect(() => runRoute(harness, 'nonexistent', options)).toThrow(StepNotFoundError)
    })

  })

})
