import { describe, it, expect } from 'vitest'
import type { Cursor, ForkCursor } from '@noetaris/harness'
import { findBranch, NotAForkCursorError, BranchNotFoundError } from './fork-testing.js'

// -----------------------------------------------------------------------
// Fixture helper
// -----------------------------------------------------------------------

function makeForkCursor(): ForkCursor {
  return {
    kind: 'fork',
    fork: 'review',
    branches: [
      { name: 'credit', status: 'done', state: { creditScore: 700 }, touchedKeys: ['creditScore'] },
      {
        name: 'fraud',
        status: 'paused',
        state: { $interrupt: { interruptId: 'fraud-check', prompt: 'confirm?' } },
        cursor: 'checkFraud',
        touchedKeys: ['fraudFlag'],
      },
    ],
  }
}

// -----------------------------------------------------------------------
// findBranch
// -----------------------------------------------------------------------

describe('findBranch', () => {

  it('returns the matching done branch cursor by name', () => {
    // arrange
    const cursor = makeForkCursor()

    // act
    const branch = findBranch(cursor, 'credit')

    // assert
    expect(branch.name).toBe('credit')
    expect(branch.status).toBe('done')
    expect(branch.state).toEqual({ creditScore: 700 })
  })

  it('returns the matching paused branch cursor with its own state intact', () => {
    // arrange
    const cursor = makeForkCursor()

    // act
    const branch = findBranch(cursor, 'fraud')

    // assert
    expect(branch.status).toBe('paused')
    expect(branch.state.$interrupt).toEqual({ interruptId: 'fraud-check', prompt: 'confirm?' })
  })

  it('throws BranchNotFoundError naming both the fork and the missing branch', () => {
    // arrange
    const cursor = makeForkCursor()

    // act
    let thrown: unknown
    try {
      findBranch(cursor, 'nonexistent')
    } catch (e) {
      thrown = e
    }

    // assert
    expect(thrown).toBeInstanceOf(BranchNotFoundError)
    expect((thrown as Error).name).toBe('BranchNotFoundError')
    expect((thrown as Error).message).toContain('review')
    expect((thrown as Error).message).toContain('nonexistent')
  })

  it('throws NotAForkCursorError when given a plain string cursor (an ordinary paused step)', () => {
    // arrange
    const cursor: Cursor = 'checkCredit'

    // act / assert
    expect(() => findBranch(cursor, 'credit')).toThrow(NotAForkCursorError)
  })

  it('throws NotAForkCursorError when given undefined (a completed run has no cursor)', () => {
    // act / assert
    expect(() => findBranch(undefined, 'credit')).toThrow(NotAForkCursorError)
  })

})
