/** @jsxImportSource @opentui/solid */
import { createMemo, Show } from "solid-js"
import { Spinner } from "../../component/spinner"
import { useTheme } from "../../context/theme"
import { SplitBorder } from "../../ui/border"
import { Locale } from "../../util/locale"
import {
  compactionCauseMessage,
  compactionPendingMessage,
  compactionStateLabel,
  type CompactionRow,
} from "../../util/compaction"

/** The id of the line in the transcript, so the route and the tests find it. */
export function compactionDOMID(id: string) {
  return `compaction_${id.replace(/[^a-zA-Z0-9_-]/g, "_")}`
}

/**
 * The line of a compaction in the transcript.
 *
 * The line shows the state of the operation and, when there is one, its
 * summary. A run shows the partial summary the provider wrote so far and
 * names it as partial. A terminal line keeps no partial text: the outcome
 * replaces the draft.
 */
export function CompactionLine(props: { row: CompactionRow }) {
  const { theme } = useTheme()

  const state = createMemo(() => props.row.state)
  const running = createMemo(() => state() === "running")
  const accent = createMemo(() => {
    if (state() === "failed") return theme.error
    if (state() === "completed") return theme.textMuted
    return theme.warning
  })
  const detail = createMemo(() => {
    if (state() === "completed") return props.row.summary
    if (state() === "running") return props.row.draft
    if (state() === "failed" || state() === "cancelled")
      return props.row.cause ? compactionCauseMessage(props.row.cause) : undefined
    if (state() === "pending") return compactionPendingMessage(props.row.retryable === true)
    return "The request was sent. The authority has not admitted it yet."
  })

  return (
    <box
      id={compactionDOMID(props.row.id)}
      marginTop={1}
      flexShrink={0}
      border={["left"]}
      borderColor={accent()}
      customBorderChars={SplitBorder.customBorderChars}
    >
      <box paddingLeft={2} paddingTop={1} paddingBottom={1} flexDirection="column">
        <box flexDirection="row" gap={1}>
          <Show when={running()}>
            <Spinner color={accent()} />
          </Show>
          <text fg={accent()}>{compactionStateLabel(state())}</text>
          <text fg={theme.textMuted}>· {props.row.reason}</text>
          <Show when={running() && props.row.draft}>
            <text fg={theme.textMuted}>· partial</text>
          </Show>
          <text fg={theme.textMuted}>· {Locale.todayTimeOrDateTime(props.row.time.created)}</text>
        </box>
        <Show when={detail()}>
          <text fg={state() === "completed" ? theme.text : theme.textMuted} marginTop={1}>
            {detail()}
          </text>
        </Show>
        <Show when={props.row.state === "failed" && props.row.draftAvailable}>
          <text fg={theme.textMuted}>Incomplete draft available: use /compact-draft or /copy-compact-draft.</text>
        </Show>
      </box>
    </box>
  )
}
