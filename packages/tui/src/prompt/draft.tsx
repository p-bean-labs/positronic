import { createStore, unwrap } from "solid-js/store"
import { createSimpleContext } from "../context/helper"
import type { PromptInfo } from "./history"

export type PromptDraft = {
  prompt: PromptInfo
  mode: "normal" | "shell"
  cursor: number
}

export const { use: usePromptDraft, provider: PromptDraftProvider } = createSimpleContext({
  name: "PromptDraft",
  init: () => {
    const [store, setStore] = createStore<Record<string, PromptDraft>>({})
    const unavailable = new Set<string>()
    return {
      get(sessionID: string) {
        return store[sessionID]
      },
      clear(sessionID: string) {
        setStore(sessionID, undefined!)
      },
      invalidate(sessionID: string) {
        unavailable.add(sessionID)
        setStore(sessionID, undefined!)
      },
      allow(sessionID: string) {
        unavailable.delete(sessionID)
      },
      save(sessionID: string, draft: PromptDraft) {
        if (unavailable.has(sessionID)) return
        if (!draft.prompt.input && draft.prompt.parts.length === 0) {
          setStore(sessionID, undefined!)
          return
        }
        setStore(sessionID, structuredClone(unwrap(draft)))
      },
    }
  },
})
