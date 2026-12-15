/** @jsxImportSource @opentui/solid */
/**
 * The confirmation of a request whose execution was canceled. The route answers
 * 404, and the TUI has to reconcile against the authoritative list instead of
 * repeating the reply or keeping the stale prompt.
 */
import { createDefaultOpenTuiKeymap } from "@opentui/keymap/opentui"
import { testRender, useRenderer } from "@opentui/solid"
import { expect, test } from "bun:test"
import { mkdir } from "node:fs/promises"
import path from "node:path"
import { onCleanup, Show } from "solid-js"
import type { PermissionRequest } from "@opencode-ai/sdk/v2"
import { tmpdir } from "../../fixture/fixture"
import { createTuiResolvedConfig } from "../../fixture/tui-runtime"
import { TestTuiContexts } from "../../fixture/tui-environment"
import { createEventSource, createFetch, directory, json } from "../../fixture/tui-sdk"
import { ArgsProvider } from "../../../src/context/args"
import { ExitProvider } from "../../../src/context/exit"
import { KVProvider } from "../../../src/context/kv"
import { LocationProvider } from "../../../src/context/location"
import { PermissionProvider } from "../../../src/context/permission"
import { ProjectProvider } from "../../../src/context/project"
import { SDKProvider } from "../../../src/context/sdk"
import { SyncProvider, useSync } from "../../../src/context/sync"
import { ThemeProvider } from "../../../src/context/theme"
import { TuiConfigProvider } from "../../../src/config"
import { OpencodeKeymapProvider, registerOpencodeKeymap } from "../../../src/keymap"
import { PermissionPrompt } from "../../../src/routes/session/permission"
import { ToastProvider } from "../../../src/ui/toast"

const sessionID = "ses_permission_cancel"

async function wait(fn: () => boolean, timeout = 2000) {
  const start = Date.now()
  while (!fn()) {
    if (Date.now() - start > timeout) throw new Error("timed out waiting for condition")
    await Bun.sleep(10)
  }
}

function v2Permission(id: string) {
  return {
    id,
    sessionID,
    action: "external_directory",
    resources: ["/outside/project/runbook.py"],
    save: [],
    metadata: {},
    source: { type: "tool" as const, messageID: "msg_assistant", callID: "call_read" },
  }
}

async function mountPrompt(input: { root: string; pending: () => unknown[] }) {
  const state = path.join(input.root, "state")
  await mkdir(state, { recursive: true })
  await Bun.write(path.join(state, "kv.json"), "{}")

  const replies: string[] = []
  let reads = 0
  const calls = createFetch((url) => {
    if (url.pathname === `/api/session/${sessionID}/permission`) {
      // The authoritative list is only read after the confirmation found the
      // request gone.
      if (replies.length === 0) return json({ data: [] })
      reads += 1
      return json({ data: input.pending() })
    }
    if (/^\/api\/session\/[^/]+\/permission\/[^/]+\/reply$/.test(url.pathname)) {
      replies.push(url.pathname)
      return json({ _tag: "PermissionNotFoundError", message: "Permission request not found" }, { status: 404 })
    }
    return undefined
  })
  const events = createEventSource()
  let sync!: ReturnType<typeof useSync>

  function Harness() {
    const renderer = useRenderer()
    const keymap = createDefaultOpenTuiKeymap(renderer)
    const config = createTuiResolvedConfig()
    const off = registerOpencodeKeymap(keymap, renderer, config)
    onCleanup(off)

    return (
      <TestTuiContexts directory={input.root} paths={{ home: input.root, state, worktree: input.root }}>
        <OpencodeKeymapProvider keymap={keymap}>
          <TuiConfigProvider config={config}>
            <ArgsProvider>
              <KVProvider>
                <ToastProvider>
                  <SDKProvider url="http://test" directory={directory} fetch={calls.fetch} events={events.source}>
                    <PermissionProvider>
                      <ProjectProvider>
                        <ExitProvider exit={() => {}}>
                          <SyncProvider>
                            <ThemeProvider mode="dark">
                              <LocationProvider>
                                <SessionPermission />
                              </LocationProvider>
                            </ThemeProvider>
                          </SyncProvider>
                        </ExitProvider>
                      </ProjectProvider>
                    </PermissionProvider>
                  </SDKProvider>
                </ToastProvider>
              </KVProvider>
            </ArgsProvider>
          </TuiConfigProvider>
        </OpencodeKeymapProvider>
      </TestTuiContexts>
    )
  }

  // The session route mounts the first pending request and unmounts it when the
  // store no longer holds it.
  function SessionPermission() {
    const ctx = useSync()
    sync = ctx
    const request = () => ctx.data.permission[sessionID]?.[0]
    return (
      <Show when={request() && JSON.stringify([request()!.sessionID, request()!.id])} keyed>
        {(_key) => (
          <PermissionPrompt
            request={request() as PermissionRequest}
            directory={directory}
            workspace={ctx.permission.scope(request() as PermissionRequest)?.workspace}
          />
        )}
      </Show>
    )
  }

  const app = await testRender(() => <Harness />, { kittyKeyboard: true })
  await wait(() => sync?.status === "complete")
  return { app, emit: events.emit, sync, replies, reads: () => reads }
}

test("a confirmation that finds the request gone reconciles and closes the prompt", async () => {
  await using tmp = await tmpdir()
  const prompt = await mountPrompt({ root: tmp.path, pending: () => [] })
  try {
    prompt.emit({
      directory,
      project: "proj_test",
      payload: { id: "evt_asked", type: "permission.v2.asked", properties: v2Permission("per_gone") },
    })
    await wait(() => (prompt.sync.data.permission[sessionID]?.length ?? 0) === 1)

    prompt.app.mockInput.pressEnter()

    await wait(() => (prompt.sync.data.permission[sessionID]?.length ?? 0) === 0)
    expect(prompt.replies).toEqual([`/api/session/${sessionID}/permission/per_gone/reply`])
    expect(prompt.reads()).toBe(1)
  } finally {
    prompt.app.renderer.destroy()
  }
})

test("a reconciled confirmation keeps another pending request available", async () => {
  await using tmp = await tmpdir()
  const prompt = await mountPrompt({ root: tmp.path, pending: () => [v2Permission("per_kept")] })
  try {
    prompt.emit({
      directory,
      project: "proj_test",
      payload: { id: "evt_asked_gone", type: "permission.v2.asked", properties: v2Permission("per_gone") },
    })
    prompt.emit({
      directory,
      project: "proj_test",
      payload: { id: "evt_asked_kept", type: "permission.v2.asked", properties: v2Permission("per_kept") },
    })
    await wait(() => (prompt.sync.data.permission[sessionID]?.length ?? 0) === 2)

    prompt.app.mockInput.pressEnter()

    await wait(() => prompt.sync.data.permission[sessionID]?.map((request) => request.id).join(",") === "per_kept")
    expect(prompt.replies).toEqual([`/api/session/${sessionID}/permission/per_gone/reply`])
  } finally {
    prompt.app.renderer.destroy()
  }
})
