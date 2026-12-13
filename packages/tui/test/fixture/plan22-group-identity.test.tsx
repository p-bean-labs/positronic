/** @jsxImportSource @opentui/solid */
/**
 * Plan 22, phase 2 — grouping and expansion identity.
 *
 * The grouped history collapses the contiguous tool and reasoning runs of an
 * assistant message. The identity of a group is the session, the message and
 * the part that starts it, so the expansion survives the window updates that
 * push messages out and the page changes that replace the window. The anchor
 * of the group keeps the reading place when the group opens or closes.
 *
 * This fixture pins the limits that end a group (message, text, compaction and
 * revert), the visibility preferences that keep their meaning, the identity
 * and expansion across a window update and a page change, and the anchor
 * around the group header.
 */
import { describe, expect, test } from "bun:test"
import { testRender } from "@opentui/solid"
import { createMockMouse } from "@opentui/core/testing"
import type { ScrollBoxRenderable } from "@opentui/core"
import { For, createSignal } from "solid-js"
import type { Part } from "@opencode-ai/sdk/v2"
import { KVProvider } from "../../src/context/kv"
import { ThemeProvider } from "../../src/context/theme"
import { TuiConfigProvider } from "../../src/config"
import { Group, groupDOMID, toggleGroup } from "../../src/routes/session/group"
import { createGroupState } from "../../src/routes/session/group-state"
import { groupID, groupParts, groupSummary, type GroupedItem } from "../../src/routes/session/grouping"
import { json, mount, wait } from "../cli/cmd/tui/sync-fixture"
import { TestTuiContexts } from "./tui-environment"
import { createTuiResolvedConfig } from "./tui-runtime"
import { tmpdir } from "./fixture"

const SESSION = "ses_plan22_group"
const MESSAGE = "msg_plan22_assistant"
const FIRST_CREATED = 1000

function toolPart(id: string, tool = "read"): Part {
  return {
    id,
    sessionID: SESSION,
    messageID: MESSAGE,
    type: "tool",
    callID: `call_${id}`,
    tool,
    state: {
      status: "completed",
      input: { filePath: `${id}.md` },
      output: `output of ${id}`,
      title: `${id}.md`,
      metadata: {},
      time: { start: 1, end: 2 },
    },
  }
}

function reasoningPart(id: string): Part {
  return {
    id,
    sessionID: SESSION,
    messageID: MESSAGE,
    type: "reasoning",
    text: `thought ${id}`,
    time: { start: 1, end: 2 },
  }
}

function textPart(id: string): Part {
  return {
    id,
    sessionID: SESSION,
    messageID: MESSAGE,
    type: "text",
    text: `answer ${id}`,
  }
}

const VISIBLE = { tool: true, reasoning: true }
const TOOLS_ONLY = { tool: true, reasoning: false }

function kinds(items: GroupedItem[]) {
  return items.map((item) => (item.kind === "group" ? `group:${item.group.kind}` : item.part.type))
}

describe("plan 22 phase 2 — grouping and expansion identity", () => {
  test("a contiguous run of tools becomes one group identified by its first part", () => {
    const items = groupParts({
      sessionID: SESSION,
      messageID: MESSAGE,
      parts: [toolPart("prt_a"), toolPart("prt_b"), toolPart("prt_c")],
      visibility: VISIBLE,
    })

    expect(kinds(items)).toEqual(["group:tool"])
    const group = items[0].kind === "group" ? items[0].group : undefined
    expect(group?.id).toBe(groupID(SESSION, MESSAGE, "prt_a"))
    expect(group?.firstPartID).toBe("prt_a")
    expect(group?.lastPartID).toBe("prt_c")
    expect(group?.parts.map((part) => part.id)).toEqual(["prt_a", "prt_b", "prt_c"])
    expect(groupSummary(group!)).toBe("3 tool calls · read")
  })

  test("a single part is not a group", () => {
    const items = groupParts({
      sessionID: SESSION,
      messageID: MESSAGE,
      parts: [toolPart("prt_a"), textPart("prt_b")],
      visibility: VISIBLE,
    })

    expect(kinds(items)).toEqual(["tool", "text"])
  })

  test("text ends the group and the change between tools and reasoning ends it", () => {
    const items = groupParts({
      sessionID: SESSION,
      messageID: MESSAGE,
      parts: [
        toolPart("prt_a"),
        toolPart("prt_b"),
        textPart("prt_c"),
        toolPart("prt_d"),
        reasoningPart("prt_e"),
        reasoningPart("prt_f"),
      ],
      visibility: VISIBLE,
    })

    expect(kinds(items)).toEqual(["group:tool", "text", "tool", "group:reasoning"])
    const reasoning = items[3].kind === "group" ? items[3].group : undefined
    expect(reasoning?.id).toBe(groupID(SESSION, MESSAGE, "prt_e"))
    expect(groupSummary(reasoning!)).toBe("2 thoughts")
  })

  test("a compaction divider ends the grouping of the message", () => {
    const compaction: Part = {
      id: "prt_compaction",
      sessionID: SESSION,
      messageID: MESSAGE,
      type: "compaction",
      auto: false,
    }
    const items = groupParts({
      sessionID: SESSION,
      messageID: MESSAGE,
      parts: [toolPart("prt_a"), toolPart("prt_b"), compaction, toolPart("prt_c"), toolPart("prt_d")],
      visibility: VISIBLE,
    })

    expect(kinds(items)).toEqual(["tool", "tool", "compaction", "tool", "tool"])
  })

  test("the part a revert points at ends the group", () => {
    const items = groupParts({
      sessionID: SESSION,
      messageID: MESSAGE,
      parts: [toolPart("prt_a"), toolPart("prt_b"), toolPart("prt_c"), toolPart("prt_d")],
      revertPartID: "prt_c",
      visibility: VISIBLE,
    })

    expect(kinds(items)).toEqual(["group:tool", "tool", "tool"])
    const group = items[0].kind === "group" ? items[0].group : undefined
    expect(group?.parts.map((part) => part.id)).toEqual(["prt_a", "prt_b"])
  })

  test("a message that summarises a compaction is never grouped", () => {
    const items = groupParts({
      sessionID: SESSION,
      messageID: MESSAGE,
      parts: [toolPart("prt_a"), toolPart("prt_b")],
      summary: true,
      visibility: VISIBLE,
    })

    expect(kinds(items)).toEqual(["tool", "tool"])
  })

  test("the visibility preferences keep their meaning", () => {
    const parts = [toolPart("prt_a"), toolPart("prt_b"), reasoningPart("prt_c"), reasoningPart("prt_d")]

    expect(kinds(groupParts({ sessionID: SESSION, messageID: MESSAGE, parts, visibility: VISIBLE }))).toEqual([
      "group:tool",
      "group:reasoning",
    ])
    expect(
      kinds(groupParts({ sessionID: SESSION, messageID: MESSAGE, parts, visibility: TOOLS_ONLY })),
    ).toEqual(["group:tool", "reasoning", "reasoning"])
    expect(
      kinds(groupParts({ sessionID: SESSION, messageID: MESSAGE, parts, visibility: { tool: false, reasoning: false } })),
    ).toEqual(["tool", "tool", "reasoning", "reasoning"])
  })

  test("the expansion follows the group identity while the window moves", async () => {
    await using tmp = await tmpdir()
    await Bun.write(`${tmp.path}/kv.json`, "{}")
    const requests: URL[] = []
    const { app, emit, sync } = await mount(handler(requests), tmp.path)

    try {
      await sync.session.sync(SESSION)
      const window = sync.data.message[SESSION] ?? []
      expect(window).toHaveLength(30)

      const groups = createGroupState()
      const target = window.find((message) => message.role === "assistant")!
      const targetParts = sync.data.part[target.id] ?? []
      const group = groupParts({
        sessionID: SESSION,
        messageID: target.id,
        parts: targetParts,
        visibility: VISIBLE,
      }).find((item) => item.kind === "group")
      expect(group?.kind).toBe("group")
      if (group?.kind !== "group") throw new Error("expected a group")
      const identity = group.group.id

      groups.expand(identity)
      expect(groups.isExpanded(identity)).toBe(true)

      const oldest = window[0]
      emit({
        directory: "/tmp/opencode",
        project: "proj_test",
        payload: {
          id: "evt_step_started",
          type: "session.next.step.started",
          properties: {
            timestamp: FIRST_CREATED + 100,
            sessionID: SESSION,
            assistantMessageID: "msg_plan22_live",
            agent: "build",
            model: { id: "fixture-mini", providerID: "openai" },
          },
        },
      })
      await wait(() => (sync.data.message[SESSION] ?? []).at(-1)?.id === "msg_plan22_live")

      const moved = sync.data.message[SESSION] ?? []
      expect(moved).toHaveLength(30)
      expect(moved.some((message) => message.id === oldest.id)).toBe(false)
      expect(moved.some((message) => message.id === target.id)).toBe(true)

      const after = groupParts({
        sessionID: SESSION,
        messageID: target.id,
        parts: sync.data.part[target.id] ?? [],
        visibility: VISIBLE,
      }).find((item) => item.kind === "group")
      expect(after?.kind === "group" ? after.group.id : undefined).toBe(identity)
      expect(groups.isExpanded(identity)).toBe(true)
    } finally {
      app.renderer.destroy()
    }
  })

  test("the expansion of a group that left the window is retained when the page changes", async () => {
    await using tmp = await tmpdir()
    await Bun.write(`${tmp.path}/kv.json`, "{}")
    const requests: URL[] = []
    const { app, sync } = await mount(handler(requests), tmp.path)

    try {
      await sync.session.sync(SESSION)
      const groups = createGroupState()
      const target = (sync.data.message[SESSION] ?? []).find((message) => message.role === "assistant")!
      const group = groupParts({
        sessionID: SESSION,
        messageID: target.id,
        parts: sync.data.part[target.id] ?? [],
        visibility: VISIBLE,
      }).find((item) => item.kind === "group")
      if (group?.kind !== "group") throw new Error("expected a group")
      groups.expand(group.group.id)

      await expect(sync.session.previous(SESSION)).resolves.toBe(true)

      const page = sync.session.history(SESSION) ?? []
      expect(page.some((row) => row.info.id === target.id)).toBe(false)
      // The state is kept by the identity of the group, so the message returns
      // expanded when the window holds it again.
      expect(groups.isExpanded(group.group.id)).toBe(true)

      const pageGroups = page.flatMap((row) =>
        groupParts({
          sessionID: SESSION,
          messageID: row.info.id,
          parts: row.parts,
          visibility: VISIBLE,
        }).flatMap((item) => (item.kind === "group" ? [item.group.id] : [])),
      )
      expect(pageGroups.some((id) => id === group.group.id)).toBe(false)
      expect(new Set(pageGroups).size).toBe(pageGroups.length)
    } finally {
      app.renderer.destroy()
    }
  })

  test("the group keeps the anchor of the reading place when it opens", async () => {
    await using tmp = await tmpdir()
    await Bun.write(`${tmp.path}/kv.json`, "{}")
    const [expanded, setExpanded] = createSignal(false)
    let scroll: ScrollBoxRenderable | undefined
    const group = {
      id: groupID(SESSION, MESSAGE, "prt_a"),
      kind: "tool" as const,
      sessionID: SESSION,
      messageID: MESSAGE,
      firstPartID: "prt_a",
      lastPartID: "prt_c",
      parts: [toolPart("prt_a"), toolPart("prt_b"), toolPart("prt_c")],
    }

    const app = await testRender(
      () => (
        <TestTuiContexts paths={{ state: tmp.path }}>
          <TuiConfigProvider config={createTuiResolvedConfig()}>
            <KVProvider>
              <ThemeProvider mode="dark">
                <scrollbox
                  ref={(value: ScrollBoxRenderable) => (scroll = value)}
                  stickyScroll={true}
                  stickyStart="bottom"
                  height={6}
                  width={60}
                >
                  <For each={Array.from({ length: 10 })}>
                    {(_, index) => (
                      <box height={1}>
                        <text>{`head ${index()}`}</text>
                      </box>
                    )}
                  </For>
                  <Group
                    group={group}
                    expanded={expanded()}
                    onToggle={() => setExpanded((value) => !value)}
                    scroll={() => scroll}
                    render={(part) => (
                      <box height={1}>
                        <text>{`detail ${part.id}`}</text>
                      </box>
                    )}
                  />
                  <For each={Array.from({ length: 10 })}>
                    {(_, index) => (
                      <box height={1} id={`tail-${index()}`}>
                        <text>{`tail ${index()}`}</text>
                      </box>
                    )}
                  </For>
                </scrollbox>
              </ThemeProvider>
            </KVProvider>
          </TuiConfigProvider>
        </TestTuiContexts>
      ),
      { width: 60, height: 6 },
    )

    try {
      await wait(() => scroll !== undefined)
      await app.renderOnce()
      await app.renderOnce()

      const header = scroll!.findDescendantById(groupDOMID(group.id))
      expect(header).toBeDefined()

      // The reader is above the group and above the end of the transcript: the
      // header is out of the viewport and the tail is the content in view.
      scroll!.scrollTo(scroll!.scrollHeight - scroll!.viewport.height - 4)
      await app.renderOnce()
      const tail = scroll!
        .getChildren()
        .find((child) => child.id.startsWith("tail-") && child.y - scroll!.y >= 0)!
      expect(tail).toBeDefined()
      const before = tail.y - scroll!.y

      // The group opens: three rows of detail are added under the header, above
      // the content in view. The anchor keeps the reading place.
      toggleGroup({
        scroll: () => scroll,
        header: () => header,
        onToggle: () => setExpanded((value) => !value),
      })
      await app.renderOnce()
      await app.renderOnce()

      expect(expanded()).toBe(true)
      expect(tail.y - scroll!.y).toBe(before)
    } finally {
      app.renderer.destroy()
    }
  })

  test("clicking the header opens the group", async () => {
    await using tmp = await tmpdir()
    await Bun.write(`${tmp.path}/kv.json`, "{}")
    const [expanded, setExpanded] = createSignal(false)
    let scroll: ScrollBoxRenderable | undefined
    const group = {
      id: groupID(SESSION, MESSAGE, "prt_a"),
      kind: "tool" as const,
      sessionID: SESSION,
      messageID: MESSAGE,
      firstPartID: "prt_a",
      lastPartID: "prt_c",
      parts: [toolPart("prt_a"), toolPart("prt_b"), toolPart("prt_c")],
    }

    const app = await testRender(
      () => (
        <TestTuiContexts paths={{ state: tmp.path }}>
          <TuiConfigProvider config={createTuiResolvedConfig()}>
            <KVProvider>
              <ThemeProvider mode="dark">
                <scrollbox
                  ref={(value: ScrollBoxRenderable) => (scroll = value)}
                  stickyScroll={true}
                  stickyStart="bottom"
                  height={6}
                  width={60}
                >
                  <Group
                    group={group}
                    expanded={expanded()}
                    onToggle={() => setExpanded((value) => !value)}
                    scroll={() => scroll}
                    render={(part) => (
                      <box height={1}>
                        <text>{`detail ${part.id}`}</text>
                      </box>
                    )}
                  />
                </scrollbox>
              </ThemeProvider>
            </KVProvider>
          </TuiConfigProvider>
        </TestTuiContexts>
      ),
      { width: 60, height: 6 },
    )

    try {
      await wait(() => scroll !== undefined)
      await app.renderOnce()
      await app.renderOnce()

      const header = scroll!.findDescendantById(groupDOMID(group.id))
      expect(header).toBeDefined()
      expect(app.captureCharFrame()).toContain("3 tool calls · read")

      const mouse = createMockMouse(app.renderer)
      await mouse.click(header!.screenX, header!.screenY)
      await app.renderOnce()
      await app.renderOnce()

      expect(expanded()).toBe(true)
      expect(app.captureCharFrame()).toContain("detail prt_a")
    } finally {
      app.renderer.destroy()
    }
  })
})

// A legacy session with one assistant message per index, each holding three
// consecutive tools, so the window holds thirty grouped messages.
function handler(requests: URL[]) {
  const messages = Array.from({ length: 60 }, (_, index) => {
    const id = `msg_plan22_${index}`
    const role = index % 2 === 0 ? "user" : "assistant"
    const parts: Record<string, unknown>[] = [
      {
        id: `prt_plan22_${index}_text`,
        sessionID: SESSION,
        messageID: id,
        type: "text",
        text: `text ${index}`,
      },
    ]
    if (role === "assistant") {
      parts.push(
        ...["read", "bash", "grep"].map((tool, position) => ({
          id: `prt_plan22_${index}_tool_${position}`,
          sessionID: SESSION,
          messageID: id,
          type: "tool",
          callID: `call_plan22_${index}_${position}`,
          tool,
          state: {
            status: "completed",
            input: { filePath: `note-${index}-${position}.md` },
            output: `output ${index} ${position}`,
            title: `note-${index}-${position}.md`,
            metadata: {},
            time: { start: FIRST_CREATED + index, end: FIRST_CREATED + index + 1 },
          },
        })),
      )
    }
    return {
      info: {
        id,
        sessionID: SESSION,
        role,
        time: { created: FIRST_CREATED + index },
        agent: "build",
        model: { providerID: "openai", modelID: "fixture-mini" },
        tools: {},
      },
      parts,
    }
  })

  return (url: URL) => {
    if (url.pathname === `/session/${SESSION}`) {
      requests.push(url)
      return json({
        id: SESSION,
        slug: SESSION,
        projectID: "proj_test",
        title: SESSION,
        time: { created: FIRST_CREATED, updated: FIRST_CREATED + 60 },
        version: "1",
        directory: "/tmp/opencode",
      })
    }
    if (url.pathname === `/session/${SESSION}/message`) {
      requests.push(url)
      const before = url.searchParams.get("before")
      if (before === "older") return json(messages.slice(0, 30), { headers: { "x-next-cursor": "oldest" } })
      if (before === "oldest") return json(messages.slice(0, 4))
      return json(messages.slice(30, 60), { headers: { "x-next-cursor": "older" } })
    }
    if (url.pathname === `/api/session/${SESSION}/message`) {
      requests.push(url)
      return json({ data: [], cursor: {} })
    }
    if (url.pathname === `/session/${SESSION}/todo`) return json([])
    if (url.pathname === `/session/${SESSION}/diff`) return json([])
    return undefined
  }
}
