/**
 * Plan 32, phase 5.
 *
 * The V2 route refuses a session whose history lives in the legacy
 * projection, and the legacy route owns the summary of a V1 session. The
 * client asks the legacy route in both cases and lets it refuse a session
 * that runs on the V2 projection.
 */
import { expect, test } from "bun:test"
import { compactionNeedsLegacy } from "../../src/util/compaction"

test("a session the V2 route does not know belongs to the legacy route", () => {
  expect(compactionNeedsLegacy({ status: 404 })).toBe(true)
})

test("a session without a V2 window belongs to the legacy route", () => {
  expect(compactionNeedsLegacy({ status: 400, kind: "empty" })).toBe(true)
})

test("a session that runs on the V2 projection keeps its own refusal", () => {
  expect(compactionNeedsLegacy({ status: 400, kind: "invalid" })).toBe(false)
  expect(compactionNeedsLegacy({ status: 400 })).toBe(false)
  expect(compactionNeedsLegacy({ status: 409, kind: "busy" })).toBe(false)
  expect(compactionNeedsLegacy({ status: 500 })).toBe(false)
  expect(compactionNeedsLegacy({ status: 503 })).toBe(false)
})
