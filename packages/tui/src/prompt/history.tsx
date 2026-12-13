import path from "path"
import { onMount } from "solid-js"
import { createStore, unwrap } from "solid-js/store"
import type { AgentPart, FilePart, TextPart } from "@opencode-ai/sdk/v2"
import { createSimpleContext } from "../context/helper"
import { useTuiPaths } from "../context/runtime"
import { parseJsonl, updateJsonl } from "../util/persistence"
import { isRecord } from "../util/record"

export type PromptInfo = {
  input: string
  mode?: "normal" | "shell"
  parts: (
    | Omit<FilePart, "id" | "messageID" | "sessionID">
    | Omit<AgentPart, "id" | "messageID" | "sessionID">
    | (Omit<TextPart, "id" | "messageID" | "sessionID"> & {
        source?: {
          text: {
            start: number
            end: number
            value: string
          }
        }
      })
  )[]
}

export const MAX_HISTORY_ENTRIES = 50

export function isPromptInfo(record: unknown): record is PromptInfo {
  return isRecord(record) && typeof record.input === "string" && Array.isArray(record.parts) &&
    (record.mode === undefined || record.mode === "normal" || record.mode === "shell") &&
    record.parts.every((part: unknown) => {
      if (!isRecord(part)) return false
      if (part.type === "file" && (typeof part.url !== "string" || typeof part.mime !== "string")) return false
      if (part.type === "agent" && typeof part.name !== "string") return false
      if (part.type === "text" && typeof part.text !== "string") return false
      if (part.type !== "file" && part.type !== "agent" && part.type !== "text") return false
      if (part.source === undefined) return true
      if (!isRecord(part.source)) return false
      const range = part.type === "agent" ? part.source : part.source.text
      return isRecord(range) && typeof range.value === "string" &&
        Number.isSafeInteger(range.start) && Number.isSafeInteger(range.end)
    })
}

export function parsePromptHistory(text: string) {
  return mergePromptHistory([], parseJsonl(text, isPromptInfo))
}

export function isDuplicateEntry(previous: PromptInfo | undefined, next: PromptInfo): boolean {
  if (!previous) return false
  return JSON.stringify(previous) === JSON.stringify(next)
}

export function mergePromptHistory(loaded: readonly PromptInfo[], appended: readonly PromptInfo[]) {
  return [...loaded, ...appended].reduce<PromptInfo[]>((history, entry) => {
    if (!isDuplicateEntry(history.at(-1), entry)) history.push(entry)
    return history
  }, []).slice(-MAX_HISTORY_ENTRIES)
}

export function createHistoryNavigation(entries: () => readonly PromptInfo[]) {
  let index = 0
  let draft: { prompt: PromptInfo; cursor: number } | undefined
  return {
    reset() {
      index = 0
      draft = undefined
    },
    move(direction: 1 | -1, current: { prompt: PromptInfo; cursor: number }) {
      const next = index + direction
      if (next > 0 || -next > entries().length) return undefined
      if (index === 0) draft = structuredClone(current)
      index = next
      if (index === 0) return draft
      const prompt = entries().at(index)
      if (!prompt) return undefined
      return { prompt: structuredClone(unwrap(prompt)), cursor: direction < 0 ? 0 : prompt.input.length }
    },
  }
}

export const { use: usePromptHistory, provider: PromptHistoryProvider } = createSimpleContext({
  name: "PromptHistory",
  init: () => {
    const paths = useTuiPaths()
    const historyPath = path.join(paths.state, "prompt-history.jsonl")
    const [store, setStore] = createStore({ history: [] as PromptInfo[] })
    const pending: PromptInfo[] = []
    let confirmed: PromptInfo[] = []
    let write = Promise.resolve()

    function persist(entry?: PromptInfo) {
      if (entry) pending.push(entry)
      setStore("history", mergePromptHistory(confirmed, pending))
      write = write.then(() => updateJsonl(historyPath, parsePromptHistory, (rows) => {
        const count = pending.length
        rows.splice(0, rows.length, ...mergePromptHistory(rows, pending))
        return count
      })).then(({ rows, result }) => {
        confirmed = rows
        pending.splice(0, result)
        setStore("history", mergePromptHistory(confirmed, pending))
      }).catch((error) => console.error("Failed to persist prompt history", error))
    }

    onMount(() => persist())

    return {
      entries: () => store.history,
      append(item: PromptInfo) {
        persist(structuredClone(unwrap(item)))
      },
    }
  },
})
