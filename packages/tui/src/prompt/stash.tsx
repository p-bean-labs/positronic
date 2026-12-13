import path from "path"
import { onMount } from "solid-js"
import { createStore, unwrap } from "solid-js/store"
import { createSimpleContext } from "../context/helper"
import { useTuiPaths } from "../context/runtime"
import { parseJsonl, updateJsonl } from "../util/persistence"
import { isPromptInfo, type PromptInfo } from "./history"

export type StashEntry = {
  input: string
  parts: PromptInfo["parts"]
  timestamp: number
  id?: string
}

export const MAX_STASH_ENTRIES = 50

export function parsePromptStash(text: string) {
  return parseJsonl(text, (record): record is StashEntry =>
    isPromptInfo(record) && "timestamp" in record && typeof record.timestamp === "number" &&
    Number.isFinite(record.timestamp) && (!("id" in record) || typeof record.id === "string"),
  ).slice(-MAX_STASH_ENTRIES)
}

export function stashKey(entry: StashEntry) {
  return entry.id ?? JSON.stringify(entry)
}

export const { use: usePromptStash, provider: PromptStashProvider } = createSimpleContext({
  name: "PromptStash",
  init: () => {
    const paths = useTuiPaths()
    const stashPath = path.join(paths.state, "prompt-stash.jsonl")
    const [store, setStore] = createStore({ entries: [] as StashEntry[] })

    async function change<T>(update: (rows: StashEntry[]) => T) {
      const { rows, result } = await updateJsonl(stashPath, parsePromptStash, update)
      setStore("entries", rows)
      return result
    }

    function remove(key: string) {
      return change((rows) => {
        const index = rows.findLastIndex((entry) => stashKey(entry) === key)
        if (index >= 0) return rows.splice(index, 1)[0]
      })
    }

    onMount(() => void change(() => {}).catch((error) => console.error("Failed to read prompt stash", error)))

    return {
      list: () => store.entries,
      refresh: () => change(() => {}),
      push(entry: Pick<StashEntry, "input" | "parts">) {
        const item = { ...structuredClone(unwrap(entry)), timestamp: Date.now(), id: crypto.randomUUID() }
        return change((rows) => {
          rows.push(item)
          if (rows.length > MAX_STASH_ENTRIES) rows.shift()
        })
      },
      pop() {
        const entry = store.entries.at(-1)
        if (!entry) return change((rows) => rows.pop())
        return remove(stashKey(entry))
      },
      remove,
    }
  },
})
