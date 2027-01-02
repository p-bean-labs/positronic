export * as CompactionReconcile from "./compaction-reconcile"

import { compactionReceiptCause, type CompactionCause } from "./compaction"
import { isRecord } from "./record"

/**
 * The receipt of one operation, as the authority returns it.
 *
 * The receipt is the authority of the outcome of one intent. It names the
 * state of the operation, the cause of a refusal and the boundary a
 * completion published. The progress of a running operation is transient and
 * only the authority that still holds the run serves it.
 */
export type Receipt = {
  readonly state: "running" | "completed" | "failed" | "cancelled"
  readonly cause?: string
  readonly detail?: string
  readonly draft?: { readonly text: string; readonly excerpt: boolean }
  readonly messageID?: string
  readonly progress?: {
    readonly revision: number
    readonly offset: number
    readonly text: string
  }
}

/**
 * What the read of a receipt found.
 *
 * The receipt is the authority of the outcome. A read that failed, an
 * authority without the route and a version the client does not know say
 * nothing about the operation, so the outcome stays unknown and the client
 * never claims a publication that it did not prove.
 */
export type Outcome =
  | { readonly type: "completed"; readonly messageID?: string }
  | { readonly type: "failed"; readonly cause: CompactionCause; readonly draft?: { readonly text: string; readonly excerpt: boolean } }
  | { readonly type: "cancelled"; readonly cause: CompactionCause }
  | {
      readonly type: "running"
      readonly revision?: number
      readonly offset?: number
      readonly text?: string
    }
  /** The authority knows the session and holds no record of the operation. */
  | { readonly type: "absent" }
  /** The read said nothing about the operation. */
  | { readonly type: "unknown" }
  /** The authority does not know the session. */
  | { readonly type: "session-gone" }

/** The tag of an error the authority returned. */
function tag(error: unknown) {
  return isRecord(error) && typeof error._tag === "string" ? error._tag : undefined
}

/**
 * The outcome of reading the receipt of one operation.
 *
 * The status and the tag of the error say which case it is. A receipt that
 * is absent in a session that exists allows a retry with the same identity,
 * because the reservation of the authority keeps a late first request from
 * admitting a second execution.
 */
export function classify(input: { status: number; receipt?: Receipt; error?: unknown }): Outcome {
  if (input.status === 200 && input.receipt) {
    if (input.receipt.state === "completed")
      return {
        type: "completed",
        ...(input.receipt.messageID ? { messageID: input.receipt.messageID } : {}),
      }
    if (input.receipt.state === "failed")
      return { type: "failed", cause: compactionReceiptCause(input.receipt.cause, input.receipt.detail), ...(input.receipt.draft ? { draft: input.receipt.draft } : {}) }
    if (input.receipt.state === "cancelled") return { type: "cancelled", cause: "canceled" }
    const progress = input.receipt.progress
    return {
      type: "running",
      ...(progress
        ? { revision: progress.revision, offset: progress.offset, text: progress.text }
        : {}),
    }
  }
  if (input.status === 404) {
    if (tag(input.error) === "OperationNotFoundError") return { type: "absent" }
    if (tag(input.error) === "SessionNotFoundError") return { type: "session-gone" }
    return { type: "unknown" }
  }
  return { type: "unknown" }
}
