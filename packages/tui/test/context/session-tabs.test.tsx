import { expect, test } from "bun:test"
import { testRender } from "@opentui/solid"
import { onMount } from "solid-js"
import {
  SESSION_TAB_LIMIT,
  SessionTabsProvider,
  nextSessionTab,
  removeSessionTab,
  touchSessionTab,
  useSessionTabs,
} from "../../src/context/session-tabs"
import { ArgsProvider } from "../../src/context/args"
import { ExitProvider } from "../../src/context/exit"
import { KVProvider } from "../../src/context/kv"
import { PermissionProvider } from "../../src/context/permission"
import { ProjectProvider } from "../../src/context/project"
import { PromptDraftProvider, usePromptDraft } from "../../src/prompt/draft"
import { RouteProvider, useRoute } from "../../src/context/route"
import { SDKProvider } from "../../src/context/sdk"
import { SyncProvider } from "../../src/context/sync"
import { createEventSource, createFetch, directory, wait } from "../cli/cmd/tui/sync-fixture"
import { tmpdir } from "../fixture/fixture"
import { loadOpenSession } from "../../src/util/session-reference"
import { TestTuiContexts } from "../fixture/tui-environment"

async function mountTabs(state: string, intercept?: (url: URL) => Response | Promise<Response> | undefined) {
  const calls: URL[] = []
  const events = createEventSource()
  const fetch = createFetch((url) => {
    if (!url.pathname.startsWith("/session/ses_")) return
    const sessionID = url.pathname.split("/")[2]
    if (url.pathname === `/session/${sessionID}`) {
      calls.push(url)
      return intercept?.(url) ?? Response.json({
        id: sessionID,
        slug: sessionID,
        projectID: "proj_test",
        title: sessionID,
        time: { created: 1, updated: 1 },
        version: "1",
        directory,
      })
    }
  })
  let route!: ReturnType<typeof useRoute>
  let tabs!: ReturnType<typeof useSessionTabs>
  let drafts!: ReturnType<typeof usePromptDraft>
  let ready!: () => void
  const mounted = new Promise<void>((resolve) => {
    ready = resolve
  })
  const app = await testRender(() => (
    <TestTuiContexts paths={{ state }}>
      <ArgsProvider>
        <KVProvider>
          <SDKProvider url="http://test" directory={directory} fetch={fetch.fetch} events={events.source}>
            <PermissionProvider>
              <ProjectProvider>
                <ExitProvider exit={() => {}}>
                  <SyncProvider>
                    <RouteProvider>
                      <PromptDraftProvider>
                        <SessionTabsProvider>
                          {(() => {
                            route = useRoute()
                            tabs = useSessionTabs()
                            drafts = usePromptDraft()
                            onMount(ready)
                            return <box />
                          })()}
                        </SessionTabsProvider>
                      </PromptDraftProvider>
                    </RouteProvider>
                  </SyncProvider>
                </ExitProvider>
              </ProjectProvider>
            </PermissionProvider>
          </SDKProvider>
        </KVProvider>
      </ArgsProvider>
    </TestTuiContexts>
  ))
  await mounted
  return { app, calls, emit: events.emit, route, tabs, drafts }
}

test("selects the following tab when the active tab closes", () => {
  expect(nextSessionTab(["ses_a", "ses_b", "ses_c"], "ses_b")).toBe("ses_c")
})

test("selects the previous tab when the active tab is last", () => {
  expect(nextSessionTab(["ses_a", "ses_b"], "ses_b")).toBe("ses_a")
  expect(nextSessionTab(["ses_a"], "ses_a")).toBeUndefined()
})

test("keeps five most recently focused tab references", () => {
  const opened = ["ses_a", "ses_b", "ses_c", "ses_d", "ses_e", "ses_f"].reduce(
    (tabs, sessionID) => touchSessionTab(tabs, sessionID),
    [] as string[],
  )
  expect(SESSION_TAB_LIMIT).toBe(5)
  expect(opened).toEqual(["ses_b", "ses_c", "ses_d", "ses_e", "ses_f"])
  expect(touchSessionTab(opened, "ses_c")).toEqual(["ses_b", "ses_d", "ses_e", "ses_f", "ses_c"])
})

test("removes a reference when the server says its session is unavailable", async () => {
  expect(removeSessionTab(["ses_a", "ses_b"], "ses_a")).toEqual(["ses_b"])
  expect(
    await loadOpenSession({
      sessionID: "ses_archived",
      get: async () => ({ data: { id: "ses_archived", time: { archived: 1 } } }),
    }),
  ).toBeUndefined()
  expect(
    await loadOpenSession({
      sessionID: "ses_removed",
      get: () => Promise.reject(new Error("not found")),
    }),
  ).toBeUndefined()
})

test("keeps each non-empty composer capture by session", async () => {
  let drafts!: ReturnType<typeof usePromptDraft>
  let ready!: () => void
  const mounted = new Promise<void>((resolve) => {
    ready = resolve
  })
  const app = await testRender(() => (
    <PromptDraftProvider>
      {(() => {
        drafts = usePromptDraft()
        onMount(ready)
        return <box />
      })()}
    </PromptDraftProvider>
  ))
  try {
    await mounted
    drafts.save("ses_a", { prompt: { input: "draft A", parts: [] }, mode: "normal", cursor: 3 })
    drafts.save("ses_b", { prompt: { input: "draft B", parts: [] }, mode: "shell", cursor: 4 })
    expect(drafts.get("ses_a")).toMatchObject({ prompt: { input: "draft A" }, mode: "normal", cursor: 3 })
    expect(drafts.get("ses_b")).toMatchObject({ prompt: { input: "draft B" }, mode: "shell", cursor: 4 })
    drafts.clear("ses_a")
    expect(drafts.get("ses_a")).toBeUndefined()
  } finally {
    app.renderer.destroy()
  }
})

test("keeps the current route when a navigation guard rejects a tab destination", async () => {
  let route!: ReturnType<typeof useRoute>
  let ready!: () => void
  const mounted = new Promise<void>((resolve) => {
    ready = resolve
  })
  const app = await testRender(() => (
    <TestTuiContexts>
      <RouteProvider initialRoute={{ type: "session", sessionID: "ses_a" }}>
        {(() => {
          route = useRoute()
          onMount(ready)
          return <box />
        })()}
      </RouteProvider>
    </TestTuiContexts>
  ))
  try {
    await mounted
    const remove = route.guard(() => false)
    expect(route.navigate({ type: "session", sessionID: "ses_b" })).toBe(false)
    expect(route.data).toEqual({ type: "session", sessionID: "ses_a" })
    remove()
  } finally {
    app.renderer.destroy()
  }
})

test("recovers independently from moved, deleted, archived, and disabled tabs", async () => {
  await using firstState = await tmpdir()
  await using secondState = await tmpdir()
  await Bun.write(`${firstState.path}/kv.json`, "{}")
  await Bun.write(`${secondState.path}/kv.json`, "{}")
  const first = await mountTabs(firstState.path)
  const second = await mountTabs(secondState.path)
  try {
    first.tabs.setEnabled((value) => !value)
    second.tabs.setEnabled((value) => !value)
    expect(await first.tabs.open("ses_first")).toBe(true)
    expect(await second.tabs.open("ses_second")).toBe(true)
    expect(first.calls).toHaveLength(1)
    expect(first.tabs.tabs().map((tab) => tab.id)).toEqual(["ses_first"])
    expect(second.tabs.tabs().map((tab) => tab.id)).toEqual(["ses_second"])
    const draft = { prompt: { input: "draft before placement changes", parts: [] }, mode: "shell" as const, cursor: 5 }
    first.drafts.save("ses_first", draft)
    second.drafts.save("ses_second", draft)

    first.emit({
      directory,
      project: "proj_test",
      payload: {
        id: "evt_moved",
        type: "session.next.moved",
        properties: { timestamp: 2, sessionID: "ses_first", location: { directory: "/projects/moved" } },
      },
    })
    await wait(() => first.tabs.tabs().length === 1)
    expect(first.tabs.tabs().map((tab) => tab.id)).toEqual(["ses_first"])
    expect(first.drafts.get("ses_first")).toEqual(draft)

    first.emit({
      directory,
      project: "proj_test",
      payload: {
        id: "evt_deleted",
        type: "session.deleted",
        properties: {
          sessionID: "ses_first",
          info: {
            id: "ses_first",
            slug: "ses_first",
            projectID: "proj_test",
            directory,
            title: "ses_first",
            time: { created: 1, updated: 1 },
            version: "1",
          },
        },
      },
    })
    await wait(() => first.tabs.tabs().length === 0)
    expect(first.drafts.get("ses_first")).toBeUndefined()
    expect(second.tabs.tabs().map((tab) => tab.id)).toEqual(["ses_second"])

    second.emit({
      directory,
      project: "proj_test",
      payload: {
        id: "evt_archived",
        type: "session.updated",
        properties: {
          sessionID: "ses_second",
          info: {
            id: "ses_second",
            slug: "ses_second",
            projectID: "proj_test",
            directory,
            title: "ses_second",
            time: { created: 1, updated: 1, archived: 3 },
            version: "1",
          },
        },
      },
    })
    await wait(() => second.tabs.tabs().length === 0)
    expect(second.drafts.get("ses_second")).toBeUndefined()
    expect(second.route.data.type).toBe("session")

    second.tabs.setEnabled((value) => !value)
    expect(second.tabs.tabs()).toEqual([])
  } finally {
    first.app.renderer.destroy()
    second.app.renderer.destroy()
  }
})

test("does not restore an invalid active tab when another session is invalidated", async () => {
  await using state = await tmpdir()
  await Bun.write(`${state.path}/kv.json`, "{}")
  const mounted = await mountTabs(state.path)
  try {
    mounted.tabs.setEnabled(() => true)
    expect(await mounted.tabs.open("ses_a")).toBe(true)
    expect(await mounted.tabs.open("ses_b")).toBe(true)
    expect(mounted.tabs.tabs().map((tab) => tab.id)).toEqual(["ses_a", "ses_b"])

    for (const sessionID of ["ses_b", "ses_a"]) {
      mounted.emit({
        directory,
        project: "proj_test",
        payload: {
          id: `evt_deleted_${sessionID}`,
          type: "session.deleted",
          properties: {
            sessionID,
            info: {
              id: sessionID,
              slug: sessionID,
              projectID: "proj_test",
              directory,
              title: sessionID,
              time: { created: 1, updated: 1 },
              version: "1",
            },
          },
        },
      })
      await wait(() => !mounted.tabs.tabs().some((tab) => tab.id === sessionID))
    }

    expect(mounted.route.data).toEqual({ type: "session", sessionID: "ses_b" })
    expect(mounted.tabs.tabs()).toEqual([])
  } finally {
    mounted.app.renderer.destroy()
  }
})

test("keeps drafts through tab eviction, close, preference changes, and transient reads", async () => {
  await using state = await tmpdir()
  await Bun.write(`${state.path}/kv.json`, "{}")
  let failed = false
  const app = await mountTabs(state.path, () => failed ? new Response(null, { status: 503 }) : undefined)
  const draft = {
    prompt: { input: "echo whole line", parts: [{ type: "text" as const, text: "inline", synthetic: true }] },
    mode: "shell" as const,
    cursor: 4,
  }
  try {
    app.tabs.setEnabled(() => true)
    for (let index = 0; index < 6; index++) {
      const id = `ses_draft_${index}`
      expect(await app.tabs.open(id)).toBe(true)
      app.drafts.save(id, draft)
    }
    expect(app.tabs.tabs().map((tab) => tab.id)).not.toContain("ses_draft_0")
    expect(app.drafts.get("ses_draft_0")).toEqual(draft)
    app.tabs.close("ses_draft_5")
    expect(app.drafts.get("ses_draft_5")).toEqual(draft)
    app.tabs.setEnabled(() => false)
    expect(app.tabs.tabs()).toEqual([])
    failed = true
    expect(await app.tabs.open("ses_draft_0")).toBe(false)
    expect(app.drafts.get("ses_draft_0")).toEqual(draft)
    failed = false
    expect(await app.tabs.open("ses_draft_0")).toBe(true)
    expect(app.drafts.get("ses_draft_0")).toEqual(draft)
    app.drafts.clear("ses_draft_0")
    expect(app.drafts.get("ses_draft_0")).toBeUndefined()
  } finally {
    app.app.renderer.destroy()
  }
})

test("does not reopen a deleted tab or resave its draft after a delayed response", async () => {
  await using state = await tmpdir()
  await Bun.write(`${state.path}/kv.json`, "{}")
  let release: ((response: Response) => void) | undefined
  const sessionID = "ses_delayed_tab"
  const info = { id: sessionID, slug: sessionID, title: sessionID, directory, projectID: "proj_test",
    time: { created: 1, updated: 1 }, version: "1" }
  const app = await mountTabs(state.path, () => new Promise<Response>((resolve) => { release = resolve }))
  const draft = { prompt: { input: "removed", parts: [] }, mode: "normal" as const, cursor: 1 }
  try {
    app.drafts.save(sessionID, draft)
    const attempt = app.tabs.open(sessionID)
    await wait(() => !!release)
    app.emit({ directory, payload: {
      id: "evt_deleted_during_tab_open",
      type: "session.deleted",
      properties: { sessionID, info },
    } })
    await wait(() => app.drafts.get(sessionID) === undefined)
    app.drafts.save(sessionID, draft)
    expect(app.drafts.get(sessionID)).toBeUndefined()
    release!(Response.json(info))
    expect(await attempt).toBe(false)
    expect(app.route.data.type).toBe("home")
  } finally {
    app.app.renderer.destroy()
  }
})
