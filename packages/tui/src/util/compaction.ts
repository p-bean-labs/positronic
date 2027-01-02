import type { Message } from "@opencode-ai/sdk/v2"

/**
 * The compaction line of the transcript.
 *
 * A compaction is one operation with one outcome. The line shows the intent
 * the operator sent, the run the provider made, and the conclusion or the
 * refusal that ended it. The line is not a turn of the conversation: it never
 * becomes a user message nor an assistant message, and a refusal never leaves
 * a durable boundary behind, so the line of a refusal lives in the session
 * that is open and does not survive its reopening.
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
  | (typeof failureDetails)[number]

const failureDetails = [
  "truncated",
  "incomplete",
  "content-filter",
  "tool-calls",
  "unusable-summary",
  "insufficient-budget",
] as const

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
  draftAvailable?: boolean
  /** The revision of the last progress update the line applied. */
  revision?: number
  /** The number of characters the last progress update published. */
  offset?: number
  /** Whether the authority confirmed that it never admitted the intent, so the same identity can be retried. */
  retryable?: boolean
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
  if (cause === "invalid" || cause === "unusable-summary")
    return "The provider did not return a usable summary. No boundary was published."
  if (cause === "truncated") return "The provider reached the summary output limit. No boundary was published."
  if (cause === "incomplete")
    return "The provider stream ended before confirming completion. No boundary was published."
  if (cause === "content-filter") return "The provider filtered the summary. No boundary was published."
  if (cause === "tool-calls") return "The provider attempted a tool call while summarizing. No boundary was published."
  if (cause === "insufficient-budget") return "The model window cannot fit the summary budget for this conversation."
  return "This request identity belongs to another attempt. Run the compaction again for a new attempt."
}

/**
 * The message of a line that waits for a result the client could not read.
 *
 * The authority either confirmed that it never admitted the intent, and the
 * same identity can be retried, or it knows nothing that the client can use.
 */
export function compactionPendingMessage(retryable: boolean) {
  if (retryable)
    return "The authority has no record of this compaction. Run the compaction again to retry it with the same identity."
  return "The result of this compaction is not known yet. It waits for the reconciliation with the authority that received it."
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
  // A line that reached its outcome keeps it. A start or a progress update
  // that arrives late never brings a concluded compaction back to life.
  if (compactionTerminal(current.state) && !compactionTerminal(change.state))
    return {
      ...current,
      operationID: change.operationID ?? current.operationID,
      messageID: change.messageID ?? current.messageID,
      time: {
        ...current.time,
        updated: Math.max(current.time.updated, change.time.updated),
      },
    }
  return {
    ...current,
    ...change,
    id: current.id,
    operationID: change.operationID ?? current.operationID,
    messageID: change.messageID ?? current.messageID,
    summary: change.summary ? change.summary : current.summary,
    recent: change.recent ?? current.recent,
    cause: change.cause ?? current.cause,
    draft: compactionTerminal(change.state) ? undefined : (change.draft ?? current.draft),
    revision: change.revision ?? current.revision,
    offset: change.offset ?? current.offset,
    retryable: change.state === "pending" ? (change.retryable ?? current.retryable) : undefined,
    time: {
      created: Math.min(current.time.created, change.time.created),
      updated: Math.max(current.time.updated, change.time.updated),
      completed: change.time.completed ?? current.time.completed,
    },
  }
}

/**
 * The progress update of one compaction.
 *
 * The revision numbers the updates of one operation and the offset counts
 * the characters the authority published. An update without a revision comes
 * from an authority that does not number its updates.
 */
export type CompactionUpdate = {
  readonly revision?: number
  readonly offset?: number
  readonly text: string
}

/** The result of applying a progress update to the line. */
export type CompactionProgress = {
  /** Whether the update reached the line. */
  readonly applied: boolean
  /** Whether the line lost an update and its draft is incomplete. */
  readonly gap: boolean
  readonly row: CompactionRow
}

/**
 * Applies a progress update to the line.
 *
 * A duplicate carries a revision the line already applied, so it is
 * ignored. A gap carries a revision the line skipped, so the draft lost an
 * update and the caller has to consult the authority again.
 */
export function compactionProgress(current: CompactionRow, update: CompactionUpdate): CompactionProgress {
  if (compactionTerminal(current.state)) return { applied: false, gap: false, row: current }
  if (update.revision === undefined)
    return {
      applied: true,
      gap: false,
      row: {
        ...current,
        state: "running",
        draft: (current.draft ?? "") + update.text,
        offset: (current.offset ?? 0) + update.text.length,
      },
    }
  const revision = current.revision ?? 0
  if (update.revision <= revision) return { applied: false, gap: false, row: current }
  if (update.revision !== revision + 1) return { applied: false, gap: true, row: current }
  return {
    applied: true,
    gap: false,
    row: {
      ...current,
      state: "running",
      draft: (current.draft ?? "") + update.text,
      revision: update.revision,
      offset: update.offset ?? (current.offset ?? 0) + update.text.length,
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
  if (input.status === 503) return compactionReceiptCause("unavailable", input.kind)
  if (input.status === 500) return compactionReceiptCause("failed", input.kind)
  if (input.status === 400) {
    if (input.kind === "empty") return "empty"
    if (input.kind === "canceled") return "canceled"
    if (input.kind === "lost") return "lost"
    if (input.kind === "invalid" || input.kind === "unusable-summary")
      return compactionReceiptCause("invalid", input.kind)
    if (input.kind === "ambiguous") return "ambiguous"
  }
  return undefined
}

/**
 * Whether the legacy route owns the summary after the V2 route refused.
 *
 * The V2 route does not know a session it never saw, and it refuses a
 * session whose history lives in the legacy projection because it has no
 * window for it. The legacy route owns the summary of a V1 session, and it
 * refuses a session that runs on the V2 projection.
 */
export function compactionNeedsLegacy(input: { status: number; kind?: string }) {
  if (input.status === 404) return true
  return input.status === 400 && input.kind === "empty"
}

/** The causes a receipt of an operation can carry. */
const receiptCauses = [
  "busy",
  "empty",
  "unavailable",
  "ambiguous",
  "delegated",
  "failed",
  "canceled",
  "lost",
  "invalid",
] as const

/** The cause a receipt of an operation carries. */
export function compactionReceiptCause(cause: string | undefined, detail?: string): CompactionCause {
  return (
    failureDetails.find((candidate) => candidate === detail) ??
    receiptCauses.find((candidate) => candidate === cause) ??
    "failed"
  )
}
