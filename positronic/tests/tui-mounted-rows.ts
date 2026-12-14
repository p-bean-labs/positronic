import type { TuiPlugin, TuiPluginApi } from "@opencode-ai/plugin/tui"

type Renderable = TuiPluginApi["renderer"]["root"] | ReturnType<TuiPluginApi["renderer"]["root"]["getChildren"]>[number]
type Transcript = Renderable & {
  scrollHeight: number
  viewport: { height: number; width: number }
}

function hasMessage(node: Renderable): boolean {
  return node.id.startsWith("msg_ses_") || node.getChildren().some(hasMessage)
}

function findTranscript(node: Renderable): Transcript | undefined {
  if ("scrollHeight" in node && "viewport" in node && hasMessage(node)) return node as Transcript
  for (const child of node.getChildren()) {
    const transcript = findTranscript(child)
    if (transcript) return transcript
  }
}

const tui: TuiPlugin = async (api) => {
  const output = process.env.FIXTURE_MOUNTED_ROWS
  if (!output) return
  await Bun.write(output, "{}")
  const interval = setInterval(() => {
    const transcript = findTranscript(api.renderer.root)
    if (!transcript) return
    void Bun.write(output, JSON.stringify({
      mountedRows: transcript.scrollHeight,
      viewportRows: transcript.viewport.height,
      width: transcript.viewport.width,
    }))
  }, 200)
  api.lifecycle.onDispose(() => clearInterval(interval))
}

export default { id: "fixture.mounted-rows", tui }
