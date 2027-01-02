/** @jsxImportSource @opentui/solid */
/**
 * Plan 32, phase 3.
 *
 * The compaction is one operation with one outcome, and the transcript shows
 * it as a line of its own: the intent the operator sent, the run the provider
 * made, the conclusion or the refusal that ended it. The line is never a
 * turn of the conversation, and a refusal never leaves a line of the
 * transcript behind.
 */
import { expect, test } from "bun:test"
import { testRender } from "@opentui/solid"
import { onMount } from "solid-js"
import { KVProvider } from "../../src/context/kv"
import { ThemeProvider, useTheme } from "../../src/context/theme"
import { TuiConfigProvider } from "../../src/config"
import { TestTuiContexts } from "../fixture/tui-environment"
import { createTuiResolvedConfig } from "../fixture/tui-runtime"
import { tmpdir } from "../fixture/fixture"
import { json, mount, wait } from "../cli/cmd/tui/sync-fixture"
import { CompactionLine } from "../../src/routes/session/compaction-line"
import {
  compactionCauseMessage,
  compactionCauseOf,
  mergeCompaction,
  type CompactionRow,
  type TranscriptRow,
} from "../../src/util/compaction"

/** The line of a compaction among the rows of a session. */
const compactionOf = (messages: TranscriptRow[] | undefined) =>
  messages?.find((message): message is CompactionRow => message.role === "compaction")

const sessionID = "ses_compaction_line_0032"
const messageID = "msg_compaction_line_0032"
const operationID = "op_compaction_line_0032"

const operation = {
  id: operationID,
  params: { reason: "manual" as const },
  authority: { directory: "/tmp", selection: "global" as const },
  owner: "process_0032",
}

const session = {
  id: sessionID,
  title: "compaction line",
  time: { created: 0, updated: 0 },
  version: "1.18.31",
  directory: "/tmp",
}

const line = (overrides: Partial<CompactionRow> = {}): CompactionRow => ({
  id: operationID,
  sessionID,
  role: "compaction",
  reason: "manual",
  state: "running",
  operationID,
  messageID,
  time: { created: 1, updated: 1 },
  ...overrides,
})

async function render(row: CompactionRow, state: string) {
  const ready = Promise.withResolvers<void>()
  function View() {
    useTheme()
    onMount(() => ready.resolve())
    return <CompactionLine row={row} />
  }
  const app = await testRender(
    () => (
      <TestTuiContexts paths={{ state }}>
        <TuiConfigProvider config={createTuiResolvedConfig()}>
          <KVProvider>
            <ThemeProvider mode="dark">
              <View />
            </ThemeProvider>
          </KVProvider>
        </TuiConfigProvider>
      </TestTuiContexts>
    ),
    { width: 80, height: 24 },
  )
  await ready.promise
  await app.renderOnce()
  return app
}

test("every refusal names what the operator can do next", () => {
  const causes = [
    "busy",
    "delegated",
    "empty",
    "unavailable",
    "ambiguous",
    "failed",
    "canceled",
    "lost",
    "invalid",
    "conflict",
  ] as const

  const messages = causes.map((cause) => compactionCauseMessage(cause))
  // Every cause has a message of its own, so one generic sentence for all of
  // them does not pass.
  expect(new Set(messages).size).toBe(causes.length)
  for (const message of messages) {
    expect(message.length).toBeGreaterThan(20)
    expect(message).toMatch(/\.$/)
  }
  // The message names the subject of its cause.
  expect(compactionCauseMessage("busy")).toContain("busy")
  expect(compactionCauseMessage("delegated")).toContain("delegated")
  expect(compactionCauseMessage("empty")).toContain("nothing new to summarize")
  expect(compactionCauseMessage("unavailable")).toContain("model")
  expect(compactionCauseMessage("ambiguous")).toContain("window")
  expect(compactionCauseMessage("failed")).toContain("provider")
  expect(compactionCauseMessage("canceled")).toContain("cancelled")
  expect(compactionCauseMessage("lost")).toContain("changed hands")
  expect(compactionCauseMessage("invalid")).toContain("usable summary")
  expect(compactionCauseMessage("conflict")).toContain("identity")
})

test("the authority refusal carries the typed cause of the line", () => {
  expect(compactionCauseOf({ status: 400, kind: "empty" })).toBe("empty")
  expect(compactionCauseOf({ status: 400, kind: "invalid" })).toBe("invalid")
  expect(compactionCauseOf({ status: 409, kind: "busy" })).toBe("busy")
  expect(compactionCauseOf({ status: 409, kind: "delegated" })).toBe("delegated")
  expect(compactionCauseOf({ status: 409, kind: "conflict" })).toBe("conflict")
  expect(compactionCauseOf({ status: 503 })).toBe("unavailable")
  expect(compactionCauseOf({ status: 500 })).toBe("failed")
  // An operation in progress is not a refusal: the line keeps running.
  expect(compactionCauseOf({ status: 409, kind: "running" })).toBeUndefined()
})

test("a terminal line keeps the identity of the operation and drops the draft", () => {
  const merged = mergeCompaction(
    line({ state: "running", draft: "partial text" }),
    line({ state: "completed", summary: "the accepted summary", time: { created: 1, updated: 2, completed: 2 } }),
  )

  expect(merged.id).toBe(operationID)
  expect(merged.state).toBe("completed")
  expect(merged.summary).toBe("the accepted summary")
  expect(merged.draft).toBeUndefined()
})

test("the live source turns the events of one compaction into one line", async () => {
  await using tmp = await tmpdir()
  await Bun.write(tmp.path + "/kv.json", "{}")
  const { app, emit, sync } = await mount((url) => {
    if (url.pathname === "/session/" + sessionID) return json(session)
    return undefined
  }, tmp.path)
  try {
    emit({
      directory: "/tmp",
      project: "proj_test",
      payload: {
        id: "evt_compaction_started",
        type: "session.next.compaction.started",
        properties: { timestamp: 10, sessionID, messageID, reason: "manual", operation },
      },
    })
    await wait(() => (sync.data.message[sessionID]?.length ?? 0) === 1)

    emit({
      directory: "/tmp",
      project: "proj_test",
      payload: {
        id: "evt_compaction_delta",
        type: "session.next.compaction.delta",
        properties: { timestamp: 11, sessionID, messageID, text: "## Objective\n" },
      },
    })
    await wait(() => compactionOf(sync.data.message[sessionID])?.draft !== undefined)

    const running = compactionOf(sync.data.message[sessionID])
    expect(running?.state).toBe("running")
    expect(running?.draft).toBe("## Objective\n")

    emit({
      directory: "/tmp",
      project: "proj_test",
      payload: {
        id: "evt_compaction_ended",
        type: "session.next.compaction.ended",
        properties: {
          timestamp: 12,
          sessionID,
          messageID,
          reason: "manual",
          text: "## Objective\nThe work.",
          recent: "the tail",
          operation,
        },
      },
    })
    await wait(() => compactionOf(sync.data.message[sessionID])?.state === "completed")

    const rows = sync.data.message[sessionID] ?? []
    expect(rows).toHaveLength(1)
    const completed = compactionOf(rows)
    expect(completed?.summary).toBe("## Objective\nThe work.")
    expect(completed?.draft).toBeUndefined()
    expect(completed?.time.completed).toBe(12)
  } finally {
    app.renderer.destroy()
  }
})

test("a refusal of the authority marks the line with its cause", async () => {
  await using tmp = await tmpdir()
  await Bun.write(tmp.path + "/kv.json", "{}")
  const { app, emit, sync } = await mount((url) => {
    if (url.pathname === "/session/" + sessionID) return json(session)
    return undefined
  }, tmp.path)
  try {
    emit({
      directory: "/tmp",
      project: "proj_test",
      payload: {
        id: "evt_compaction_failed",
        type: "session.next.compaction.failed",
        properties: { timestamp: 20, sessionID, operation, cause: "empty" },
      },
    })
    await wait(() => compactionOf(sync.data.message[sessionID])?.state === "failed")

    const refused = compactionOf(sync.data.message[sessionID])
    expect(refused?.cause).toBe("empty")
    expect(refused?.summary).toBeUndefined()
  } finally {
    app.renderer.destroy()
  }
})

test("the intent of the operator appears before the authority admits it", async () => {
  await using tmp = await tmpdir()
  await Bun.write(tmp.path + "/kv.json", "{}")
  const { app, sync } = await mount((url) => {
    if (url.pathname === "/session/" + sessionID) return json(session)
    return undefined
  }, tmp.path)
  try {
    sync.session.compaction.intent({ sessionID, operationID })

    const rows = sync.data.message[sessionID] ?? []
    expect(rows).toHaveLength(1)
    expect(compactionOf(rows)?.state).toBe("intent")
    expect(compactionOf(rows)?.id).toBe(operationID)

    sync.session.compaction.outcome({ sessionID, operationID, state: "failed", cause: "busy" })
    const refused = compactionOf(sync.data.message[sessionID])
    expect(refused?.state).toBe("failed")
    expect(refused?.cause).toBe("busy")
  } finally {
    app.renderer.destroy()
  }
})

test("a compaction outside the first page stays in the paginated history", async () => {
  await using tmp = await tmpdir()
  await Bun.write(tmp.path + "/kv.json", "{}")
  const compaction = {
    id: "msg_compaction_paged_0032",
    type: "compaction",
    reason: "manual",
    summary: "## Objective\nThe accepted work.",
    recent: "the tail",
    time: { created: 21 },
  }
  const older = Array.from({ length: 20 }, (_, index) => ({
    id: `msg_old_${index}`,
    type: "user",
    text: `old turn ${index}`,
    time: { created: index + 1 },
  }))
  const newer = Array.from({ length: 19 }, (_, index) => ({
    id: `msg_new_${index}`,
    type: "user",
    text: `new turn ${index}`,
    time: { created: 100 + index },
  }))
  const all = [...older, compaction, ...newer]
  const { app, sync } = await mount((url) => {
    if (url.pathname === "/session/" + sessionID) return json(session)
    if (url.pathname === "/session/" + sessionID + "/message") return json([])
    if (url.pathname === "/api/session/" + sessionID + "/message") {
      const cursor = url.searchParams.get("cursor")
      if (!cursor) return json({ data: all.slice(-15), cursor: { next: "older" } })
      if (cursor === "older") return json({ data: all.slice(5, 25), cursor: {} })
      return json({ data: all.slice(0, 5), cursor: {} })
    }
    return undefined
  }, tmp.path)
  try {
    await sync.session.sync(sessionID)
    await wait(() => (sync.data.message[sessionID]?.length ?? 0) > 0)

    await sync.session.previous(sessionID)
    await wait(() => (sync.session.history(sessionID)?.length ?? 0) > 0)

    const rows = sync.session.history(sessionID) ?? []
    const line = rows.find((row) => row.info.role === "compaction")
    expect(line?.info.id).toBe(compaction.id)
    expect(line?.parts.some((part) => part.type === "compaction")).toBe(true)
  } finally {
    app.renderer.destroy()
  }
})

test("the line of a run shows the partial summary and names it as partial", async () => {
  await using tmp = await tmpdir()
  await Bun.write(tmp.path + "/kv.json", "{}")
  const app = await render(line({ state: "running", draft: "## Objective" }), tmp.path)
  try {
    const frame = app.captureCharFrame()
    expect(frame).toContain("Compacting")
    expect(frame).toContain("partial")
    expect(frame).toContain("## Objective")
  } finally {
    await app.dispose()
  }
})

test("the line of a conclusion shows the summary", async () => {
  await using tmp = await tmpdir()
  await Bun.write(tmp.path + "/kv.json", "{}")
  const app = await render(line({ state: "completed", summary: "## Objective\nThe accepted work." }), tmp.path)
  try {
    const frame = app.captureCharFrame()
    expect(frame).toContain("Compaction")
    expect(frame).toContain("The accepted work.")
    expect(frame).not.toContain("partial")
  } finally {
    await app.dispose()
  }
})

test("the line of a refusal shows the cause", async () => {
  await using tmp = await tmpdir()
  await Bun.write(tmp.path + "/kv.json", "{}")
  const app = await render(line({ state: "failed", cause: "empty" }), tmp.path)
  try {
    const frame = app.captureCharFrame()
    expect(frame).toContain("Compaction refused")
    expect(frame).toContain(compactionCauseMessage("empty"))
  } finally {
    await app.dispose()
  }
})

test("uses a typed HTTP detail and falls back to the old response contract", () => {
  expect(compactionCauseOf({ status: 500, kind: "truncated" })).toBe("truncated")
  expect(compactionCauseOf({ status: 500, kind: "incomplete" })).toBe("incomplete")
  expect(compactionCauseOf({ status: 500, kind: "content-filter" })).toBe("content-filter")
  expect(compactionCauseOf({ status: 500, kind: "tool-calls" })).toBe("tool-calls")
  expect(compactionCauseOf({ status: 500 })).toBe("failed")
  expect(compactionCauseOf({ status: 400, kind: "unusable-summary" })).toBe("unusable-summary")
  expect(compactionCauseOf({ status: 503, kind: "insufficient-budget" })).toBe("insufficient-budget")
  expect(compactionCauseOf({ status: 503 })).toBe("unavailable")
})
