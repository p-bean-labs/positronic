import { createStore } from "solid-js/store"
import { createSimpleContext } from "./helper"
import { batch, createEffect, createMemo, on } from "solid-js"
import { useSync } from "./sync"
import { useEvent } from "./event"
import path from "path"
import { useTuiPaths } from "./runtime"
import { useArgs } from "./args"
import { useSDK } from "./sdk"
import { RGBA } from "@opentui/core"
import { readJson, writeJsonAtomic } from "../util/persistence"
import { useTheme } from "./theme"
import { useToast } from "../ui/toast"
import { useRoute } from "./route"
import { usePermission } from "./permission"
import { useData } from "./data"
import { ModelV2 } from "@opencode-ai/core/model"
import type { LocationRef } from "@opencode-ai/sdk/v2"
import { useHomeSessionDestination } from "../routes/home/session-destination"

export function eligibleLocationModels<T extends { api: { type: string; package?: string; url?: string }; enabled: boolean; status: string }>(items: T[]) {
  return items.filter((item) => item.enabled && item.status !== "deprecated" && ModelV2.supportedChatApi(item.api))
}

export type DestinationAvailability =
  | { status: "loading" }
  | { status: "failed" }
  | { status: "eligible" }
  | { status: "connected" }
  | { status: "unconnected" }

export function destinationAvailabilityMessage(availability: DestinationAvailability) {
  switch (availability.status) {
    case "loading":
      return "Loading models for this location"
    case "failed":
      return "Unable to load models for this location"
    case "connected":
      return "No eligible model is available for the connected provider"
    case "unconnected":
      return "Connect a provider to send prompts"
    case "eligible":
      return
  }
}

export type LocalTheme = {
  secondary: RGBA
  accent: RGBA
  success: RGBA
  warning: RGBA
  primary: RGBA
  error: RGBA
  info: RGBA
}

export function parseModel(model: string) {
  const [providerID, ...rest] = model.split("/")
  return {
    providerID: providerID,
    modelID: rest.join("/"),
  }
}

export function recentModels(
  model: { providerID: string; modelID: string },
  recent: { providerID: string; modelID: string }[],
) {
  const seen = new Set<string>()
  return [model, ...recent]
    .filter((item) => {
      const key = `${item.providerID}/${item.modelID}`
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
    .slice(0, 10)
    .map((item) => ({ providerID: item.providerID, modelID: item.modelID }))
}

export const { use: useLocal, provider: LocalProvider } = createSimpleContext({
  name: "Local",
  init: () => {
    const sync = useSync()
    const sdk = useSDK()
    const toast = useToast()
    const theme = useTheme().theme
    const route = useRoute()
    const paths = useTuiPaths()
    const args = useArgs()
    const event = useEvent()
    const permission = usePermission()
    const data = useData()
    const destination = useHomeSessionDestination()

    const sessionID = () => route.data.type === "session" ? route.data.sessionID : undefined
    const projectedSession = () => {
      const id = sessionID()
      return id ? data.session.get(id) : undefined
    }
    const lastUser = () => {
      const id = sessionID()
      return id ? sync.data.message[id]?.findLast((item) => item.role === "user") : undefined
    }

    createEffect(on([sessionID, sdk.connection], ([id, connection], previous) => {
      if (!id || connection === "reconnecting") return
      void data.session.refresh(id, previous?.[1] === "reconnecting").catch(() => undefined)
    }))

    const location = createMemo(() => {
      if (route.data.type !== "session") {
        const target = destination?.destination()
        const directory = target?.type === "directory" ? target.directory : data.location.default().directory
        return { directory, workspaceID: destination?.workspaceID() }
      }
      const projected = data.session.get(route.data.sessionID)
      if (projected) return projected.location
      const session = sync.session.get(route.data.sessionID)
      return session ? { directory: session.directory, workspaceID: session.workspaceID } : undefined
    })
    createEffect(on(
      [() => location()?.directory, () => location()?.workspaceID, sdk.connection],
      ([directory, workspaceID, connection], previous) => {
        if (!directory || connection === "reconnecting") return
        const scope = { directory, workspaceID }
        const force = previous?.[2] === "reconnecting"
        void Promise.allSettled([
          data.location.agent.refresh(scope, force),
          data.location.model.refresh(scope, force),
          data.location.provider.refresh(scope, force),
        ])
      },
    ))

    function sameLocation(a?: LocationRef, b?: LocationRef) {
      return a?.directory === b?.directory && a?.workspaceID === b?.workspaceID
    }

    async function changeSessionSelection(kind: "agent" | "model", payload: object) {
      const id = sessionID()
      const scope = location()
      if (!id || !scope) return false
      const query = new URLSearchParams({ directory: scope.directory })
      if (scope.workspaceID) query.set("workspace", scope.workspaceID)
      try {
        const response = await sdk.request(`/api/session/${encodeURIComponent(id)}/${kind}?${query}`, {
          method: "POST",
          signal: AbortSignal.any([sdk.signal, AbortSignal.timeout(15_000)]),
          headers: { "content-type": "application/json" },
          body: JSON.stringify(payload),
        })
        if (!response.ok) throw new Error(`HTTP ${response.status}`)
        await data.session.refresh(id, true)
        return sessionID() === id && sameLocation(scope, location())
      } catch (error) {
        toast.show({
          title: `Unable to confirm session ${kind}`,
          message: error instanceof Error ? error.message : String(error),
          variant: "error",
        })
        return false
      }
    }
    const models = createMemo(() => {
      const current = location()
      return current ? eligibleLocationModels(data.location.model.list(current) ?? []) : []
    })

    function isModelValid(model: { providerID: string; modelID: string }) {
      return models().some((item) => item.providerID === model.providerID && item.id === model.modelID)
    }

    function getFirstValidModel(...modelFns: (() => { providerID: string; modelID: string } | undefined)[]) {
      for (const modelFn of modelFns) {
        const model = modelFn()
        if (!model) continue
        if (isModelValid(model)) return model
      }
    }

    function createAgent() {
      const visibleAgents = createMemo(() => {
        const scope = location()
        const catalog = scope && data.location.agent.list(scope)
        if (!catalog?.length) return sync.data.agent.filter((agent) => !agent.hidden)
        return catalog.filter((agent) => !agent.hidden).map((agent) => ({
          ...agent,
          name: agent.id,
          native: sync.data.agent.find((item) => item.name === agent.id)?.native,
          model: agent.model && { providerID: agent.model.providerID, modelID: agent.model.id },
        }))
      })
      const agents = createMemo(() => visibleAgents().filter((agent) => agent.mode !== "subagent"))
      const [agentStore, setAgentStore] = createStore({ current: args.agent })
      const colors = createMemo(() => [
        theme.secondary,
        theme.accent,
        theme.success,
        theme.warning,
        theme.primary,
        theme.error,
        theme.info,
      ])
      return {
        list() {
          return agents()
        },
        current() {
          const selected = projectedSession()?.agent ?? (sessionID() && !args.agent ? lastUser()?.agent : undefined)
          return agents().find((item) => item.name === (selected ?? agentStore.current)) ?? agents().at(0)
        },
        async set(name: string) {
          if (!agents().some((item) => item.name === name)) {
            toast.show({ variant: "warning", message: `Agent not found: ${name}`, duration: 3000 })
            return false
          }
          if (sessionID()) return changeSessionSelection("agent", { agent: name })
          setAgentStore("current", name)
          return true
        },
        move(direction: 1 | -1) {
          const current = this.current()
          if (!current) return
          const index = agents().findIndex((item) => item.name === current.name)
          const next = agents()[(index + direction + agents().length) % agents().length]
          if (next) void this.set(next.name)
        },
        color(name: string) {
          const index = visibleAgents().findIndex((x) => x.name === name)
          if (index === -1) return colors()[0]
          const agent = visibleAgents()[index]

          if (agent?.color) {
            const color = agent.color
            if (color.startsWith("#")) return RGBA.fromHex(color)
            // already validated by config, just satisfying TS here
            return theme[color as keyof typeof theme] as RGBA
          }
          return colors()[index % colors().length]
        },
      }
    }

    const agent = createAgent()

    function createModel() {
      const [modelStore, setModelStore] = createStore<{
        ready: boolean
        model: Record<
          string,
          {
            providerID: string
            modelID: string
          }
        >
        recent: {
          providerID: string
          modelID: string
        }[]
        favorite: {
          providerID: string
          modelID: string
        }[]
        variant: Record<string, string | undefined>
      }>({
        ready: false,
        model: {},
        recent: [],
        favorite: [],
        variant: {},
      })

      const filePath = path.join(paths.state, "model.json")
      const state = {
        pending: false,
      }

      function save() {
        if (!modelStore.ready) {
          state.pending = true
          return
        }
        state.pending = false
        void writeJsonAtomic(filePath, {
          recent: modelStore.recent,
          favorite: modelStore.favorite,
          variant: modelStore.variant,
        })
      }

      readJson<unknown>(filePath)
        .then((x) => {
          if (!x || typeof x !== "object") return
          const value = x as Record<string, unknown>
          if (Array.isArray(value.recent)) setModelStore("recent", value.recent)
          if (Array.isArray(value.favorite)) setModelStore("favorite", value.favorite)
          if (typeof value.variant === "object" && value.variant !== null)
            setModelStore("variant", value.variant as Record<string, string | undefined>)
        })
        .catch(() => {})
        .finally(() => {
          setModelStore("ready", true)
          if (state.pending) save()
        })

      const fallbackModel = createMemo(() => {
        if (args.model) {
          const { providerID, modelID } = parseModel(args.model)
          if (isModelValid({ providerID, modelID })) {
            return {
              providerID,
              modelID,
            }
          }
        }

        if (sync.data.config.model) {
          const { providerID, modelID } = parseModel(sync.data.config.model)
          if (isModelValid({ providerID, modelID })) {
            return {
              providerID,
              modelID,
            }
          }
        }

        for (const item of modelStore.recent) {
          if (isModelValid(item)) {
            return item
          }
        }

        for (const provider of sync.data.provider) {
          const modelID = sync.data.provider_default[provider.id]
          if (modelID && isModelValid({ providerID: provider.id, modelID })) return { providerID: provider.id, modelID }
        }
        const first = models()[0]
        return first ? { providerID: first.providerID, modelID: first.id } : undefined
      })

      const preferredModel = () => {
        const a = agent.current()
        return (
          getFirstValidModel(
            () => a && modelStore.model[a.name],
            () => a && a.model,
            fallbackModel,
          ) ?? undefined
        )
      }

      const currentModel = createMemo(() => {
        if (route.data.type === "session") {
          const session = data.session.get(route.data.sessionID)
          if (session?.model) return { providerID: session.model.providerID, modelID: session.model.id }
          const messages = sync.data.message[route.data.sessionID]
          const previous = messages?.findLast((item) => item.role === "user")?.model
          if (previous) return { providerID: previous.providerID, modelID: previous.modelID }
          // Wait until the transcript is loaded. An empty session has no
          // authority yet, so the prompt uses the same preference as Home.
          if (session && messages) return preferredModel()
          return
        }
        return preferredModel()
      })

      const availability = createMemo((): DestinationAvailability => {
        const scope = location()
        if (!scope) return { status: "loading" }
        const catalog = data.location.model.list(scope)
        const catalogState = data.location.model.state(scope)
        if (catalog === undefined) {
          return { status: catalogState.phase === "failed" && !catalogState.refreshing ? "failed" : "loading" }
        }
        if (eligibleLocationModels(catalog).length > 0) return { status: "eligible" }
        const providers = data.location.provider.list(scope)
        const providerState = data.location.provider.state(scope)
        if (providers === undefined) {
          return { status: providerState.phase === "failed" && !providerState.refreshing ? "failed" : "loading" }
        }
        const connected = providers.some((provider) => provider.disabled !== true)
        return { status: connected ? "connected" : "unconnected" }
      })

      return {
        current: currentModel,
        fallback: fallbackModel,
        async refreshSession() {
          const id = sessionID()
          if (id) await data.session.refresh(id, true)
          return currentModel()
        },
        list: models,
        catalogReady: () => {
          const scope = location()
          return scope !== undefined && data.location.model.list(scope) !== undefined
        },
        availability,
        isValid: isModelValid,
        location,
        get ready() {
          return modelStore.ready
        },
        recent() {
          return modelStore.recent
        },
        favorite() {
          return modelStore.favorite
        },
        parsed: createMemo(() => {
          const value = currentModel()
          if (!value) {
            const label = {
              loading: { provider: "Loading models", model: "Waiting for the catalog" },
              failed: { provider: "Models unavailable", model: "Catalog request failed" },
              connected: { provider: "No eligible model", model: "Provider connected" },
              unconnected: { provider: "Connect a provider", model: "No provider selected" },
              eligible: { provider: "Select a model", model: "No model selected" },
            }[availability().status]
            return {
              provider: label.provider,
              model: label.model,
              reasoning: false,
            }
          }
          const provider = data.location.provider.list(location())?.find((item) => item.id === value.providerID)
          const info = models().find((item) => item.providerID === value.providerID && item.id === value.modelID)
          return {
            provider: provider?.name ?? value.providerID,
            model: info?.name ?? value.modelID,
            reasoning: sync.data.provider.find((item) => item.id === value.providerID)?.models[value.modelID]?.capabilities?.reasoning ?? false,
          }
        }),
        async cycle(direction: 1 | -1) {
          const current = currentModel()
          if (!current) return
          const recent = modelStore.recent.filter(isModelValid)
          const index = recent.findIndex((x) => x.providerID === current.providerID && x.modelID === current.modelID)
          if (index === -1) return
          let next = index + direction
          if (next < 0) next = recent.length - 1
          if (next >= recent.length) next = 0
          const val = recent[next]
          if (!val) return
          await this.select(val)
        },
        async cycleFavorite(direction: 1 | -1) {
          const favorites = modelStore.favorite.filter((item) => isModelValid(item))
          if (!favorites.length) {
            toast.show({
              variant: "info",
              message: "Add a favorite model to use this shortcut",
              duration: 3000,
            })
            return
          }
          const current = currentModel()
          let index = -1
          if (current) {
            index = favorites.findIndex((x) => x.providerID === current.providerID && x.modelID === current.modelID)
          }
          if (index === -1) {
            index = direction === 1 ? 0 : favorites.length - 1
          } else {
            index += direction
            if (index < 0) index = favorites.length - 1
            if (index >= favorites.length) index = 0
          }
          const next = favorites[index]
          if (!next) return
          await this.select(next, { recent: true })
        },
        async select(model: { providerID: string; modelID: string }, options?: { recent?: boolean; variant?: string }) {
          const info = models().find((item) => item.providerID === model.providerID && item.id === model.modelID)
          if (!info || (options?.variant && !info.variants.some((variant) => variant.id === options.variant))) return false
          if (sessionID()) {
            if (!await changeSessionSelection("model", {
              model: { providerID: model.providerID, id: model.modelID, variant: options?.variant },
            })) return false
            if (options?.recent) {
              setModelStore("recent", recentModels(model, modelStore.recent))
              save()
            }
            return true
          }
          this.set(model, options)
          return true
        },
        set(model: { providerID: string; modelID: string }, options?: { recent?: boolean }) {
          batch(() => {
            if (!isModelValid(model)) {
              toast.show({
                message: `Model ${model.providerID}/${model.modelID} is not valid`,
                variant: "warning",
                duration: 3000,
              })
              return
            }
            const a = agent.current()
            if (!a) return
            setModelStore("model", a.name, model)
            if (options?.recent) {
              setModelStore("recent", recentModels(model, modelStore.recent))
              save()
            }
          })
        },
        toggleFavorite(model: { providerID: string; modelID: string }) {
          batch(() => {
            if (!isModelValid(model)) {
              toast.show({
                message: `Model ${model.providerID}/${model.modelID} is not valid`,
                variant: "warning",
                duration: 3000,
              })
              return
            }
            const exists = modelStore.favorite.some(
              (x) => x.providerID === model.providerID && x.modelID === model.modelID,
            )
            const next = exists
              ? modelStore.favorite.filter((x) => x.providerID !== model.providerID || x.modelID !== model.modelID)
              : [model, ...modelStore.favorite]
            setModelStore(
              "favorite",
              next.map((x) => ({ providerID: x.providerID, modelID: x.modelID })),
            )
            save()
          })
        },
        variant: {
          selected() {
            if (sessionID()) {
              const model = projectedSession()?.model
              return model ? model.variant : lastUser()?.model?.variant
            }
            const m = currentModel()
            if (!m) return undefined
            const key = `${m.providerID}/${m.modelID}`
            return modelStore.variant[key]
          },
          current() {
            const v = this.selected()
            if (!v) return undefined
            if (!this.list().includes(v)) return undefined
            return v
          },
          list() {
            const m = currentModel()
            if (!m) return []
            const info = models().find((item) => item.providerID === m.providerID && item.id === m.modelID)
            return info?.variants.map((variant) => variant.id) ?? []
          },
          async set(value: string | undefined) {
            const m = currentModel()
            if (!m || (value && !this.list().includes(value))) return false
            if (sessionID()) return model.select(m, { variant: value })
            setModelStore("variant", `${m.providerID}/${m.modelID}`, value ?? "default")
            save()
            return true
          },
          async cycle() {
            const variants = this.list()
            if (!variants.length) return
            const current = this.current()
            await this.set(variants[current ? variants.indexOf(current) + 1 : 0])
          },
        },
      }
    }

    const model = createModel()

    function createSession() {
      const [sessionStore, setSessionStore] = createStore<{
        ready: boolean
        pinned: string[]
      }>({
        ready: false,
        pinned: [],
      })

      const filePath = path.join(paths.state, "session.json")
      const state = {
        pending: false,
      }

      function save() {
        if (!sessionStore.ready) {
          state.pending = true
          return
        }
        state.pending = false
        void writeJsonAtomic(filePath, {
          pinned: sessionStore.pinned,
        })
      }

      readJson<unknown>(filePath)
        .then((x) => {
          if (!x || typeof x !== "object") return
          const pinned = (x as Record<string, unknown>).pinned
          if (Array.isArray(pinned))
            setSessionStore(
              "pinned",
              pinned.filter((item): item is string => typeof item === "string"),
            )
        })
        .catch(() => {})
        .finally(() => {
          setSessionStore("ready", true)
          if (state.pending) save()
        })

      const slots = createMemo(() => {
        const existing = new Set(sync.data.session.filter((x) => x.parentID === undefined).map((x) => x.id))
        return sessionStore.pinned.filter((id) => existing.has(id)).slice(0, 9)
      })

      function prune(sessionID: string) {
        batch(() => {
          if (sessionStore.pinned.includes(sessionID)) {
            setSessionStore(
              "pinned",
              sessionStore.pinned.filter((x) => x !== sessionID),
            )
          }
          save()
        })
      }

      event.on("session.deleted", (evt) => {
        prune(evt.properties.info.id)
      })

      return {
        get ready() {
          return sessionStore.ready
        },
        pinned() {
          return sessionStore.pinned
        },
        slots,
        isPinned(sessionID: string) {
          return sessionStore.pinned.includes(sessionID)
        },
        togglePin(sessionID: string) {
          batch(() => {
            const exists = sessionStore.pinned.includes(sessionID)
            const next = exists
              ? sessionStore.pinned.filter((x) => x !== sessionID)
              : [...sessionStore.pinned, sessionID]
            setSessionStore("pinned", next)
            save()
          })
        },
        quickSwitch(slot: number) {
          const target = slots()[slot - 1]
          if (!target) return
          if (route.data.type === "session" && route.data.sessionID === target) return
          route.navigate({ type: "session", sessionID: target })
        },
      }
    }

    const session = createSession()

    const mcp = {
      isEnabled(name: string) {
        const status = sync.data.mcp[name]
        return status?.status === "connected"
      },
      async toggle(name: string) {
        const status = sync.data.mcp[name]
        if (status?.status === "connected") {
          // Disable: disconnect the MCP
          await sdk.client.mcp.disconnect({ name })
        } else {
          // Enable/Retry: connect the MCP (handles disabled, failed, and other states)
          await sdk.client.mcp.connect({ name })
        }
      },
    }

    createEffect(() => {
      const value = agent.current()
      if (!value?.model) return
      if (isModelValid(value.model)) return
      toast.show({
        variant: "warning",
        message: `Agent ${value.name}'s configured model ${value.model.providerID}/${value.model.modelID} is not valid`,
        duration: 3000,
      })
    })

    const result = {
      model,
      agent,
      mcp,
      session,
      permission,
    }
    return result
  },
})
