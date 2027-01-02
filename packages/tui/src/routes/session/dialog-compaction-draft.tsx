/** @jsxImportSource @opentui/solid */
import { TextAttributes } from "@opentui/core"
import { useTheme } from "../../context/theme"
import { useDialog } from "../../ui/dialog"

/** Read-only inspection of a draft already revalidated against its receipt. */
export function DialogCompactionDraft(props: { text: string; excerpt: boolean }) {
  const { theme } = useTheme()
  const dialog = useDialog()
  return (
    <box paddingLeft={2} paddingRight={2} paddingBottom={1} gap={1}>
      <box flexDirection="row" justifyContent="space-between">
        <text fg={theme.text} attributes={TextAttributes.BOLD}>
          {props.excerpt ? "Incomplete draft (excerpt)" : "Incomplete draft"}
        </text>
        <text fg={theme.textMuted} onMouseUp={() => dialog.clear()}>esc</text>
      </box>
      <scrollbox height={20} focused>
        <text fg={theme.text}>{props.text}</text>
      </scrollbox>
      <text fg={theme.textMuted}>Use /copy-compact-draft to copy while the draft is available.</text>
    </box>
  )
}
