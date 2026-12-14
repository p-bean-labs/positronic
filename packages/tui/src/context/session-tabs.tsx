import { createEffect, createMemo, createSignal, onCleanup } from "solid-js"
import { createStore } from "solid-js/store"
import { createSimpleContext } from "./helper"
import { useEvent } from "./event"
import { useKV } from "./kv"
import { useRoute } from "./route"
import { useSDK } from "./sdk"
import { useSync } from "./sync"
import { usePromptDraft } from "../prompt/draft"
import { exactSessionID } from "../util/session-reference"

export const SESSION_TAB_LIMIT = 5

export function nextSessionTab(ids: string[], active: string) {
  const index = ids.indexOf(active)
  if (index === -1) return undefined
  return ids[index + 1] ?? ids[index - 1]
}

export function touchSessionTab(ids: string[], sessionID: string, limit = SESSION_TAB_LIMIT) {
  return [...ids.filter((id) => id !== sessionID), sessionID].slice(-limit)
}

export function removeSessionTab(ids: string[], sessionID: string) {
  return ids.filter((id) => id !== sessionID)
}

export const { use: useSessionTabs, provider: SessionTabsProvider } = createSimpleContext({
  name: "SessionTabs",
  init: () => {
    const kv = useKV()
    const route = useRoute()
    const sync = useSync()
    const sdk = useSDK()
    const event = useEvent()
    const drafts = usePromptDraft()
    const [store, setStore] = createStore({ ids: [] as string[] })
    const [enabled, setEnabled] = kv.signal("session_tabs_enabled", false)
    const [inaccessible, setInaccessible] = createSignal(new Set<string>())

    createEffect(() => {
      if (enabled() || store.ids.length === 0) return
      setStore("ids", [])
    })

    createEffect(() => {
      if (!enabled() || route.data.type !== "session") return
      const sessionID = route.data.sessionID
      if (inaccessible().has(sessionID)) return
      const next = touchSessionTab(store.ids, sessionID)
      if (next.every((id, index) => id === store.ids[index]) && next.length === store.ids.length) return
      setStore("ids", next)
    })

    const tabs = createMemo(() =>
      store.ids.map((id) => ({ id, title: sync.session.get(id)?.title ?? id })),
    )

    let opening = 0
    const revisions = new Map<string, number>()
    const invalidate = (sessionID: string) => {
      drafts.invalidate(sessionID)
      setInaccessible((ids) => new Set(ids).add(sessionID))
      setStore("ids", (ids) => removeSessionTab(ids, sessionID))
    }
    const changed = (sessionID: string) => revisions.set(sessionID, (revisions.get(sessionID) ?? 0) + 1)

    onCleanup(() => { opening++ })
    onCleanup(event.on("session.deleted", (event) => {
      changed(event.properties.info.id)
      invalidate(event.properties.info.id)
    }))
    onCleanup(event.on("session.next.moved", (event) => { changed(event.properties.sessionID) }))
    onCleanup(
      event.on("session.updated", (event) => {
        const { id, time } = event.properties.info
        // Title and timestamp updates arrive throughout a turn. Only an
        // archival invalidates an open that is already in flight.
        if (time.archived !== undefined) {
          changed(id)
          invalidate(id)
          return
        }
        drafts.allow(id)
        if (inaccessible().has(id)) {
          setInaccessible((ids) => {
            const next = new Set(ids)
            next.delete(id)
            return next
          })
        }
      }),
    )
    createEffect(() => {
      for (const id of store.ids) if (sync.session.unavailable(id)) invalidate(id)
    })

    return {
      enabled,
      setEnabled,
      tabs,
      async open(sessionID: string) {
        if (!exactSessionID(sessionID)) return false
        const request = ++opening
        const revision = revisions.get(sessionID)
        const origin = route.revision()
        const response = await sdk.client.session.get({ sessionID }).catch(() => undefined)
        sdk.flushEvents()
        if (request !== opening || revision !== revisions.get(sessionID) || origin !== route.revision()) return false
        if (response?.response.status === 404 || response?.data?.time.archived !== undefined) {
          invalidate(sessionID)
          return false
        }
        if (response?.data?.id !== sessionID || sync.session.deleted(sessionID)) return false
        drafts.allow(sessionID)
        setInaccessible((ids) => {
          if (!ids.has(sessionID)) return ids
          const next = new Set(ids)
          next.delete(sessionID)
          return next
        })
        if (!route.navigate({ type: "session", sessionID })) return false
        if (enabled()) setStore("ids", (ids) => touchSessionTab(ids, sessionID))
        return true
      },
      close(sessionID: string) {
        opening++
        const next = nextSessionTab(store.ids, sessionID)
        if (route.data.type === "session" && route.data.sessionID === sessionID) {
          const destination = next ? { type: "session" as const, sessionID: next } : { type: "home" as const }
          if (!route.navigate(destination)) return false
        }
        setStore("ids", (ids) => removeSessionTab(ids, sessionID))
        return true
      },
    }
  },
})
