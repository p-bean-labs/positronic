import { expect, test } from "bun:test"
import { SessionOperation } from "../../src/routes/session/operation"

/**
 * Plan 32, phase 2.
 *
 * The client that asks for a manual compaction owns the identity of the
 * intent. It creates the identity before the request leaves the process and
 * keeps it with the session and the authority that received it, so a lost
 * response can be reconciled against the same authority.
 */

test("the operator intent carries the session, the authority and a durable identity", () => {
  const intent = SessionOperation.create("ses_operation_0032", "http://127.0.0.1:4096")

  expect(intent.sessionID).toBe("ses_operation_0032")
  expect(intent.authority).toBe("http://127.0.0.1:4096")
  expect(intent.operationID.startsWith("op_")).toBe(true)
  expect(intent.time).toBeGreaterThan(0)
})

test("every intent has its own identity", () => {
  const first = SessionOperation.create("ses_operation_0032", "http://127.0.0.1:4096")
  const second = SessionOperation.create("ses_operation_0032", "http://127.0.0.1:4096")

  expect(first.operationID).not.toBe(second.operationID)
})

test("the pending intent of a session has its own key", () => {
  expect(SessionOperation.key("ses_operation_0032")).toBe("session.operation.ses_operation_0032")
})
