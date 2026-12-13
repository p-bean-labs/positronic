import { createMemo } from "solid-js"
import { useSync } from "../../context/sync"
import { DialogSelect } from "../../ui/dialog-select"
import { useSDK } from "../../context/sdk"
import { useRoute } from "../../context/route"
import { useClipboard } from "../../context/clipboard"
import type { PromptInfo } from "../../component/prompt/history"
import { stripPromptPartIDs as strip } from "../../prompt/part"
import { loadExactSession, messageSessionReferences } from "../../util/session-reference"
import type { Session } from "@opencode-ai/sdk/v2"
import { useToast } from "../../ui/toast"

export function DialogMessage(props: {
  messageID: string
  sessionID: string
  setPrompt?: (prompt: PromptInfo) => void
}) {
  const sync = useSync()
  const sdk = useSDK()
  const historical = createMemo(() => sync.session.history(props.sessionID)?.find((row) => row.info.id === props.messageID))
  const message = createMemo(() => historical()?.info ?? sync.data.message[props.sessionID]?.find((x) => x.id === props.messageID))
  const parts = () => historical()?.parts ?? sync.data.part[props.messageID] ?? []
  const route = useRoute()
  const clipboard = useClipboard()
  const toast = useToast()
  const references = createMemo(() => {
    const msg = message()
    if (!msg) return []
    return messageSessionReferences(
      parts().flatMap((part) => (part.type === "text" && !part.synthetic ? [part.text] : [])).join("\n"),
    )
  })

  return (
    <DialogSelect
      title="Message Actions"
      options={[
        {
          title: "Revert",
          value: "session.revert",
          description: "undo messages and file changes",
          onSelect: (dialog) => {
            const msg = message()
            if (!msg) return

            void sdk.client.session.revert({
              sessionID: props.sessionID,
              messageID: msg.id,
            })

            if (props.setPrompt) {
              const promptInfo = parts().reduce(
                (agg, part) => {
                  if (part.type === "text") {
                    if (!part.synthetic) agg.input += part.text
                  }
                  if (part.type === "file") agg.parts.push(strip(part))
                  return agg
                },
                { input: "", parts: [] as PromptInfo["parts"] },
              )
              props.setPrompt(promptInfo)
            }

            dialog.clear()
          },
        },
        {
          title: "Copy",
          value: "message.copy",
          description: "message text to clipboard",
          onSelect: async (dialog) => {
            const msg = message()
            if (!msg) return

            const text = parts().reduce((agg, part) => {
              if (part.type === "text" && !part.synthetic) {
                agg += part.text
              }
              return agg
            }, "")

            await clipboard.write?.(text)
            dialog.clear()
          },
        },
        ...references().map((sessionID) => ({
          title: `Open session ${sessionID}`,
          value: `session.open.${sessionID}`,
          description: "open referenced session",
          onSelect: async (dialog: { clear: () => void }) => {
            const session = await loadExactSession<Session>({
              sessionID,
              get: async (id) => {
                const result = await sdk.client.session.get({ sessionID: id }, { throwOnError: true })
                return { data: result.data as Session | undefined }
              },
            })
            if (!session) {
              toast.show({ message: `Session ${sessionID} is unavailable`, variant: "error" })
              return
            }
            route.navigate({ type: "session", sessionID: session.id })
            dialog.clear()
          },
        })),
        {
          title: "Fork",
          value: "session.fork",
          description: "create a new session",
          onSelect: async (dialog) => {
            const result = await sdk.client.session.fork({
              sessionID: props.sessionID,
              messageID: props.messageID,
            })
            const msg = message()
            const prompt = msg
              ? parts().reduce(
                  (agg, part) => {
                    if (part.type === "text") {
                      if (!part.synthetic) agg.input += part.text
                    }
                    if (part.type === "file") agg.parts.push(part)
                    return agg
                  },
                  { input: "", parts: [] as PromptInfo["parts"] },
                )
              : undefined
            route.navigate({
              sessionID: result.data!.id,
              type: "session",
              prompt,
            })
            dialog.clear()
          },
        },
      ]}
    />
  )
}
