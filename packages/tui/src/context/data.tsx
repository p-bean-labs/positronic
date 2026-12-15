import type {
  AgentV2Info,
  CommandV2Info,
  IntegrationInfo,
  LocationRef,
  ModelV2Info,
  PermissionSavedInfo,
  PermissionV2Request,
  ProviderV2Info,
  QuestionV2Request,
  ReferenceInfo,
  SessionMessage,
  SessionMessageAssistant,
  SessionMessageAssistantReasoning,
  SessionMessageAssistantText,
  SessionMessageAssistantTool,
  SessionV2Info,
  SkillV2Info,
  V2Event,
} from "@opencode-ai/sdk/v2"
import { createStore, produce, reconcile } from "solid-js/store"
import { createSimpleContext } from "./helper"
import { useSDK } from "./sdk"
import { useEvent } from "./event"
import { createSignal, onCleanup, onMount } from "solid-js"

type LocationData = {
  agent?: AgentV2Info[]
  command?: CommandV2Info[]
  integration?: IntegrationInfo[]
  model?: ModelV2Info[]
  provider?: ProviderV2Info[]
  reference?: ReferenceInfo[]
  skill?: SkillV2Info[]
}

export type LocationQueryState = {
  phase: "idle" | "loading" | "ready" | "failed"
  refreshing: boolean
  revision: number
}

type Data = {
  session: {
    info: Record<string, SessionV2Info | undefined>
    message: Record<string, SessionMessage[]>
    permission: Record<string, PermissionV2Request[]>
    question: Record<string, QuestionV2Request[]>
  }
  project: {
    permission: Record<string, PermissionSavedInfo[]>
  }
  location: Record<string, LocationData>
  query: Record<string, LocationQueryState>
}

function locationKey(location: LocationRef) {
  return JSON.stringify([location.directory, location.workspaceID])
}

function locationQuery(ref?: LocationRef) {
  return ref ? { directory: ref.directory, workspace: ref.workspaceID } : undefined
}

export const { use: useData, provider: DataProvider } = createSimpleContext({
  name: "Data",
  init: () => {
    const [store, setStore] = createStore<Data>({
      session: {
        info: {},
        message: {},
        permission: {},
        question: {},
      },
      project: {
        permission: {},
      },
      location: {},
      query: {},
    })

    const sdk = useSDK()
    const events = useEvent()
    const locationRequests = new Map<string, Promise<void>>()
    const locationRevisions = new Map<string, number>()
    const locationLoaded = new Set<string>()
    const locationRefs = new Map<string, LocationRef>()
    const sessionRefreshes = new Map<string, { dirty: boolean; task: Promise<void> }>()
    const deletedSessions = new Set<string>()
    const [defaultLocation, setDefaultLocation] = createSignal<LocationRef>({
      directory: sdk.directory ?? process.cwd(),
    })

    function refreshLocation<T>(
      name: string,
      ref: LocationRef | undefined,
      request: () => Promise<{ data: T; location: LocationRef }>,
      apply: (key: string, value: T) => void,
      force = false,
    ) {
      const requested = locationKey(ref ?? defaultLocation())
      const requestKey = `${name}:${requested}`
      locationRefs.set(requested, ref ?? defaultLocation())
      if (!force && locationLoaded.has(requestKey)) return Promise.resolve()
      const pending = locationRequests.get(requestKey)
      if (pending && !force) return pending
      const revision = (locationRevisions.get(requestKey) ?? 0) + 1
      locationRevisions.set(requestKey, revision)
      const slot = store.location[requested] as Record<string, unknown> | undefined
      const hadData = slot?.[name] !== undefined
      setStore("query", requestKey, {
        phase: hadData ? "ready" : "loading",
        refreshing: true,
        revision,
      })
      const task = request()
        .then((result) => {
          if (locationRevisions.get(requestKey) !== revision) return
          const key = locationKey(result.location)
          // A response belongs to the destination that was requested. A late
          // reply for another directory or workspace must not paint this one.
          if (key !== requested) {
            setStore("query", requestKey, {
              phase: hadData ? "ready" : "failed",
              refreshing: false,
              revision,
            })
            return
          }
          if (!store.location[key]) setStore("location", key, {})
          apply(key, result.data)
          locationLoaded.add(requestKey)
          setStore("query", requestKey, { phase: "ready", refreshing: false, revision })
        })
        .catch((error: unknown) => {
          if (locationRevisions.get(requestKey) === revision) {
            setStore("query", requestKey, {
              phase: hadData ? "ready" : "failed",
              refreshing: false,
              revision,
            })
          }
          throw error
        })
        .finally(() => {
          if (locationRequests.get(requestKey) === task) locationRequests.delete(requestKey)
        })
      locationRequests.set(requestKey, task)
      return task
    }

    function queryState(name: string, ref?: LocationRef): LocationQueryState {
      const requestKey = `${name}:${locationKey(ref ?? defaultLocation())}`
      return store.query[requestKey] ?? { phase: "idle", refreshing: false, revision: 0 }
    }

    function locationRequested(name: string, ref?: LocationRef) {
      const key = `${name}:${locationKey(ref ?? defaultLocation())}`
      return locationLoaded.has(key) || locationRequests.has(key)
    }

    function requestedLocations(name: string, ref?: LocationRef) {
      const requested = ref ?? defaultLocation()
      return [...locationRefs.values()].filter(
        (item) =>
          item.directory === requested.directory &&
          (requested.workspaceID === undefined || item.workspaceID === requested.workspaceID) &&
          locationRequested(name, item),
      )
    }

    const message = {
      update(sessionID: string, fn: (messages: SessionMessage[]) => void) {
        setStore(
          "session",
          "message",
          produce((draft) => {
            fn((draft[sessionID] ??= []))
          }),
        )
      },
      prepend(messages: SessionMessage[], item: SessionMessage) {
        if (messages.some((existing) => existing.id === item.id)) return
        messages.unshift(item)
      },
      activeAssistant(messages: SessionMessage[]) {
        const item = messages.find((item) => item.type === "assistant" && !item.time.completed)
        return item?.type === "assistant" ? item : undefined
      },
      assistant(messages: SessionMessage[], messageID: string) {
        const item = messages.find((item) => item.type === "assistant" && item.id === messageID)
        return item?.type === "assistant" ? item : undefined
      },
      activeShell(messages: SessionMessage[], callID: string) {
        const item = messages.find((item) => item.type === "shell" && item.callID === callID)
        return item?.type === "shell" ? item : undefined
      },
      latestTool(assistant: SessionMessageAssistant | undefined, callID?: string) {
        return assistant?.content.findLast(
          (item): item is SessionMessageAssistantTool =>
            item.type === "tool" && (callID === undefined || item.id === callID),
        )
      },
      latestText(assistant: SessionMessageAssistant | undefined, textID: string) {
        return assistant?.content.findLast(
          (item): item is SessionMessageAssistantText => item.type === "text" && item.id === textID,
        )
      },
      latestReasoning(assistant: SessionMessageAssistant | undefined, reasoningID: string) {
        return assistant?.content.findLast(
          (item): item is SessionMessageAssistantReasoning => item.type === "reasoning" && item.id === reasoningID,
        )
      },
    }

    function handleEvent(event: V2Event) {
      switch (event.type) {
        case "catalog.updated":
          void Promise.all([
            ...requestedLocations("model", event.location).map((location) =>
              result.location.model.refresh(location, true),
            ),
            ...requestedLocations("provider", event.location).map((location) =>
              result.location.provider.refresh(location, true),
            ),
          ])
          break
        case "session.next.moved":
        case "session.next.placement.changed":
          refreshObservedSession(event.data.sessionID)
          break
        case "session.next.agent.switched":
          refreshObservedSession(event.data.sessionID)
          message.update(event.data.sessionID, (draft) => {
            message.prepend(draft, {
              id: event.data.messageID,
              type: "agent-switched",
              agent: event.data.agent,
              time: { created: event.data.timestamp },
            })
          })
          break
        case "session.next.model.switched":
          refreshObservedSession(event.data.sessionID)
          message.update(event.data.sessionID, (draft) => {
            message.prepend(draft, {
              id: event.data.messageID,
              type: "model-switched",
              model: event.data.model,
              time: { created: event.data.timestamp },
            })
          })
          break
        case "session.next.prompted": {
          message.update(event.data.sessionID, (draft) => {
            message.prepend(draft, {
              id: event.data.messageID,
              type: "user",
              text: event.data.prompt.text,
              files: event.data.prompt.files,
              agents: event.data.prompt.agents,
              time: { created: event.data.timestamp },
            })
          })
          break
        }
        case "session.next.prompt.admitted":
          break
        case "session.next.preparation.failed":
          message.update(event.data.sessionID, (draft) => {
            message.prepend(draft, {
              id: event.data.messageID,
              type: "system",
              text: event.data.message,
              metadata: { preparationFailure: true, inputIDs: event.data.inputIDs, code: event.data.code },
              time: { created: event.data.timestamp },
            })
          })
          break
        case "session.next.context.updated":
          message.update(event.data.sessionID, (draft) => {
            message.prepend(draft, {
              id: event.data.messageID,
              type: "system",
              text: event.data.text,
              time: { created: event.data.timestamp },
            })
          })
          break
        case "session.next.synthetic":
          message.update(event.data.sessionID, (draft) => {
            message.prepend(draft, {
              id: event.data.messageID,
              type: "synthetic",
              sessionID: event.data.sessionID,
              text: event.data.text,
              time: { created: event.data.timestamp },
            })
          })
          break
        case "session.next.shell.started":
          message.update(event.data.sessionID, (draft) => {
            message.prepend(draft, {
              id: event.data.messageID,
              type: "shell",
              callID: event.data.callID,
              command: event.data.command,
              output: "",
              time: { created: event.data.timestamp },
            })
          })
          break
        case "session.next.shell.ended":
          message.update(event.data.sessionID, (draft) => {
            const match = message.activeShell(draft, event.data.callID)
            if (!match) return
            match.output = event.data.output
            match.time.completed = event.data.timestamp
          })
          break
        case "session.next.step.started":
          message.update(event.data.sessionID, (draft) => {
            if (draft.some((message) => message.id === event.data.assistantMessageID)) return
            const currentAssistant = message.activeAssistant(draft)
            if (currentAssistant) currentAssistant.time.completed = event.data.timestamp
            message.prepend(draft, {
              id: event.data.assistantMessageID,
              type: "assistant",
              agent: event.data.agent,
              model: event.data.model,
              content: [],
              snapshot: event.data.snapshot ? { start: event.data.snapshot } : undefined,
              time: { created: event.data.timestamp },
            })
          })
          break
        case "session.next.step.ended":
          message.update(event.data.sessionID, (draft) => {
            const currentAssistant = message.assistant(draft, event.data.assistantMessageID)
            if (!currentAssistant) return
            currentAssistant.time.completed = event.data.timestamp
            currentAssistant.finish = event.data.finish
            currentAssistant.cost = event.data.cost
            currentAssistant.tokens = event.data.tokens
            if (event.data.snapshot)
              currentAssistant.snapshot = { ...currentAssistant.snapshot, end: event.data.snapshot }
          })
          break
        case "session.next.step.failed":
          message.update(event.data.sessionID, (draft) => {
            const currentAssistant = message.assistant(draft, event.data.assistantMessageID)
            if (!currentAssistant) return
            currentAssistant.time.completed = event.data.timestamp
            currentAssistant.finish = "error"
            currentAssistant.error = event.data.error
          })
          break
        case "session.next.text.started":
          message.update(event.data.sessionID, (draft) => {
            message.assistant(draft, event.data.assistantMessageID)?.content.push({
              type: "text",
              id: event.data.textID,
              text: "",
            })
          })
          break
        case "session.next.text.delta":
          message.update(event.data.sessionID, (draft) => {
            const match = message.latestText(message.assistant(draft, event.data.assistantMessageID), event.data.textID)
            if (match) match.text += event.data.delta
          })
          break
        case "session.next.text.ended":
          message.update(event.data.sessionID, (draft) => {
            const match = message.latestText(message.assistant(draft, event.data.assistantMessageID), event.data.textID)
            if (match) match.text = event.data.text
          })
          break
        case "session.next.tool.input.started":
          message.update(event.data.sessionID, (draft) => {
            message.assistant(draft, event.data.assistantMessageID)?.content.push({
              type: "tool",
              id: event.data.callID,
              name: event.data.name,
              time: { created: event.data.timestamp },
              state: { status: "pending", input: "" },
            })
          })
          break
        case "session.next.tool.input.delta":
          message.update(event.data.sessionID, (draft) => {
            const match = message.latestTool(message.assistant(draft, event.data.assistantMessageID), event.data.callID)
            if (match?.state.status === "pending") match.state.input += event.data.delta
          })
          break
        case "session.next.tool.input.ended":
          message.update(event.data.sessionID, (draft) => {
            const match = message.latestTool(message.assistant(draft, event.data.assistantMessageID), event.data.callID)
            if (match?.state.status === "pending") match.state.input = event.data.text
          })
          break
        case "session.next.tool.called":
          message.update(event.data.sessionID, (draft) => {
            const match = message.latestTool(message.assistant(draft, event.data.assistantMessageID), event.data.callID)
            if (!match) return
            match.time.ran = event.data.timestamp
            match.provider = event.data.provider
            match.state = { status: "running", input: event.data.input, structured: {}, content: [] }
          })
          break
        case "session.next.tool.progress":
          message.update(event.data.sessionID, (draft) => {
            const match = message.latestTool(message.assistant(draft, event.data.assistantMessageID), event.data.callID)
            if (match?.state.status !== "running") return
            match.state.structured = event.data.structured
            match.state.content = [...event.data.content]
          })
          break
        case "session.next.tool.success":
          message.update(event.data.sessionID, (draft) => {
            const match = message.latestTool(message.assistant(draft, event.data.assistantMessageID), event.data.callID)
            if (match?.state.status !== "running") return
            match.state = {
              status: "completed",
              input: match.state.input,
              structured: event.data.structured,
              content: [...event.data.content],
              result: event.data.result,
            }
            match.provider = {
              executed: event.data.provider.executed || match.provider?.executed === true,
              metadata: match.provider?.metadata,
              resultMetadata: event.data.provider.metadata,
            }
            match.time.completed = event.data.timestamp
          })
          break
        case "session.next.tool.failed":
          message.update(event.data.sessionID, (draft) => {
            const match = message.latestTool(message.assistant(draft, event.data.assistantMessageID), event.data.callID)
            if (!match || (match.state.status !== "pending" && match.state.status !== "running")) return
            match.state = {
              status: "error",
              error: event.data.error,
              input: typeof match.state.input === "string" ? {} : match.state.input,
              structured: match.state.status === "running" ? match.state.structured : {},
              content: match.state.status === "running" ? match.state.content : [],
              result: event.data.result,
            }
            match.provider = {
              executed: event.data.provider.executed || match.provider?.executed === true,
              metadata: match.provider?.metadata,
              resultMetadata: event.data.provider.metadata,
            }
            match.time.completed = event.data.timestamp
          })
          break
        case "session.next.reasoning.started":
          message.update(event.data.sessionID, (draft) => {
            message.assistant(draft, event.data.assistantMessageID)?.content.push({
              type: "reasoning",
              id: event.data.reasoningID,
              text: "",
              providerMetadata: event.data.providerMetadata,
            })
          })
          break
        case "session.next.reasoning.delta":
          message.update(event.data.sessionID, (draft) => {
            const match = message.latestReasoning(
              message.assistant(draft, event.data.assistantMessageID),
              event.data.reasoningID,
            )
            if (match) match.text += event.data.delta
          })
          break
        case "session.next.reasoning.ended":
          message.update(event.data.sessionID, (draft) => {
            const match = message.latestReasoning(
              message.assistant(draft, event.data.assistantMessageID),
              event.data.reasoningID,
            )
            if (match) {
              match.text = event.data.text
              if (event.data.providerMetadata !== undefined) match.providerMetadata = event.data.providerMetadata
            }
          })
          break
        case "session.next.retried":
        case "session.next.compaction.started":
        case "session.next.compaction.delta":
          break
        case "session.next.compaction.ended":
          message.update(event.data.sessionID, (draft) => {
            message.prepend(draft, {
              id: event.data.messageID,
              type: "compaction",
              reason: event.data.reason,
              summary: event.data.text,
              recent: event.data.recent,
              time: { created: event.data.timestamp },
            })
          })
          break
        case "reference.updated":
          void Promise.all(
            requestedLocations("reference", event.location).map((location) =>
              result.location.reference.refresh(location, true),
            ),
          )
          break
        case "integration.updated":
          void Promise.all([
            ...requestedLocations("integration", event.location).map((location) =>
              result.location.integration.refresh(location, true),
            ),
            ...requestedLocations("model", event.location).map((location) =>
              result.location.model.refresh(location, true),
            ),
            ...requestedLocations("provider", event.location).map((location) =>
              result.location.provider.refresh(location, true),
            ),
          ])
          break
      }
    }

    function refreshObservedSession(sessionID: string) {
      if (!store.session.info[sessionID] && !sessionRefreshes.has(sessionID)) return
      void result.session.refresh(sessionID, true).catch(() => undefined)
    }

    onMount(() => {
      const unsub = events.subscribe((event, metadata) => {
        if (event.type === "session.deleted") {
          const id = event.properties.info.id
          if (store.session.info[id] || sessionRefreshes.has(id)) {
            deletedSessions.add(id)
            setStore("session", "info", id, undefined)
          }
          return
        }
        if (event.type === "session.updated") {
          const info = event.properties.info
          const current = store.session.info[info.id]
          if (current && locationKey(current.location) !== locationKey({ directory: info.directory, workspaceID: info.workspaceID })) {
            refreshObservedSession(info.id)
          }
        }
        handleEvent({
          ...event,
          data: event.properties,
          location: { directory: metadata.directory, workspaceID: metadata.workspace },
        } as V2Event)
      })
      onCleanup(unsub)
    })

    const result = {
      session: {
        get(sessionID: string) {
          return store.session.info[sessionID]
        },
        refresh(sessionID: string, invalidate = false) {
          if (deletedSessions.has(sessionID)) return Promise.resolve()
          const pending = sessionRefreshes.get(sessionID)
          if (pending) {
            pending.dirty ||= invalidate
            return pending.task
          }
          const refresh = { dirty: false, task: Promise.resolve() }
          refresh.task = Promise.resolve().then(async () => {
            do {
              refresh.dirty = false
              const signal = sdk.readSignal()
              const response = await sdk.client.v2.session.get(
                { sessionID },
                { throwOnError: true, signal },
              ).catch((error) => {
                if (!refresh.dirty && !deletedSessions.has(sessionID)) throw error
              })
              if (deletedSessions.has(sessionID) || sdk.signal.aborted) return
              if (refresh.dirty || !response) continue
              signal.throwIfAborted()
              // Replace the snapshot so removed selections and workspace IDs are cleared.
              setStore("session", "info", sessionID, reconcile(response.data.data))
            } while (refresh.dirty)
          }).finally(() => sessionRefreshes.delete(sessionID))
          sessionRefreshes.set(sessionID, refresh)
          return refresh.task
        },
        message: {
          list(sessionID: string) {
            return store.session.message[sessionID]
          },
          async refresh(sessionID: string) {
            const result = await sdk.client.v2.session.messages({ sessionID }, { throwOnError: true })
            setStore("session", "message", sessionID, result.data.data)
          },
        },
        permission: {
          list(sessionID: string) {
            return store.session.permission[sessionID]
          },
          async refresh(sessionID: string) {
            const result = await sdk.client.v2.session.permission.list({ sessionID }, { throwOnError: true })
            setStore("session", "permission", sessionID, result.data.data)
          },
        },
        question: {
          list(sessionID: string) {
            return store.session.question[sessionID]
          },
          async refresh(sessionID: string) {
            const result = await sdk.client.v2.session.question.list({ sessionID }, { throwOnError: true })
            setStore("session", "question", sessionID, result.data.data)
          },
        },
      },
      project: {
        permission: {
          list(projectID: string) {
            return store.project.permission[projectID]
          },
          async refresh(projectID: string) {
            const result = await sdk.client.v2.permission.saved.list({ projectID }, { throwOnError: true })
            setStore("project", "permission", projectID, result.data.data)
          },
        },
      },
      location: {
        default() {
          return defaultLocation()
        },
        async refresh(ref?: LocationRef) {
          const response = await sdk.client.v2.location.get({ location: locationQuery(ref) }, { throwOnError: true })
          const location = response.data
          const key = locationKey(location)
          if (!store.location[key]) setStore("location", key, {})
          if (!ref) setDefaultLocation({ directory: location.directory, workspaceID: location.workspaceID })
        },
        agent: {
          list(location?: LocationRef) {
            return store.location[locationKey(location ?? defaultLocation())]?.agent
          },
          refresh(ref?: LocationRef, force = false) {
            return refreshLocation(
              "agent",
              ref,
              () =>
                sdk.client.v2.agent.list({ location: locationQuery(ref) }, { throwOnError: true }).then((result) => ({
                  data: result.data.data,
                  location: result.data.location,
                })),
              (key, value) => setStore("location", key, "agent", value),
              force,
            )
          },
        },
        command: {
          list(location?: LocationRef) {
            return store.location[locationKey(location ?? defaultLocation())]?.command
          },
          refresh(ref?: LocationRef) {
            return refreshLocation(
              "command",
              ref,
              () =>
                sdk.client.v2.command.list({ location: locationQuery(ref) }, { throwOnError: true }).then((result) => ({
                  data: result.data.data,
                  location: result.data.location,
                })),
              (key, value) => setStore("location", key, "command", value),
            )
          },
        },
        integration: {
          list(location?: LocationRef) {
            return store.location[locationKey(location ?? defaultLocation())]?.integration
          },
          refresh(ref?: LocationRef, force = false) {
            return refreshLocation(
              "integration",
              ref,
              () =>
                sdk.client.v2.integration
                  .list({ location: locationQuery(ref) }, { throwOnError: true })
                  .then((result) => ({ data: result.data.data, location: result.data.location })),
              (key, value) => setStore("location", key, "integration", value),
              force,
            )
          },
        },
        model: {
          list(location?: LocationRef) {
            return store.location[locationKey(location ?? defaultLocation())]?.model
          },
          state(location?: LocationRef) {
            return queryState("model", location)
          },
          refresh(ref?: LocationRef, force = false) {
            return refreshLocation(
              "model",
              ref,
              () =>
                sdk.client.v2.model.list({ location: locationQuery(ref) }, { throwOnError: true }).then((result) => ({
                  data: result.data.data,
                  location: result.data.location,
                })),
              (key, value) => setStore("location", key, "model", value),
              force,
            )
          },
        },
        provider: {
          list(location?: LocationRef) {
            return store.location[locationKey(location ?? defaultLocation())]?.provider
          },
          state(location?: LocationRef) {
            return queryState("provider", location)
          },
          refresh(ref?: LocationRef, force = false) {
            return refreshLocation(
              "provider",
              ref,
              () =>
                sdk.client.v2.provider
                  .list({ location: locationQuery(ref) }, { throwOnError: true })
                  .then((result) => ({ data: result.data.data, location: result.data.location })),
              (key, value) => setStore("location", key, "provider", value),
              force,
            )
          },
        },
        reference: {
          list(location?: LocationRef) {
            return store.location[locationKey(location ?? defaultLocation())]?.reference
          },
          refresh(ref?: LocationRef, force = false) {
            return refreshLocation(
              "reference",
              ref,
              () =>
                sdk.client.v2.reference
                  .list({ location: locationQuery(ref) }, { throwOnError: true })
                  .then((result) => ({ data: result.data.data, location: result.data.location })),
              (key, value) => setStore("location", key, "reference", value),
              force,
            )
          },
        },
        skill: {
          list(location?: LocationRef) {
            return store.location[locationKey(location ?? defaultLocation())]?.skill
          },
          refresh(ref?: LocationRef) {
            return refreshLocation(
              "skill",
              ref,
              () =>
                sdk.client.v2.skill.list({ location: locationQuery(ref) }, { throwOnError: true }).then((result) => ({
                  data: result.data.data,
                  location: result.data.location,
                })),
              (key, value) => setStore("location", key, "skill", value),
            )
          },
        },
      },
    }

    onMount(() => {
      void result.location.refresh().catch((error) => {
        console.error("Failed to refresh default location", error)
      })
    })

    return result
  },
})
