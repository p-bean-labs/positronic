import type { Message } from "@opencode-ai/sdk/v2"

/**
 * The compaction line of the transcript.
 *
 * A compaction is one operation with one outcome. The line shows the intent
 * the operator sent, the run the provider made, and the conclusion or the
 * refusal that ended it. The line is not a turn of the conversation: it never
 * becomes a user message nor an assistant message, and a refusal never leaves
 * a line of the transcript behind.
 */

/** The states a compaction line can show. */
export type CompactionState = "intent" | "running" | "completed" | "failed" | "cancelled" | "pending"

/** The typed cause of a refusal or of a failure. */
export type CompactionCause =
  | "busy"
  | "empty"
  | "unavailable"
  | "ambiguous"
  | "delegated"
  | "failed"
  | "canceled"
  | "lost"
  | "invalid"
  | "conflict"

/** One compaction line of the transcript. */
export type CompactionRow = {
  /** The stable identity of the line. */
  id: string
  sessionID: string
  role: "compaction"
  /** Why the compaction was asked for. */
  reason: "auto" | "manual"
  /** The state the line shows. */
  state: CompactionState
  /** The typed cause of a refusal or of a failure. */
  cause?: CompactionCause
  /** The durable identity of the operator intent. */
  operationID?: string
  /** The identity of the boundary message. */
  messageID?: string
  /** The accepted summary. */
  summary?: string
  /** The tail the summary keeps. */
  recent?: string
  /** The partial summary, while the provider writes it. */
  draft?: string
  time: { created: number; updated: number; completed?: number }
}

/** A row of the transcript: a turn of the conversation or a compaction line. */
export type TranscriptRow = Message | CompactionRow

/** Whether the line already reached its outcome. */
export function compactionTerminal(state: CompactionState) {
  return state === "completed" || state === "failed" || state === "cancelled"
}

/** The label of the state, as the line shows it. */
export function compactionStateLabel(state: CompactionState) {
  if (state === "intent") return "Compaction requested"
  if (state === "running") return "Compacting"
  if (state === "completed") return "Compaction"
  if (state === "failed") return "Compaction refused"
  if (state === "cancelled") return "Compaction cancelled"
  return "Waiting for the compaction result"
}

/**
 * The actionable message of a cause.
 *
 * Every refusal names what the operator can do next, so the line never leaves
 * the reader with a bare reason.
 */
export function compactionCauseMessage(cause: CompactionCause) {
  if (cause === "busy")
    return "This session is busy. Wait for the current turn to finish, then compact again."
  if (cause === "delegated")
    return "This session is running delegated work. Compact it in the session that owns the work."
  if (cause === "empty") return "There is nothing new to summarize. Send a message before compacting."
  if (cause === "unavailable")
    return "No model can summarize this session. Choose a model with a known window and try again."
  if (cause === "ambiguous")
    return "The window of this session is not available. Reopen the session and try again."
  if (cause === "failed") return "The provider failed while writing the summary. Try again."
  if (cause === "canceled") return "The compaction was cancelled before the summary was published."
  if (cause === "lost")
    return "The session changed hands before the summary was published. Compact again in the session that owns it."
  if (cause === "invalid")
    return "The summary did not follow the required template. No boundary was published."
  return "This request identity belongs to another attempt. Run the compaction again for a new attempt."
}

/**
 * The line of the list that a change belongs to.
 *
 * A change reaches its line by the identity of the line, by the identity of
 * the boundary it published or by the identity of the operator intent. The
 * operation and the boundary are one line, so a change that arrives with
 * either identity finds the same line.
 */
export function compactionIndex(
  rows: readonly TranscriptRow[],
  change: { id: string; messageID?: string; operationID?: string },
) {
  return rows.findIndex((row) => {
    if (row.role !== "compaction") return false
    if (row.id === change.id) return true
    if (change.messageID !== undefined && row.messageID === change.messageID) return true
    if (change.operationID !== undefined && row.operationID === change.operationID) return true
    return false
  })
}

/**
 * The line that results from applying a change to the line it belongs to.
 *
 * The identity of the line never changes. The change brings the state it
 * observed and keeps the times the line already knows, and a line that
 * reached its outcome keeps no partial text.
 */
export function mergeCompaction(current: CompactionRow, change: CompactionRow): CompactionRow {
  return {
    ...current,
    ...change,
    id: current.id,
    operationID: change.operationID ?? current.operationID,
    messageID: change.messageID ?? current.messageID,
    summary: change.summary ?? current.summary,
    recent: change.recent ?? current.recent,
    cause: change.cause ?? current.cause,
    draft: compactionTerminal(change.state) ? undefined : (change.draft ?? current.draft),
    time: {
      created: Math.min(current.time.created, change.time.created),
      updated: Math.max(current.time.updated, change.time.updated),
      completed: change.time.completed ?? current.time.completed,
    },
  }
}

/**
 * The cause a refusal of the authority carries.
 *
 * The status says which family of refusal it is and the typed kind says which
 * one inside that family. A refusal without a kind carries no cause, because
 * the line cannot name something the authority did not name.
 */
export function compactionCauseOf(input: { status: number; kind?: string }): CompactionCause | undefined {
  if (input.status === 409) {
    if (input.kind === "conflict") return "conflict"
    if (input.kind === "busy") return "busy"
    if (input.kind === "delegated") return "delegated"
    return undefined
  }
  if (input.status === 503) return "unavailable"
  if (input.status === 500) return "failed"
  if (input.status === 400) {
    if (input.kind === "empty") return "empty"
    if (input.kind === "canceled") return "canceled"
    if (input.kind === "lost") return "lost"
    if (input.kind === "invalid") return "invalid"
    if (input.kind === "ambiguous") return "ambiguous"
  }
  return undefined
}
