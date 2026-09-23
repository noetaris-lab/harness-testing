import { isForkCursor, type BranchCursor, type Cursor } from '@noetaris/harness'

// -----------------------------------------------------------------------
// Error classes
// -----------------------------------------------------------------------

/** Thrown by {@link findBranch} when the given cursor is not a ForkCursor. */
export class NotAForkCursorError extends Error {
  constructor(cursor: Cursor | undefined) {
    const shown = cursor === undefined ? 'undefined' : JSON.stringify(cursor)
    super(`cursor is not a ForkCursor (expected a paused or settled fork result): ${shown}`)
    this.name = 'NotAForkCursorError'
  }
}

/** Thrown by {@link findBranch} when the named branch does not exist in the fork. */
export class BranchNotFoundError extends Error {
  constructor(forkName: string, branchName: string) {
    super(`branch not found in fork "${forkName}": "${branchName}"`)
    this.name = 'BranchNotFoundError'
  }
}

// -----------------------------------------------------------------------
// Public functions
// -----------------------------------------------------------------------

/**
 * Locate one branch's cursor by name within a ForkCursor, replacing the hand-rolled
 * `cursor.branches.find((b) => b.name === name)!` pattern with a typed, assertion-free
 * lookup that fails with a clear error instead of a silent `undefined`.
 *
 * @param cursor - A `LoopResult.cursor` / `ForkCursor.branches[n].cursor` value. Accepts
 *   `undefined` (a completed run has no cursor) so it can be called directly on a run outcome.
 * @param branchName - The branch's own name, as declared via `.branch(name, ...)`.
 */
export function findBranch(cursor: Cursor | undefined, branchName: string): BranchCursor {
  if (cursor === undefined || !isForkCursor(cursor)) {
    throw new NotAForkCursorError(cursor)
  }

  const branch = cursor.branches.find((b) => b.name === branchName)
  if (branch === undefined) {
    throw new BranchNotFoundError(cursor.fork, branchName)
  }

  return branch
}
