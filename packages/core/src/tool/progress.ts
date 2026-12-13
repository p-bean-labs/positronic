import { Context, type Effect } from "effect"

export const ToolProgress = Context.Reference<((checkpoint: {
  readonly structured: Readonly<Record<string, unknown>>
  readonly content: ReadonlyArray<{ readonly type: "text"; readonly text: string }>
}) => Effect.Effect<void>) | undefined>("@opencode/v2/ToolProgress", {
  defaultValue: () => undefined,
})
