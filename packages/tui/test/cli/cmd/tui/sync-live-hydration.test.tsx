/** @jsxImportSource @opentui/solid */
import { expect, test } from "bun:test"
import type { GlobalEvent } from "@opencode-ai/sdk/v2"
import { tmpdir } from "../../../fixture/fixture"
import { json, mount, wait } from "./sync-fixture"

const sessionID = "ses_hydration_race"
const messageID = "msg_hydration_race"
const partID = "prt_hydration_race"
const session = {
  id: sessionID,
  title: "race",
  time: { created: 0, updated: 0 },
  version: "1.15.13",
  directory: "/tmp/opencode/packages/opencode",
}
const assistant = {
  id: messageID,
  sessionID,
  role: "assistant" as const,
  agent: "build",
  modelID: "model",
  providerID: "test",
  mode: "build",
  parentID: "msg_user",
  path: { cwd: session.directory, root: session.directory },
  cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: 1, completed: 2 },
}

function global(payload: GlobalEvent["payload"]): GlobalEvent {
  return { directory: "/tmp/other", project: "proj_test", payload }
}

test("live messages use creation time with an ID tie-break", async () => {
  await using tmp = await tmpdir()
  await Bun.write(`${tmp.path}/kv.json`, "{}")
  const { app, emit, sync } = await mount(undefined, tmp.path)
  const messages = [
    { ...assistant, id: "msg_a", time: { created: 30, completed: 31 } },
    { ...assistant, id: "msg_z", time: { created: 10, completed: 11 } },
    { ...assistant, id: "msg_m", time: { created: 20, completed: 21 } },
    { ...assistant, id: "msg_b", time: { created: 20, completed: 21 } },
  ]

  try {
    for (const info of messages) {
      emit(global({ id: `evt_${info.id}`, type: "message.updated", properties: { sessionID, info } }))
    }
    await wait(() => sync.data.message[sessionID]?.length === messages.length)

    expect(sync.data.message[sessionID].map((message) => message.id)).toEqual(["msg_z", "msg_b", "msg_m", "msg_a"])
  } finally {
    app.renderer.destroy()
  }
})

test("stale session hydration does not overwrite live message parts", async () => {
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
    if (url.pathname === `/session/${sessionID}/todo` || url.pathname === `/session/${sessionID}/diff`) return json([])
    return undefined
  }, tmp.path)

  try {
    const hydrate = sync.session.sync(sessionID)
    await wait(() => requested)
    emit(global({ id: "evt_message", type: "message.updated", properties: { sessionID, info: assistant } }))
    emit(
      global({
        id: "evt_part",
        type: "message.part.updated",
        properties: {
          sessionID,
          time: 2,
          part: { id: partID, sessionID, messageID, type: "text", text: "visible live content" },
        },
      }),
    )
    await wait(() => sync.data.part[messageID]?.[0]?.type === "text")

    resolveMessages(
      json([
        {
          info: assistant,
          parts: [{ id: partID, sessionID, messageID, type: "text", text: "" }],
        },
      ]),
    )
    await hydrate

    expect(sync.data.part[messageID][0]).toMatchObject({ text: "visible live content" })
  } finally {
    app.renderer.destroy()
  }
})

test("orphan live deltas do not suppress hydrated parts", async () => {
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
    if (url.pathname === `/session/${sessionID}/todo` || url.pathname === `/session/${sessionID}/diff`) return json([])
    return undefined
  }, tmp.path)

  try {
    const hydrate = sync.session.sync(sessionID)
    await wait(() => requested)
    emit(
      global({
        id: "evt_delta",
        type: "message.part.delta",
        properties: { sessionID, messageID, partID, field: "text", delta: "ignored until part exists" },
      }),
    )
    resolveMessages(
      json([{ info: assistant, parts: [{ id: partID, sessionID, messageID, type: "text", text: "hydrated" }] }]),
    )
    await hydrate

    expect(sync.data.part[messageID][0]).toMatchObject({ text: "hydrated" })
  } finally {
    app.renderer.destroy()
  }
})

test("hydration does not clear text streamed before it starts", async () => {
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
    if (url.pathname === `/session/${sessionID}/todo` || url.pathname === `/session/${sessionID}/diff`) return json([])
    return undefined
  }, tmp.path)

  try {
    emit(global({ id: "evt_message", type: "message.updated", properties: { sessionID, info: assistant } }))
    emit(
      global({
        id: "evt_part",
        type: "message.part.updated",
        properties: {
          sessionID,
          time: 1,
          part: { id: partID, sessionID, messageID, type: "text", text: "" },
        },
      }),
    )
    emit(
      global({
        id: "evt_delta",
        type: "message.part.delta",
        properties: { sessionID, messageID, partID, field: "text", delta: "visible streamed content" },
      }),
    )
    await wait(() => sync.data.part[messageID]?.[0]?.type === "text" && sync.data.part[messageID][0].text !== "")
    const hydrate = sync.session.sync(sessionID)
    await wait(() => requested)
    resolveMessages(json([{ info: assistant, parts: [{ id: partID, sessionID, messageID, type: "text", text: "" }] }]))
    await hydrate

    expect(sync.data.part[messageID][0]).toMatchObject({ text: "visible streamed content" })
  } finally {
    app.renderer.destroy()
  }
})

test("live messages merged during hydration retain the 30 message window", async () => {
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
    if (url.pathname === `/session/${sessionID}/todo` || url.pathname === `/session/${sessionID}/diff`) return json([])
    return undefined
  }, tmp.path)

  try {
    const hydrate = sync.session.sync(sessionID)
    await wait(() => requested)
    const live = { ...assistant, id: "msg_z_live" }
    emit(global({ id: "evt_live", type: "message.updated", properties: { sessionID, info: live } }))
    await wait(() => sync.data.message[sessionID]?.some((message) => message.id === live.id) ?? false)
    resolveMessages(
      json(
        Array.from({ length: 100 }, (_, index) => {
          const id = `msg_${String(index).padStart(3, "0")}`
          return {
            info: { ...assistant, id },
            parts: [{ id: `prt_${id}`, sessionID, messageID: id, type: "text", text: id }],
          }
        }),
      ),
    )
    await hydrate

    expect(sync.data.message[sessionID]).toHaveLength(30)
    expect(sync.data.message[sessionID].at(-1)?.id).toBe(live.id)
    expect(sync.data.message[sessionID].some((message) => message.id === "msg_000")).toBe(false)
    expect(sync.data.part.msg_000).toBeUndefined()
  } finally {
    app.renderer.destroy()
  }
})

test("a message removed during hydration does not regain stale parts", async () => {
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
    if (url.pathname === `/session/${sessionID}/todo` || url.pathname === `/session/${sessionID}/diff`) return json([])
    return undefined
  }, tmp.path)

  try {
    emit(global({ id: "evt_message", type: "message.updated", properties: { sessionID, info: assistant } }))
    await wait(() => sync.data.message[sessionID]?.length === 1)
    const hydrate = sync.session.sync(sessionID)
    await wait(() => requested)
    emit(global({ id: "evt_removed", type: "message.removed", properties: { sessionID, messageID } }))
    await wait(() => sync.data.message[sessionID]?.length === 0)
    resolveMessages(
      json([{ info: assistant, parts: [{ id: partID, sessionID, messageID, type: "text", text: "stale" }] }]),
    )
    await hydrate

    expect(sync.data.message[sessionID]).toEqual([])
    expect(sync.data.part[messageID]).toBeUndefined()
  } finally {
    app.renderer.destroy()
  }
})

test("a previous page survives a disjoint live delta but cannot publish after view changes or reconnection", async () => {
  let release: ((response: Response) => void) | undefined
  let reads = 0
  const path = `/session/${sessionID}/message`
  const text = (value: string) => ({ id: partID, messageID, sessionID, type: "text" as const, text: value })
  const { app, sync, emit, project } = await mount((url) => {
    if (url.pathname === `/session/${sessionID}`) return json(session)
    if (url.pathname === `/session/${sessionID}/todo`) return json([])
    if (url.pathname !== path) return
    if (url.searchParams.has("before")) {
      expect(url.searchParams.get("before")).toBe("tail")
      return new Promise<Response>((resolve) => { release = resolve })
    }
    reads++
    return json([{ info: assistant, parts: [text("current")] }], { headers: { "x-next-cursor": "tail" } })
  })
  const pending = () => [sessionID]
  let deactivate = sync.session.activate(sessionID, pending)
  const connect = (id: string) => emit(global({ id, type: "server.connected", properties: {} }))
  const old = () => json([{ info: { ...assistant, id: "msg_older" }, parts: [] }],
    { headers: { "x-next-cursor": "obsolete" } })
  try {
    connect("evt_connected_1")
    await sync.session.sync(sessionID)
    const pageDuringStream = sync.session.previous(sessionID)
    await wait(() => !!release)
    const delta = global({
      id: "evt_once",
      type: "message.part.delta",
      properties: { sessionID, messageID, partID, field: "text", delta: " live" },
    })
    emit(delta)
    emit(delta)
    await wait(() => sync.data.part[messageID]?.[0]?.type === "text" &&
      sync.data.part[messageID][0].text === "current live")
    release!(old())
    expect(await pageDuringStream).toBe(true)
    expect(sync.session.history(sessionID)?.[0].info.id).toBe("msg_older")
    expect(sync.data.message[sessionID].map((message) => message.id)).toEqual([messageID])
    deactivate()
    deactivate = sync.session.activate(sessionID, pending)

    for (const change of [
      async () => {
        project.workspace.set("ws_other")
        project.workspace.set()
      },
      async () => {
        deactivate()
        deactivate = sync.session.activate(sessionID, pending)
      },
      async () => {
        connect("evt_connected_2")
        await wait(() => reads === 2 && sync.reconciliation() === "current")
      },
    ]) {
      release = undefined
      const page = sync.session.previous(sessionID)
      await wait(() => !!release)
      await change()
      release!(old())
      expect(await page).toBeUndefined()
      expect(sync.data.message[sessionID].map((message) => message.id)).toEqual([messageID])
    }

    release = undefined
    const page = sync.session.previous(sessionID)
    await wait(() => !!release)
    const current = sync.session.get(sessionID)!
    emit(global({ id: "evt_moved", type: "session.updated", properties: {
      sessionID,
      info: { ...current, directory: "/tmp/moved" },
    } }))
    await wait(() => sync.session.get(sessionID)?.directory === "/tmp/moved")
    release!(old())
    expect(await page).toBeUndefined()
  } finally {
    deactivate()
    app.renderer.destroy()
  }
})

test("a deleted session cannot be restored by a captured hydration", async () => {
  let release: ((response: Response) => void) | undefined
  const { app, sync, emit } = await mount((url) => {
    if (url.pathname === `/session/${sessionID}`) return json(session)
    if (url.pathname === `/session/${sessionID}/todo`) return json([])
    if (url.pathname === `/session/${sessionID}/message`) {
      return new Promise<Response>((resolve) => { release = resolve })
    }
  })
  try {
    const hydration = sync.session.sync(sessionID)
    await wait(() => !!release)
    emit(global({
      id: "evt_deleted",
      type: "session.deleted",
      properties: { sessionID, info: { ...session, projectID: "proj_test", slug: "race" } },
    }))
    await Bun.sleep(30)
    release!(json([{ info: assistant, parts: [] }], { headers: { "x-next-cursor": "obsolete" } }))
    await hydration
    expect(sync.session.get(sessionID)).toBeUndefined()
    expect(sync.data.message[sessionID]).toBeUndefined()
    expect(await sync.session.previous(sessionID)).toBe(false)
  } finally {
    app.renderer.destroy()
  }
})

test("a pending question resolved during reconciliation stays resolved", async () => {
  const question = { id: "que_fixture", sessionID, questions: [] }
  let release: ((response: Response) => void) | undefined
  const { app, sync, emit } = await mount((url) => {
    if (url.pathname === `/session/${sessionID}`) return json(session)
    if (url.pathname === `/session/${sessionID}/todo`) return json([])
    if (url.pathname === `/session/${sessionID}/message`) return json([])
    if (url.pathname === `/api/session/${sessionID}/question`) {
      return new Promise<Response>((resolve) => { release = resolve })
    }
  })
  const deactivate = sync.session.activate(sessionID, () => [sessionID])
  try {
    emit(global({ id: "evt_asked", type: "question.v2.asked", properties: question }))
    await wait(() => sync.data.question[sessionID]?.length === 1)
    // The worker delivers global disposal via RPC when its instance state is reloaded.
    emit(global({ id: "evt_disposal", type: "global.disposed", properties: {} }))
    await wait(() => !!release)
    emit(global({
      id: "evt_replied",
      type: "question.v2.replied",
      properties: { sessionID, requestID: question.id, answers: [["yes"]] },
    }))
    release!(json({ data: [question] }))
    await wait(() => sync.reconciliation() === "current")
    expect(sync.data.question[sessionID]).toEqual([])
  } finally {
    deactivate()
    app.renderer.destroy()
  }
})

test("a tool event without its base projection triggers another tail read", async () => {
  const callID = "call_missing_base"
  const projected = (status: "running" | "completed") => json({
    data: [{
      id: messageID,
      type: "assistant",
      time: { created: 1 },
      content: [{
        id: callID,
        type: "tool",
        name: "read",
        time: { created: 1, ran: 2, completed: 3 },
        state: { status, input: { path: "note" }, content: [{ type: "text", text: "done" }] },
      }],
    }],
  })
  let release: ((response: Response) => void) | undefined
  const { app, sync, emit } = await mount((url) => {
    if (url.pathname === `/session/${sessionID}`) return json(session)
    if (url.pathname === `/session/${sessionID}/todo`) return json([])
    if (url.pathname === `/session/${sessionID}/message`) return json([])
    if (url.pathname === `/api/session/${sessionID}/message`) {
      if (release) return projected("completed")
      return new Promise<Response>((resolve) => { release = resolve })
    }
  })
  const deactivate = sync.session.activate(sessionID, () => [sessionID])
  try {
    const hydration = sync.session.sync(sessionID)
    await wait(() => !!release)
    emit(global({
      id: "evt_tool_completed",
      type: "session.next.tool.success",
      properties: {
        sessionID, assistantMessageID: messageID, callID, timestamp: 3,
        content: [], structured: {}, provider: { executed: false },
      },
    }))
    release!(projected("running"))
    await hydration
    await wait(() => {
      const part = sync.data.part[messageID]?.[0]
      return part?.type === "tool" && part.state.status === "completed"
    })
  } finally {
    deactivate()
    app.renderer.destroy()
  }
})
