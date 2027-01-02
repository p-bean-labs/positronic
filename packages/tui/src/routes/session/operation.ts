export * as SessionOperation from "./operation"

/**
 * The identity of an operator intent held by the client.
 *
 * The identity is created before the request leaves the client and kept with
 * the session and the authority that received it, so a lost response can be
 * reconciled against the same authority that owned the request.
 */
export type Intent = {
  readonly sessionID: string
  readonly operationID: string
  readonly authority: string
  readonly time: number
  /**
   * Whether the authority confirmed that it never admitted the intent.
   *
   * A retry of such an intent keeps the same identity, because the
   * reservation of the authority keeps the retry from admitting a second
   * execution even when the first request still reaches it.
   */
  readonly retryable?: boolean
}

/** The key that holds the pending intent of one session. */
export const key = (sessionID: string) => `session.operation.${sessionID}`

/** A reference only; draft text is never persisted by the TUI. */
export const draftKey = (sessionID: string, authority: string) => `session.compaction.draft.${JSON.stringify([authority, sessionID])}`

/** Late results cannot replace a more recent confirmed truncation. */
export const latestDraft = (previous: Intent | undefined, incoming: Intent) =>
  previous && previous.time > incoming.time ? previous : incoming

/** Creates the identity of one operator intent. */
export const create = (sessionID: string, authority: string): Intent => ({
  sessionID,
  operationID: `op_${crypto.randomUUID()}`,
  authority,
  time: Date.now(),
})
