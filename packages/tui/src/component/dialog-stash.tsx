import { useDialog } from "../ui/dialog"
import { DialogSelect } from "../ui/dialog-select"
import { createMemo, createSignal, onCleanup, onMount } from "solid-js"
import { Locale } from "../util/locale"
import { useTheme } from "../context/theme"
import { stashKey, usePromptStash } from "./prompt/stash"
import { useCommandShortcut } from "../keymap"
import { useToast } from "../ui/toast"

function getRelativeTime(timestamp: number): string {
  const now = Date.now()
  const diff = now - timestamp
  const seconds = Math.floor(diff / 1000)
  const minutes = Math.floor(seconds / 60)
  const hours = Math.floor(minutes / 60)
  const days = Math.floor(hours / 24)

  if (seconds < 60) return "just now"
  if (minutes < 60) return `${minutes}m ago`
  if (hours < 24) return `${hours}h ago`
  if (days < 7) return `${days}d ago`
  return Locale.datetime(timestamp)
}

function getStashPreview(input: string, maxLength: number = 50): string {
  const firstLine = input.split("\n")[0].trim()
  return Locale.truncate(firstLine, maxLength)
}

export function DialogStash(props: { onSelect: (key: string) => Promise<boolean> }) {
  const dialog = useDialog()
  let active = true
  onCleanup(() => { active = false })
  const stash = usePromptStash()
  const { theme } = useTheme()

  const [toDelete, setToDelete] = createSignal<string>()
  const [pending, setPending] = createSignal(false)
  const toast = useToast()
  const report = (error: unknown) => toast.show({ title: "Unable to update stash", message: String(error), variant: "error" })
  onMount(() => void stash.refresh().catch(report))
  const deleteHint = useCommandShortcut("stash.delete")

  const options = createMemo(() => {
    const entries = stash.list()
    // Show most recent first
    return entries
      .map((entry) => {
        const key = stashKey(entry)
        const isDeleting = toDelete() === key
        const lineCount = (entry.input.match(/\n/g)?.length ?? 0) + 1
        return {
          title: isDeleting ? `Press ${deleteHint()} again to confirm` : getStashPreview(entry.input),
          bg: isDeleting ? theme.error : undefined,
          value: key,
          description: getRelativeTime(entry.timestamp),
          footer: lineCount > 1 ? `~${lineCount} lines` : undefined,
        }
      })
      .toReversed()
  })

  return (
    <DialogSelect
      title="Stash"
      options={options()}
      onMove={() => {
        setToDelete(undefined)
      }}
      onSelect={async (option) => {
        if (pending()) return
        setPending(true)
        try {
          if (await props.onSelect(option.value) && active) dialog.clear()
        } finally {
          setPending(false)
        }
      }}
      actions={[
        {
          command: "stash.delete",
          title: "delete",
          onTrigger: async (option) => {
            if (pending()) return
            if (toDelete() !== option.value) {
              setToDelete(option.value)
              return
            }
            setPending(true)
            try {
              await stash.remove(option.value)
              setToDelete(undefined)
            } catch (error) {
              report(error)
            } finally {
              setPending(false)
            }
          },
        },
      ]}
    />
  )
}
