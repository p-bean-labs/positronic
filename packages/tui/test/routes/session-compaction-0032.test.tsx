/** @jsxImportSource @opentui/solid */
/**
 * Plan 32, phase 0.
 *
 * The transcript renders the compaction divider from a legacy shaped part of
 * type "compaction". The adapter that turns the V2 message list into the
 * store the screen reads drops every message that is not a user or an
 * assistant turn, so a completed V2 compaction never reaches the screen and
 * never shows up in the paginated history either.
 *
 * The regressions assert the behavior the defect breaks and are marked
 * `failing`, so they pass while the defect exists and ask for the marker to
 * be removed once the compaction reaches the transcript.
 */
import { expect, test } from "bun:test"
import { adaptV2Message } from "../../src/context/sync"
import { json, mount, wait } from "../cli/cmd/tui/sync-fixture"
import { tmpdir } from "../fixture/fixture"

const sessionID = "ses_compaction_0032"
const compactionID = "msg_compaction_0032"
const userMessageID = "msg_user_0032"
const assistantMessageID = "msg_assistant_0032"

const SUMMARY = "PLAN32-SUMMARY"
const RECENT = "PLAN32-RECENT"

const compactionMessage = {
  id: compactionID,
  type: "compaction",
  reason: "manual",
  summary: SUMMARY,
  recent: RECENT,
  time: { created: 3 },
}

const userMessage = {
  id: userMessageID,
  type: "user",
  text: "PLAN32-REQUEST",
  time: { created: 1 },
}

const assistantMessage = {
  id: assistantMessageID,
  type: "assistant",
  time: { created: 2, completed: 3 },
  content: [{ id: "prt_0032", type: "text", text: "PLAN32-ANSWER" }],
}

test.failing("a completed V2 compaction becomes a transcript row", () => {
  const adapted = adaptV2Message(sessionID, compactionMessage)

  expect(adapted?.info.id).toBe(compactionID)
  expect(adapted?.parts.some((part) => part.type === "compaction")).toBe(true)
})

test("the adapter keeps the user and assistant turns", () => {
  const user = adaptV2Message(sessionID, userMessage)
  const assistant = adaptV2Message(sessionID, assistantMessage)

  expect(user?.info).toMatchObject({ id: userMessageID, role: "user" })
  expect(user?.parts).toEqual([
    { id: "prt_v2_" + userMessageID, sessionID, messageID: userMessageID, type: "text", text: "PLAN32-REQUEST" },
  ])
  expect(assistant?.info).toMatchObject({ id: assistantMessageID, role: "assistant" })
  expect(assistant?.parts).toEqual([
    { id: "prt_0032", sessionID, messageID: assistantMessageID, type: "text", text: "PLAN32-ANSWER" },
  ])
})

test("a compaction never becomes a fake user or assistant turn", () => {
  const adapted = adaptV2Message(sessionID, compactionMessage)

  expect(adapted?.info.role).not.toBe("user")
  expect(adapted?.info.role).not.toBe("assistant")
})

test.failing("the paginated V2 history keeps a completed compaction", async () => {
  await using tmp = await tmpdir()
  await Bun.write(tmp.path + "/kv.json", "{}")
  const { app, sync } = await mount((url) => {
    if (url.pathname === "/session/" + sessionID)
      return json({ id: sessionID, title: "compaction", time: { created: 0, updated: 0 }, version: "1.18.31", directory: "/tmp" })
    if (url.pathname === "/session/" + sessionID + "/message") return json([])
    if (url.pathname === "/api/session/" + sessionID + "/message")
      return json({ data: [userMessage, assistantMessage, compactionMessage] })
    if (url.pathname === "/api/session/" + sessionID + "/permission") return json({ data: [] })
    if (url.pathname === "/permission") return json([])
    if (url.pathname === "/session/" + sessionID + "/todo" || url.pathname === "/session/" + sessionID + "/diff")
      return json([])
    if (url.pathname === "/session") return json([])
    return undefined
  }, tmp.path)
  try {
    await wait(() => (sync.data.message[sessionID]?.length ?? 0) >= 2)
    expect(sync.data.message[sessionID]?.some((message) => message.id === compactionID)).toBe(true)
    expect(sync.data.part[compactionID]?.some((part) => part.type === "compaction")).toBe(true)
  } finally {
    app.renderer.destroy()
  }
})
