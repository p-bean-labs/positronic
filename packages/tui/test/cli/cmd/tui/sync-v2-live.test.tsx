/** @jsxImportSource @opentui/solid */
/**
 * Live delivery of durable V2 stream events (`session.next.*`) into the
 * legacy-shaped stores consumed by the default session renderer. V2 sessions
 * never emit the legacy `message.*` events, so without these cases the TUI
 * stays blank until a hydration reload.
 */
import { expect, test } from "bun:test"
import type { AssistantMessage, GlobalEvent, TextPart } from "@opencode-ai/sdk/v2"
import type { TranscriptRow } from "../../../../src/util/compaction"
import { tmpdir } from "../../../fixture/fixture"
import { json, mount, wait } from "./sync-fixture"

const assistantOf = (messages: TranscriptRow[] | undefined) =>
  messages?.find((message): message is AssistantMessage => message.role === "assistant")

const sessionID = "ses_v2_live"
const userMessageID = "msg_v2_user"
const assistantMessageID = "msg_v2_assistant"
const textID = "prt_v2_text"
const session = {
  id: sessionID,
  title: "v2 live",
  time: { created: 0, updated: 0 },
  version: "1.15.13",
  directory: "/tmp/opencode/packages/opencode",
}

function global(payload: GlobalEvent["payload"]): GlobalEvent {
  return { directory: "/tmp/other", project: "proj_test", payload }
}

// The generated event type still types timestamp as a number. The live SSE
// delivers DateTimeUtcFromMillis as { epochMillis }.
function reasoningEvent(id: string, type: string, properties: Record<string, unknown>): GlobalEvent {
  return global({ id, type, properties } as GlobalEvent["payload"])
}

function promptEvent(text: string) {
  return global({
    id: "evt_prompted",
    type: "session.next.prompted",
    properties: { timestamp: 1, sessionID, messageID: userMessageID, prompt: { text }, delivery: "steer" },
  })
}

function stepStarted() {
  return global({
    id: "evt_step_started",
    type: "session.next.step.started",
    properties: {
      timestamp: 2,
      sessionID,
      assistantMessageID,
      agent: "build",
      model: { id: "alpha-model", providerID: "alpha" },
    },
  })
}

function textStarted() {
  return global({
    id: "evt_text_started",
    type: "session.next.text.started",
    properties: { timestamp: 3, sessionID, assistantMessageID, textID },
  })
}

function textDelta(delta: string) {
  return global({
    id: `evt_text_delta_${delta}`,
    type: "session.next.text.delta",
    properties: { timestamp: 4, sessionID, assistantMessageID, textID, delta },
  })
}

function textEnded(text: string) {
  return global({
    id: "evt_text_ended",
    type: "session.next.text.ended",
    properties: { timestamp: 5, sessionID, assistantMessageID, textID, text },
  })
}

function stepEnded() {
  return global({
    id: "evt_step_ended",
    type: "session.next.step.ended",
    properties: {
      timestamp: 6,
      sessionID,
      assistantMessageID,
      finish: "stop",
      cost: 0,
      tokens: { input: 1, output: 2, reasoning: 0, cache: { read: 0, write: 0 } },
    },
  })
}

const persistedV2 = [
  { id: userMessageID, type: "user", time: { created: 1 }, text: "hello fixture" },
  {
    id: assistantMessageID,
    type: "assistant",
    time: { created: 2, completed: 6 },
    content: [{ id: textID, type: "text", text: "streamed answer" }],
  },
]

const mountDefault = (state: string, v2Messages: unknown[] = [], permissions: unknown[] = []) =>
  mount((url) => {
    if (url.pathname === `/session/${sessionID}`) return json(session)
    if (url.pathname === `/session/${sessionID}/message`) return json([])
    if (url.pathname === `/api/session/${sessionID}/message`) return json({ data: v2Messages })
    if (url.pathname === `/api/session/${sessionID}/permission`) return json({ data: permissions })
    if (url.pathname === "/permission") return json([])
    if (url.pathname === `/session/${sessionID}/todo` || url.pathname === `/session/${sessionID}/diff`) return json([])
    if (url.pathname === "/session") return json([session])
    return undefined
  }, state)

function v2Permission(id = "per_initial") {
  return {
    id,
    sessionID,
    action: "edit",
    resources: ["/workspace/file.ts"],
    save: [],
    metadata: {},
    source: { type: "tool" as const, messageID: assistantMessageID, callID: "call_edit" },
  }
}

test("a live V2 turn renders streamed text and settles completed", async () => {
  await using tmp = await tmpdir()
  await Bun.write(`${tmp.path}/kv.json`, "{}")
  const { app, emit, sync } = await mountDefault(tmp.path)
  try {
    emit(promptEvent("hello fixture"))
    emit(stepStarted())
    emit(textStarted())
    emit(textDelta("streamed "))
    emit(textDelta("answer"))
    emit(textEnded("streamed answer"))
    emit(stepEnded())

    await wait(() => sync.data.message[sessionID]?.length === 2)
    expect(sync.data.part[assistantMessageID]?.[0]).toMatchObject({ type: "text", text: "streamed answer" })
    const assistant = assistantOf(sync.data.message[sessionID])!
    expect(assistant).toMatchObject({
      id: assistantMessageID,
      modelID: "alpha-model",
      providerID: "alpha",
      finish: "stop",
      tokens: { input: 1, output: 2, reasoning: 0, cache: { read: 0, write: 0 } },
      time: { completed: 6 },
    })
  } finally {
    app.renderer.destroy()
  }
})

test("a live reasoning span keeps numeric start and end", async () => {
  await using tmp = await tmpdir()
  await Bun.write(`${tmp.path}/kv.json`, "{}")
  const { app, emit, sync } = await mountDefault(tmp.path)
  try {
    emit(promptEvent("hello fixture"))
    emit(stepStarted())
    emit(
      reasoningEvent("evt_reasoning_started", "session.next.reasoning.started", {
        timestamp: { epochMillis: 10 },
        sessionID,
        assistantMessageID,
        reasoningID: "rsn_live",
      }),
    )
    emit(
      reasoningEvent("evt_reasoning_ended", "session.next.reasoning.ended", {
        timestamp: { epochMillis: 1510 },
        sessionID,
        assistantMessageID,
        reasoningID: "rsn_live",
        text: "Checked the market",
      }),
    )

    await wait(() => sync.data.part[assistantMessageID]?.some((part) => part.id === "rsn_live"))
    expect(sync.data.part[assistantMessageID]?.find((part) => part.id === "rsn_live")).toMatchObject({
      type: "reasoning",
      text: "Checked the market",
      time: { start: 10, end: 1510 },
    })
  } finally {
    app.renderer.destroy()
  }
})

test("a live V2 step failure presents the error and returns to idle", async () => {
  await using tmp = await tmpdir()
  await Bun.write(`${tmp.path}/kv.json`, "{}")
  const { app, emit, sync } = await mountDefault(tmp.path)
  try {
    emit(promptEvent("hello fixture"))
    emit(stepStarted())
    emit(
      global({
        id: "evt_step_failed",
        type: "session.next.step.failed",
        properties: {
          timestamp: 7,
          sessionID,
          assistantMessageID,
          error: { type: "unknown", message: "HTTP transport failed" },
        },
      }),
    )

    await wait(() => sync.data.message[sessionID]?.length === 2)
    const assistant = assistantOf(sync.data.message[sessionID])
    expect(assistant?.time.completed).toBe(7)
    expect(assistant?.error).toEqual({ name: "UnknownError", data: { message: "HTTP transport failed" } })
  } finally {
    app.renderer.destroy()
  }
})

test("a live preparation failure presents actionable guidance", async () => {
  await using tmp = await tmpdir()
  await Bun.write(`${tmp.path}/kv.json`, "{}")
  const { app, emit, sync } = await mountDefault(tmp.path)
  try {
    emit(promptEvent("hello fixture"))
    emit(
      global({
        id: "evt_preparation_failed",
        type: "session.next.preparation.failed",
        properties: {
          timestamp: 8,
          sessionID,
          messageID: "msg_v2_preparation",
          inputIDs: [userMessageID],
          code: "model-unavailable",
          message: "The selected model is unavailable. Choose another available model.",
        },
      }),
    )

    await wait(() => sync.data.message[sessionID]?.length === 2)
    const failure = assistantOf(sync.data.message[sessionID])
    expect(failure?.role).toBe("assistant")
    expect(failure?.time.completed).toBe(8)
    expect(failure?.error).toEqual({
      name: "UnknownError",
      data: { message: "The selected model is unavailable. Choose another available model." },
    })
  } finally {
    app.renderer.destroy()
  }
})

test("stale hydration does not overwrite live V2 streamed text", async () => {
  await using tmp = await tmpdir()
  await Bun.write(`${tmp.path}/kv.json`, "{}")
  let resolveMessages!: (response: Response) => void
  const messages = new Promise<Response>((resolve) => {
    resolveMessages = resolve
  })
  let requested = false
  const { app, emit, sync } = await mount((url) => {
    if (url.pathname === `/session/${sessionID}`) return json(session)
    if (url.pathname === `/session/${sessionID}/message`) {
      requested = true
      return messages
    }
    if (url.pathname === `/api/session/${sessionID}/message`) return json({ data: [] })
    if (url.pathname === `/session/${sessionID}/todo` || url.pathname === `/session/${sessionID}/diff`) return json([])
    if (url.pathname === "/session") return json([session])
    return undefined
  }, tmp.path)
  try {
    const hydrate = sync.session.sync(sessionID)
    await wait(() => requested)
    emit(promptEvent("hello fixture"))
    emit(stepStarted())
    emit(textStarted())
    emit(textDelta("live streamed content"))
    await wait(
      () => ((sync.data.part[assistantMessageID]?.[0] as TextPart | undefined)?.text ?? "") !== "",
    )
    resolveMessages(
      json([
        {
          info: { id: assistantMessageID, sessionID, role: "assistant", time: { created: 2, completed: 6 } },
          parts: [{ id: textID, sessionID, messageID: assistantMessageID, type: "text", text: "" }],
        },
      ]),
    )
    await hydrate

    expect(sync.data.part[assistantMessageID]?.[0]).toMatchObject({ text: "live streamed content" })
  } finally {
    app.renderer.destroy()
  }
})

test("hydration after a live V2 turn does not duplicate messages or parts", async () => {
  await using tmp = await tmpdir()
  await Bun.write(`${tmp.path}/kv.json`, "{}")
  const { app, emit, sync } = await mountDefault(tmp.path, persistedV2)
  try {
    emit(promptEvent("hello fixture"))
    emit(stepStarted())
    emit(textStarted())
    emit(textDelta("streamed answer"))
    emit(textEnded("streamed answer"))
    emit(stepEnded())
    await wait(() => sync.data.message[sessionID]?.length === 2)

    await sync.session.sync(sessionID)

    expect(sync.data.message[sessionID]).toHaveLength(2)
    expect(sync.data.part[userMessageID]).toHaveLength(1)
    expect(sync.data.part[assistantMessageID]).toHaveLength(1)
    expect(sync.data.part[assistantMessageID]?.[0]).toMatchObject({ type: "text", text: "streamed answer" })
  } finally {
    app.renderer.destroy()
  }
})

test("an external_directory permission.v2.asked enters the prompt list and replied leaves it", async () => {
  await using tmp = await tmpdir()
  await Bun.write(`${tmp.path}/kv.json`, "{}")
  const { app, emit, sync } = await mountDefault(tmp.path)
  try {
    emit(
      global({
        id: "evt_permission_asked",
        type: "permission.v2.asked",
        properties: {
          id: "per_external",
          sessionID,
          action: "external_directory",
          resources: ["/home/bill/Projects/nanobot/docs/operations/mcp-docker-local-runbook.md"],
          save: ["/home/bill/Projects/nanobot/**"],
          metadata: {},
          source: { type: "tool", messageID: assistantMessageID, callID: "call_read" },
        },
      }),
    )
    await wait(() => (sync.data.permission[sessionID]?.length ?? 0) === 1)
    expect(JSON.parse(JSON.stringify(sync.data.permission[sessionID]?.[0]))).toEqual({
      id: "per_external",
      sessionID,
      permission: "external_directory",
      patterns: ["/home/bill/Projects/nanobot/docs/operations/mcp-docker-local-runbook.md"],
      always: ["/home/bill/Projects/nanobot/**"],
      metadata: {},
      tool: { messageID: assistantMessageID, callID: "call_read" },
    })

    emit(
      global({
        id: "evt_permission_replied",
        type: "permission.v2.replied",
        properties: { sessionID, requestID: "per_external", reply: "once" },
      }),
    )
    await wait(() => (sync.data.permission[sessionID]?.length ?? 0) === 0)
  } finally {
    app.renderer.destroy()
  }
})

test("permission refresh discovers pending V2 requests opened before the TUI", async () => {
  await using tmp = await tmpdir()
  await Bun.write(`${tmp.path}/kv.json`, "{}")
  const { app, sync } = await mountDefault(tmp.path, [], [v2Permission()])
  try {
    await sync.permission.refresh([sessionID])

    expect(JSON.parse(JSON.stringify(sync.data.permission[sessionID]))).toMatchObject([
      { id: "per_initial", sessionID, permission: "edit", patterns: ["/workspace/file.ts"] },
    ])
  } finally {
    app.renderer.destroy()
  }
})

test("a stale refresh cannot restore a permission resolved by another TUI", async () => {
  await using tmp = await tmpdir()
  await Bun.write(`${tmp.path}/kv.json`, "{}")
  const delayed = Promise.withResolvers<Response>()
  const { app, emit, sync } = await mount((url) => {
    if (url.pathname === `/session/${sessionID}`) return json(session)
    if (url.pathname === `/session/${sessionID}/message`) return json([])
    if (url.pathname === `/api/session/${sessionID}/message`) return json({ data: [] })
    if (url.pathname === `/session/${sessionID}/todo` || url.pathname === `/session/${sessionID}/diff`) return json([])
    if (url.pathname === `/api/session/${sessionID}/permission`) return delayed.promise
    if (url.pathname === "/permission") return json([])
    if (url.pathname === "/session") return json([session])
    return undefined
  }, tmp.path)
  try {
    const refresh = sync.permission.refresh([sessionID])
    emit(
      global({
        id: "evt_permission_asked_race",
        type: "permission.v2.asked",
        properties: v2Permission("per_race"),
      }),
    )
    await wait(() => (sync.data.permission[sessionID]?.length ?? 0) === 1)
    emit(
      global({
        id: "evt_permission_replied_race",
        type: "permission.v2.replied",
        properties: { sessionID, requestID: "per_race", reply: "once" },
      }),
    )
    await wait(() => (sync.data.permission[sessionID]?.length ?? 0) === 0)
    delayed.resolve(json({ data: [v2Permission("per_race")] }))
    await refresh

    expect(sync.data.permission[sessionID]).toEqual([])
  } finally {
    app.renderer.destroy()
  }
})

test("a canceled permission leaves the prompt list and keeps another request", async () => {
  await using tmp = await tmpdir()
  await Bun.write(`${tmp.path}/kv.json`, "{}")
  const { app, emit, sync } = await mountDefault(tmp.path)
  try {
    emit(global({ id: "evt_permission_asked_a", type: "permission.v2.asked", properties: v2Permission("per_a") }))
    emit(global({ id: "evt_permission_asked_b", type: "permission.v2.asked", properties: v2Permission("per_b") }))
    await wait(() => (sync.data.permission[sessionID]?.length ?? 0) === 2)

    emit(
      global({
        id: "evt_permission_canceled_a",
        type: "permission.v2.canceled",
        properties: { sessionID, requestID: "per_a" },
      }),
    )
    await wait(() => (sync.data.permission[sessionID]?.length ?? 0) === 1)

    expect(sync.data.permission[sessionID]?.map((request) => request.id)).toEqual(["per_b"])
  } finally {
    app.renderer.destroy()
  }
})

test("a stale refresh cannot restore a canceled permission", async () => {
  await using tmp = await tmpdir()
  await Bun.write(`${tmp.path}/kv.json`, "{}")
  const delayed = Promise.withResolvers<Response>()
  const { app, emit, sync } = await mount((url) => {
    if (url.pathname === `/session/${sessionID}`) return json(session)
    if (url.pathname === `/session/${sessionID}/message`) return json([])
    if (url.pathname === `/api/session/${sessionID}/message`) return json({ data: [] })
    if (url.pathname === `/session/${sessionID}/todo` || url.pathname === `/session/${sessionID}/diff`) return json([])
    if (url.pathname === `/api/session/${sessionID}/permission`) return delayed.promise
    if (url.pathname === "/permission") return json([])
    if (url.pathname === "/session") return json([session])
    return undefined
  }, tmp.path)
  try {
    const refresh = sync.permission.refresh([sessionID])
    emit(
      global({
        id: "evt_permission_asked_canceled",
        type: "permission.v2.asked",
        properties: v2Permission("per_canceled"),
      }),
    )
    await wait(() => (sync.data.permission[sessionID]?.length ?? 0) === 1)
    emit(
      global({
        id: "evt_permission_canceled_race",
        type: "permission.v2.canceled",
        properties: { sessionID, requestID: "per_canceled" },
      }),
    )
    await wait(() => (sync.data.permission[sessionID]?.length ?? 0) === 0)
    delayed.resolve(json({ data: [v2Permission("per_canceled")] }))
    await refresh

    expect(sync.data.permission[sessionID]).toEqual([])
  } finally {
    app.renderer.destroy()
  }
})

test("reconcile reads the authoritative list instead of an earlier snapshot", async () => {
  await using tmp = await tmpdir()
  await Bun.write(`${tmp.path}/kv.json`, "{}")
  const stale = Promise.withResolvers<Response>()
  let reads = 0
  const { app, sync } = await mount((url) => {
    if (url.pathname === `/session/${sessionID}`) return json(session)
    if (url.pathname === `/session/${sessionID}/message`) return json([])
    if (url.pathname === `/api/session/${sessionID}/message`) return json({ data: [] })
    if (url.pathname === `/session/${sessionID}/todo` || url.pathname === `/session/${sessionID}/diff`) return json([])
    if (url.pathname === `/api/session/${sessionID}/permission`) {
      reads += 1
      return reads === 1 ? stale.promise : json({ data: [] })
    }
    if (url.pathname === "/permission") return json([])
    if (url.pathname === "/session") return json([session])
    return undefined
  }, tmp.path)
  try {
    const first = sync.permission.refresh([sessionID])
    await wait(() => reads === 1)

    await sync.permission.reconcile([sessionID])

    expect(reads).toBe(2)
    expect(sync.data.permission[sessionID]).toEqual([])

    // The read that started before the confirmation cannot republish it.
    stale.resolve(json({ data: [v2Permission("per_stale")] }))
    await first
    expect(sync.data.permission[sessionID]).toEqual([])
  } finally {
    app.renderer.destroy()
  }
})

test("two V2 tool calls retain their own lifecycle across duplicate and late events", async () => {
  await using tmp = await tmpdir()
  await Bun.write(`${tmp.path}/kv.json`, "{}")
  const { app, emit, sync } = await mountDefault(tmp.path)
  const send = (event: string, callID: string, properties: Record<string, unknown> = {}) =>
    emit(reasoningEvent(crypto.randomUUID(), `session.next.tool.${event}`, {
      timestamp: 10, sessionID, assistantMessageID, callID, ...properties,
    }))
  const parts = () => sync.data.part[assistantMessageID] ?? []
  try {
    emit(stepStarted())
    send("input.started", "call_a", { name: "bash" })
    send("input.ended", "call_a", { text: '{"command":"pwd"}' })
    send("called", "call_b", { tool: "read", input: { path: "/fixture/note" } })
    await wait(() => parts().length === 2)
    expect(parts()[0]).toMatchObject({ callID: "call_a", state: { status: "pending", raw: '{"command":"pwd"}' } })
    expect(parts()[1]).toMatchObject({ callID: "call_b", state: { status: "running", input: { filePath: "/fixture/note" } } })

    send("called", "call_a", { tool: "bash", input: { command: "pwd" } })
    send("progress", "call_a", { structured: {}, content: [{ type: "text", text: "checkpoint" }] })
    await wait(() => {
      const part = parts()[0]
      return part?.type === "tool" && part.state.status === "running" && part.state.metadata?.output === "checkpoint"
    })
    const success = { structured: { exit: 0 }, content: [{ type: "text", text: "/fixture" }] }
    send("success", "call_a", success)
    send("success", "call_a", success)
    send("called", "call_a", { tool: "bash", input: { command: "old" } })
    send("progress", "call_a", { structured: {}, content: [{ type: "text", text: "old progress" }] })
    send("failed", "call_b", { error: { type: "unknown", message: "Tool execution interrupted" } })
    send("input.started", "call_b", { name: "read" })
    await wait(() => {
      const part = parts()[1]
      return part?.type === "tool" && part.state.status === "error"
    })
    expect(parts()).toHaveLength(2)
    expect(parts()[0]).toMatchObject({
      callID: "call_a", state: { status: "completed", output: "/fixture", input: { command: "pwd" } },
    })
    expect(parts()[1]).toMatchObject({
      callID: "call_b", state: { status: "error", error: "Tool execution interrupted" },
    })
  } finally {
    app.renderer.destroy()
  }
})
