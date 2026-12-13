import { batch } from "solid-js"
import type { Path, Workspace } from "@opencode-ai/sdk/v2"
import { createStore, reconcile } from "solid-js/store"
import { createSimpleContext } from "./helper"
import { useSDK } from "./sdk"

type WorkspaceStatus = "connected" | "connecting" | "disconnected" | "error"

export const { use: useProject, provider: ProjectProvider } = createSimpleContext({
  name: "Project",
  init: () => {
    const sdk = useSDK()

    const defaultPath = {
      home: "",
      state: "",
      config: "",
      worktree: "",
      directory: sdk.directory ?? "",
    } satisfies Path

    const [store, setStore] = createStore({
      project: {
        id: undefined as string | undefined,
        worktree: undefined as string | undefined,
        mainDir: undefined as string | undefined,
      },
      instance: {
        path: defaultPath,
      },
      workspace: {
        current: undefined as string | undefined,
        list: [] as Workspace[],
        status: {} as Record<string, WorkspaceStatus>,
      },
    })

    let workspaceRevision = 0
    function setWorkspace(workspace?: string) {
      if (store.workspace.current === workspace) return
      workspaceRevision++
      setStore("workspace", "current", workspace)
    }

    let syncRevision = 0
    let syncPending: { workspace: string | undefined; task: Promise<void> } | undefined

    async function sync() {
      const workspace = store.workspace.current
      const pending = syncPending
      if (pending && pending.workspace === workspace) return pending.task
      const revision = ++syncRevision
      const task = (async () => {
        const [instancePath, project] = await Promise.all([
          sdk.client.path.get({ workspace }),
          sdk.client.project.current({ workspace }),
        ])
        const directories = project.data?.id
          ? await sdk.client.project.directories({ projectID: project.data.id, workspace })
          : undefined
        if (revision !== syncRevision || workspace !== store.workspace.current) return
        batch(() => {
          setStore("instance", "path", reconcile(instancePath.data || defaultPath))
          setStore("project", "id", project.data?.id)
          setStore("project", "worktree", project.data?.worktree)
          setStore("project", "mainDir", directories?.data?.findLast((item) => item.strategy === undefined)?.directory)
        })
      })().finally(() => {
        if (syncPending?.task === task) syncPending = undefined
      })
      syncPending = { workspace, task }
      return task
    }

    async function syncWorkspace() {
      const listed = await sdk.client.experimental.workspace.list().catch(() => undefined)
      if (!listed?.data) return
      const status = await sdk.client.experimental.workspace.status().catch(() => undefined)
      const next = Object.fromEntries((status?.data ?? []).map((item) => [item.workspaceID, item.status]))

      batch(() => {
        setStore("workspace", "list", reconcile(listed.data))
        setStore("workspace", "status", reconcile(next))
        if (!listed.data.some((item) => item.id === store.workspace.current)) {
          setWorkspace()
        }
      })
    }

    sdk.event.on("event", (event) => {
      if (event.payload.type === "workspace.status") {
        setStore("workspace", "status", event.payload.properties.workspaceID, event.payload.properties.status)
      }
    })

    return {
      data: store,
      project() {
        return store.project.id
      },
      instance: {
        path() {
          return store.instance.path
        },
        directory() {
          return store.instance.path.directory
        },
      },
      workspace: {
        current() {
          return store.workspace.current
        },
        revision: () => workspaceRevision,
        set(next?: string | null) {
          setWorkspace(next ?? undefined)
        },
        list() {
          return store.workspace.list
        },
        get(workspaceID: string) {
          return store.workspace.list.find((item) => item.id === workspaceID)
        },
        status(workspaceID: string) {
          return store.workspace.status[workspaceID]
        },
        statuses() {
          return store.workspace.status
        },
        sync: syncWorkspace,
      },
      sync,
    }
  },
})
