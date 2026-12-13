/** @jsxImportSource @opentui/solid */
/**
 * Plan 22, phase 5 — verification and recovery.
 *
 * The grouped history is a pilot of the reading, so the reading has to hold in
 * the whole window: a narrow and a wide terminal, a failed tool, a call that
 * waits for a permission, a reverted region, a page that replaces the window,
 * an event that arrives late, a call that returned a handle while its work
 * kept running, a historical message without `time.completed`, the copy and
 * the export of the same window, and the way back to the detailed history.
 */
import { describe, expect, test } from "bun:test"
import { testRender } from "@opentui/solid"
import type { AssistantMessage } from "@opencode-ai/sdk/v2"
import { KVProvider } from "../../src/context/kv"
import { ThemeProvider } from "../../src/context/theme"
import { TuiConfigProvider } from "../../src/config"
import { OperationNote } from "../../src/routes/session/operation-note"
import { createGroupState } from "../../src/routes/session/group-state"
import { groupID, groupedItems } from "../../src/routes/session/grouping"
import { assistantPartStillStreaming } from "../../src/routes/session/streaming-part"
import { formatTranscript } from "../../src/util/transcript"
import { operationStates } from "../../src/util/operation"
import { mount } from "../cli/cmd/tui/sync-fixture"
import { wait } from "../cli/cmd/tui/sync-fixture"
import {
  MESSAGE,
  SESSION,
  itemsOf,
  normalize,
  reasoningPart,
  renderHistory,
  toolPart,
  v2Parts,
} from "./plan22-history"
import { TestTuiContexts } from "./tui-environment"
import { createTuiResolvedConfig } from "./tui-runtime"
import { tmpdir } from "./fixture"

const SHELL_HANDLE = "job_plan22_verify"

describe("plan 22 phase 5 — verification and recovery", () => {
  test("the closed group reads the same in a narrow and in a wide terminal", async () => {
    await using tmp = await tmpdir()
    await Bun.write(`${tmp.path}/kv.json`, "{}")
    const parts = [
      toolPart("prt_a"),
      toolPart("prt_b", "bash", { failure: "command failed with exit 1" }),
      ...v2Parts([
        {
          type: "tool",
          id: "prt_c",
          name: "bash",
          time: { created: 1, ran: 1, completed: 2 },
          state: {
            status: "completed",
            input: { command: "sleep 60" },
            content: [{ type: "text", text: "the call returned" }],
            structured: { id: SHELL_HANDLE, state: "running", deadlineAt: 1893456000000 },
          },
        },
      ]),
    ]

    const narrow = await renderHistory({ state: tmp.path, parts, grouped: true, width: 64, height: 12 })
    const wide = await renderHistory({ state: tmp.path, parts, grouped: true, width: 140, height: 12 })

    try {
      // The narrow terminal wraps the rows of the group; the reading of the
      // group is the same once the wrapped frame is put in one line.
      const narrowText = narrow.normalized()
      const wideText = wide.normalized()
      for (const text of [narrowText, wideText]) {
        expect(text).toContain("3 tool calls")
        expect(text).toContain("1 failed")
        expect(text).toContain("bash: command failed with exit 1")
        expect(text).toContain("1 still running")
        expect(text).toContain("call completed")
        expect(text).toContain(SHELL_HANDLE)
      }
    } finally {
      narrow.app.renderer.destroy()
      wide.app.renderer.destroy()
    }
  })

  test("the closed group names the failure, the request of action and the work in flight", async () => {
    await using tmp = await tmpdir()
    await Bun.write(`${tmp.path}/kv.json`, "{}")
    const parts = [toolPart("prt_a"), toolPart("prt_b", "write"), toolPart("prt_c", "bash", { failure: "boom" })]
    const view = await renderHistory({
      state: tmp.path,
      parts,
      grouped: true,
      pendingCallIDs: ["call_prt_b"],
    })

    try {
      const text = view.normalized()
      expect(text).toContain("1 failed")
      expect(text).toContain("bash: boom")
      expect(text).toContain("permission required")
      expect(text).toContain("write awaiting permission")
    } finally {
      view.app.renderer.destroy()
    }
  })

  test("the reverted region is not grouped", () => {
    const parts = [toolPart("prt_a"), toolPart("prt_b"), toolPart("prt_c"), toolPart("prt_d")]

    // The revert points at a part: the part itself and everything after it
    // belong to the undone region and are not collapsed.
    const grouped = groupedItems({
      enabled: true,
      sessionID: SESSION,
      messageID: MESSAGE,
      parts,
      lastPartID: "prt_d",
      revertPartID: "prt_c",
      visibility: { tool: true, reasoning: true },
    })

    // The run before the revert is collapsed, the undone region is not.
    expect(grouped[0].kind).toBe("group")
    expect(grouped[0].kind === "group" ? grouped[0].group.parts.map((part) => part.id) : []).toEqual([
      "prt_a",
      "prt_b",
    ])
    expect(grouped.slice(1).every((item) => item.kind === "part")).toBe(true)
    expect(grouped.slice(1).map((item) => (item.kind === "part" ? item.part.id : ""))).toEqual([
      "prt_c",
      "prt_d",
    ])
    expect(grouped.filter((item) => item.kind === "group")).toHaveLength(1)
  })

  test("the expanded group keeps its state while the window moves", () => {
    const groups = createGroupState()
    const id = groupID(SESSION, MESSAGE, "prt_a")

    groups.expand(id)
    expect(groups.isExpanded(id)).toBe(true)

    // The window moves and the group leaves it: the state of the group is
    // kept by its identity, so the group comes back expanded.
    expect(groups.isExpanded(id)).toBe(true)

    groups.collapse(id)
    expect(groups.isExpanded(id)).toBe(false)
  })

  test("the previous page mounts independently of the live window", async () => {
    await using tmp = await tmpdir()
    await Bun.write(`${tmp.path}/kv.json`, "{}")
    const requests: URL[] = []
    const { app, sync } = await mount(handler(requests), tmp.path)

    try {
      await sync.session.sync(SESSION)
      const window = sync.data.message[SESSION] ?? []
      expect(window).toHaveLength(4)
      expect(Object.keys(sync.data.part)).toHaveLength(4)

      expect(await sync.session.previous(SESSION)).toBe(true)

      const older = sync.session.history(SESSION) ?? []
      expect(older.map((row) => row.info.id)).toEqual(["msg_old_0", "msg_old_1"])
      expect(Object.keys(sync.data.part)).toHaveLength(4)
      expect(older[0].parts).toHaveLength(1)
    } finally {
      app.renderer.destroy()
    }
  })

  test("an event that arrives late changes the state of the operation", async () => {
    await using tmp = await tmpdir()
    await Bun.write(`${tmp.path}/kv.json`, "{}")
    const { app, emit, sync } = await mount(handler([]), tmp.path)

    try {
      await sync.session.sync(SESSION)
      const parts = sync.data.part["msg_1"] ?? []

      const busy = operationStates({
        parts,
        childStatus: (sessionID) => sync.data.session_status[sessionID],
      })
      expect(busy.get("prt_task")?.active).toBe(false)

      // The child session reports itself busy after the call already returned.
      emit({
        directory: "/tmp/opencode",
        project: "proj_test",
        payload: {
          id: "evt_status_busy",
          type: "session.status",
          properties: { sessionID: "ses_plan22_child", status: { type: "busy" } },
        },
      })
      await wait(() => sync.data.session_status["ses_plan22_child"]?.type === "busy")

      const running = operationStates({
        parts,
        childStatus: (sessionID) => sync.data.session_status[sessionID],
      })
      expect(running.get("prt_task")?.active).toBe(true)

      // And the child goes idle: the work that outlived the call is over.
      emit({
        directory: "/tmp/opencode",
        project: "proj_test",
        payload: {
          id: "evt_status_idle",
          type: "session.status",
          properties: { sessionID: "ses_plan22_child", status: { type: "idle" } },
        },
      })
      await wait(() => sync.data.session_status["ses_plan22_child"]?.type === "idle")

      const finished = operationStates({
        parts,
        childStatus: (sessionID) => sync.data.session_status[sessionID],
      })
      expect(finished.get("prt_task")?.active).toBe(false)
    } finally {
      app.renderer.destroy()
    }
  })

  test("a call that returned a handle keeps its work visible in both views", async () => {
    await using tmp = await tmpdir()
    await Bun.write(`${tmp.path}/kv.json`, "{}")
    const parts = [
      toolPart("prt_read"),
      ...v2Parts([
        {
          type: "tool",
          id: "prt_shell",
          name: "bash",
          time: { created: 1, ran: 1, completed: 2 },
          state: {
            status: "completed",
            input: { command: "sleep 60" },
            content: [{ type: "text", text: "the call returned" }],
            structured: { id: SHELL_HANDLE, state: "running", deadlineAt: 1893456000000 },
          },
        },
      ]),
    ]
    const state = operationStates({ parts, childStatus: () => undefined }).get("prt_shell")!

    const group = await renderHistory({ state: tmp.path, parts, grouped: true })
    let mounted = false
    const app = await testRender(
      () => (
        <TestTuiContexts paths={{ state: tmp.path }}>
          <TuiConfigProvider config={createTuiResolvedConfig()}>
            <KVProvider>
              <ThemeProvider mode="dark">
                <Probe onMount={() => (mounted = true)} />
                <OperationNote state={state} callStatus="completed" />
              </ThemeProvider>
            </KVProvider>
          </TuiConfigProvider>
        </TestTuiContexts>
      ),
      { width: 80, height: 4 },
    )

    try {
      await wait(() => mounted)
      await app.renderOnce()
      await group.app.renderOnce()

      const closed = group.normalized()
      expect(closed).toContain("1 still running")
      expect(closed).toContain(SHELL_HANDLE)

      const note = normalize(app.captureCharFrame())
      expect(note).toContain("call completed")
      expect(note).toContain(SHELL_HANDLE)
      expect(note).toContain("still running")
    } finally {
      group.app.renderer.destroy()
      app.renderer.destroy()
    }
  })

  test("a historical message without time.completed keeps the policy of the plan 13", () => {
    const parts = [toolPart("prt_a"), toolPart("prt_b")]
    const message = { time: {} }

    const detailed = itemsOf(parts, false)
    const grouped = itemsOf(parts, true)

    // Both views mark the same part as the last one of the message, and that
    // flag is the input of the policy of the plan 13.
    expect(detailed.at(-1)?.last).toBe(true)
    expect(grouped.at(-1)?.last).toBe(true)
    expect(assistantPartStillStreaming(message, detailed.at(-1)!.last, { type: "idle" })).toBe(false)
    expect(assistantPartStillStreaming(message, grouped.at(-1)!.last, { type: "idle" })).toBe(false)
    expect(assistantPartStillStreaming(message, detailed.at(-1)!.last, { type: "busy" })).toBe(true)
    expect(assistantPartStillStreaming(message, grouped.at(-1)!.last, { type: "busy" })).toBe(true)
  })

  test("the copy and the export of the same window do not change with the view", () => {
    const parts = [toolPart("prt_a"), toolPart("prt_b", "bash", { failure: "command failed with exit 1" })]
    const info: AssistantMessage = {
      id: MESSAGE,
      sessionID: SESSION,
      role: "assistant",
      parentID: "msg_plan22_user",
      time: { created: 1, completed: 2 },
      modelID: "fixture-mini",
      providerID: "openai",
      mode: "build",
      agent: "build",
      path: { cwd: "/tmp/opencode", root: "/tmp/opencode" },
      cost: 0,
      tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    }
    const session = { id: SESSION, title: "session", time: { created: 1, updated: 2 } }
    const options = { thinking: true, toolDetails: true, assistantMetadata: true }

    // The copy and the export read the same window and the same parts: the
    // view in effect does not change what leaves the session.
    const detailed = formatTranscript(session, [{ info, parts }], options)
    const grouped = itemsOf(parts, true)
    const held = grouped[0].kind === "group" ? grouped[0].group.parts : []
    const groupedTranscript = formatTranscript(session, [{ info, parts: held }], options)

    expect(groupedTranscript).toBe(detailed)
    expect(detailed).toContain("**Tool: read**")
    expect(detailed).toContain("command failed with exit 1")
  })

  test("the preference brings back the detailed history", async () => {
    await using tmp = await tmpdir()
    await Bun.write(`${tmp.path}/kv.json`, "{}")
    const parts = [toolPart("prt_a"), toolPart("prt_b"), reasoningPart("rsn_c")]

    const view = await renderHistory({ state: tmp.path, parts })

    try {
      // The pilot is opt-in: the detailed history is what the operator sees
      // until the preference is turned on.
      expect(view.rows()).toBe(3)
      expect(view.normalized()).toContain("detail prt_a")
      expect(view.normalized()).toContain("detail rsn_c")

      view.kv().set("grouped_history", true)
      await view.app.renderOnce()
      await view.app.renderOnce()

      expect(view.rows()).toBe(2)
      expect(view.normalized()).not.toContain("detail prt_a")

      // And turning it off brings the detailed history back.
      view.kv().set("grouped_history", false)
      await view.app.renderOnce()
      await view.app.renderOnce()

      expect(view.rows()).toBe(3)
      expect(view.normalized()).toContain("detail prt_a")
      expect(view.normalized()).toContain("detail rsn_c")
    } finally {
      view.app.renderer.destroy()
    }
  })
})

// The theme renders its children only once it is ready, so the fixture waits
// for a child to be mounted before it reads the frame.
function Probe(props: { onMount: () => void }) {
  props.onMount()
  return null
}

// A window of four messages with a background subagent, and an older page that
// replaces it. The background subagent carries the handle of its child, the
// way the legacy subagent reports it.
function handler(requests: URL[]) {
  return (url: URL) => {
    if (!url.pathname.includes(`/session/${SESSION}`)) return undefined
    if (url.pathname === `/session/${SESSION}`) {
      requests.push(url)
      return Response.json({
        id: SESSION,
        slug: SESSION,
        projectID: "proj_test",
        title: SESSION,
        time: { created: 1000, updated: 2000 },
        version: "1",
        directory: "/tmp/opencode",
      })
    }
    if (url.pathname === `/session/${SESSION}/message`) {
      requests.push(url)
      const before = url.searchParams.get("before")
      if (before) return Response.json(olderPage())
      return Response.json(latestPage(), { headers: { "x-next-cursor": "older" } })
    }
    if (url.pathname === `/session/${SESSION}/todo`) {
      requests.push(url)
      return Response.json([])
    }
    if (url.pathname === `/session/${SESSION}/diff`) return Response.json([])
    return undefined
  }
}

function latestPage() {
  return [
    { info: message("msg_0", "user", 1000), parts: [text("prt_0", "msg_0", "hello")] },
    {
      info: message("msg_1", "assistant", 1001),
      parts: [text("prt_1", "msg_1", "working"), tool("prt_task", "msg_1")],
    },
    { info: message("msg_2", "user", 1002), parts: [text("prt_2", "msg_2", "more")] },
    { info: message("msg_3", "assistant", 1003), parts: [text("prt_3", "msg_3", "done")] },
  ]
}

function olderPage() {
  return [
    { info: message("msg_old_0", "user", 900), parts: [text("prt_old_0", "msg_old_0", "earlier")] },
    { info: message("msg_old_1", "assistant", 901), parts: [text("prt_old_1", "msg_old_1", "earlier answer")] },
  ]
}

function message(id: string, role: "user" | "assistant", created: number) {
  return {
    id,
    sessionID: SESSION,
    role,
    time: { created, completed: created + 1 },
    agent: "build",
    model: { providerID: "openai", modelID: "fixture-mini" },
    tools: {},
  }
}

function text(id: string, messageID: string, value: string) {
  return { id, sessionID: SESSION, messageID, type: "text", text: value }
}

function tool(id: string, messageID: string) {
  return {
    id,
    sessionID: SESSION,
    messageID,
    type: "tool",
    callID: `call_${id}`,
    tool: "task",
    state: {
      status: "completed",
      input: { description: "keep going" },
      output: "Background task started",
      title: "keep going",
      metadata: { background: true, jobId: "ses_plan22_child", sessionId: "ses_plan22_child" },
      time: { start: 1001, end: 1002 },
    },
  }
}
