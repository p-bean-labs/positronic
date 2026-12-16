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

/** Creates the identity of one operator intent. */
export const create = (sessionID: string, authority: string): Intent => ({
  sessionID,
  operationID: `op_${crypto.randomUUID()}`,
  authority,
  time: Date.now(),
})
