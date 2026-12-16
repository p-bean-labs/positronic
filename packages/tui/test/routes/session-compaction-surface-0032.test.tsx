/**
 * Plan 32, phase 5.
 *
 * The manual compaction is reached by three surfaces: the slash command
 * `/compact`, its alias `/summarize` and the keyboard shortcut. The shortcut
 * is a binding of the same command, so the three share one flow, one identity
 * and one receipt.
 */
import { expect, test } from "bun:test"
import { TuiKeybind } from "../../src/config/keybind"

test("the compaction shortcut is bound to the compaction command", () => {
  expect(TuiKeybind.Definitions.session_compact.default).toBe("<leader>c")
  expect(TuiKeybind.CommandMap.session_compact).toBe("session.compact")
})

test("the leader key of the shortcut has a default", () => {
  expect(TuiKeybind.LeaderDefault).toBe("ctrl+x")
})
