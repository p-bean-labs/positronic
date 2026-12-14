import {
  BoxRenderable,
  RGBA,
  TextareaRenderable,
  MouseEvent,
  PasteEvent,
  decodePasteBytes,
  type KeyEvent,
  type Renderable,
} from "@opentui/core"
import type { CommandContext } from "@opentui/keymap"
import { createEffect, createMemo, onMount, createSignal, onCleanup, on, Show, Switch, Match } from "solid-js"
import { registerOpencodeSpinner } from "../register-spinner"
import path from "path"
import { fileURLToPath } from "url"
import { useLocal } from "../../context/local"
import { Flag } from "@opencode-ai/core/flag/flag"
import { tint, useTheme } from "../../context/theme"
import { EmptyBorder, SplitBorder } from "../../ui/border"
import { useTuiPaths, useTuiTerminalEnvironment } from "../../context/runtime"
import { useClipboard } from "../../context/clipboard"
import { Spinner } from "../spinner"
import { useSDK } from "../../context/sdk"
import { useRoute } from "../../context/route"
import { useProject } from "../../context/project"
import { useSync } from "../../context/sync"
import { useData } from "../../context/data"
import { useEvent } from "../../context/event"
import { editorSelectionKey, useEditorContext, type EditorSelection } from "../../context/editor"
import { normalizePromptContent, openEditor } from "../../editor"
import { useExit } from "../../context/exit"
import { promptOffsetWidth } from "../../prompt/display"
import { createStore, produce, unwrap } from "solid-js/store"
import { createHistoryNavigation, usePromptHistory, type PromptInfo } from "../../prompt/history"
import { computePromptTraits } from "../../prompt/traits"
import { createPromptAdmission } from "../../prompt/admission"
import { expandSelectedPastedText, expandTrackedPastedText, pastedTextPart, preparePromptPayload, reconcilePromptParts, restoreEditedMentions, trackedPastedTextRanges } from "../../prompt/part"
import { parseProjectClose, parseProjectOpen, parseSlashCommandInput } from "./commands"
import { usePlacement } from "../../context/placement"
import { usePromptStash, type StashEntry } from "../../prompt/stash"
import { usePromptDraft } from "../../prompt/draft"
import { DialogStash } from "../dialog-stash"
import { type AutocompleteRef, Autocomplete } from "./autocomplete"
import { useRenderer, useTerminalDimensions, type JSX } from "@opentui/solid"
import type { AssistantMessage, FilePart, UserMessage } from "@opencode-ai/sdk/v2"
import { Locale } from "../../util/locale"
import { errorMessage } from "../../util/error"
import { formatDuration } from "../../util/format"
import { createColors, createFrames } from "../../ui/spinner"
import { useDialog } from "../../ui/dialog"
import { DialogProvider as DialogProviderConnect } from "../dialog-provider"
import { DialogAlert } from "../../ui/dialog-alert"
import { useToast } from "../../ui/toast"
import { useKV } from "../../context/kv"
import { createFadeIn } from "../../util/signal"
import { DialogSkill } from "../dialog-skill"
import { DialogWorkspaceUnavailable } from "../dialog-workspace-unavailable"
import {
  OPENCODE_BASE_MODE,
  matchCommandSlash,
  useCommandSlashes,
  useBindings,
  useCommandShortcut,
  useLeaderActive,
  useOpencodeKeymap,
} from "../../keymap"
import { useTuiConfig } from "../../config"
import { usePromptWorkspace } from "./workspace"
import { usePromptMove } from "./move"
import { readLocalAttachment } from "./local-attachment"
import { useLocation } from "../../context/location"
import { useHomeSessionDestination } from "../../routes/home/session-destination"
import { ModelV2 } from "@opencode-ai/core/model"

registerOpencodeSpinner()

function createPromptMessageID() {
  return `msg_${crypto.randomUUID().replaceAll("-", "")}`
}

export type PromptProps = {
  interruptArmed?: boolean
  sessionID?: string
  visible?: boolean
  disabled?: boolean
  onSubmit?: () => void
  ref?: (ref: PromptRef | undefined) => void
  hint?: JSX.Element
  right?: JSX.Element
  showPlaceholder?: boolean
  placeholders?: {
    normal?: string[]
    shell?: string[]
  }
}

function pastedFilepath(value: string, platform: string) {
  const raw = value.replace(/^['"]+|['"]+$/g, "")
  if (raw.startsWith("file://")) {
    try {
      return fileURLToPath(raw)
    } catch {}
  }
  if (platform === "win32") return raw
  return raw.replace(/\\(.)/g, "$1")
}

export type PromptRef = {
  focused: boolean
  autocompleteVisible?: boolean
  current: PromptInfo
  set(prompt: PromptInfo): void
  reset(): void
  blur(): void
  focus(): void
  submit(): void
}

const money = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
})

const DRAFT_RETENTION_MIN_CHARS = 20

function randomIndex(count: number) {
  if (count <= 0) return 0
  return Math.floor(Math.random() * count)
}

function fadeColor(color: RGBA, alpha: number) {
  return RGBA.fromValues(color.r, color.g, color.b, color.a * alpha)
}

function hasEditorRangeSelection(selection: EditorSelection["ranges"][number]) {
  return (
    selection.selection.start.line !== selection.selection.end.line ||
    selection.selection.start.character !== selection.selection.end.character
  )
}

function getEditorRangeLabel(selection: EditorSelection["ranges"][number]) {
  if (!hasEditorRangeSelection(selection)) return
  if (selection.selection.start.line === selection.selection.end.line) return `#${selection.selection.start.line}`
  return `#${selection.selection.start.line}-${selection.selection.end.line}`
}

function formatEditorContext(selection: EditorSelection) {
  const selected = selection.ranges.filter(hasEditorRangeSelection)
  if (selected.length === 0)
    return `<system-reminder>Note: The user opened the file "${selection.filePath}". This may or may not be relevant to the current task.</system-reminder>\n`

  const ranges = selected.map((range, index) => {
    const prefix = selected.length > 1 ? `Selection ${index + 1}: ` : ""
    return `Note: The user selected ${prefix}${getEditorRangeLabel(range)} from "${selection.filePath}". \`\`\`${range.text}\`\`\`\n\n`
  })

  return `<system-reminder>${ranges.join("\n")} This may or may not be relevant to the current task.</system-reminder>\n`
}

let stashed: { sessionID?: string; prompt: PromptInfo; cursor: number; mode: "normal" | "shell" } | undefined

export function Prompt(props: PromptProps) {
  let input: TextareaRenderable
  let anchor: BoxRenderable
  const [inputTarget, setInputTarget] = createSignal<TextareaRenderable | undefined>()

  const commandSlashes = useCommandSlashes()
  const leader = useLeaderActive()
  const local = useLocal()
  const paths = useTuiPaths()
  const location = useLocation()
  const terminalEnvironment = useTuiTerminalEnvironment()
  const clipboard = useClipboard()
  const sdk = useSDK()
  const placement = usePlacement()
  const editor = useEditorContext()
  const route = useRoute()
  const project = useProject()
  const sync = useSync()
  const data = useData()
  const tuiConfig = useTuiConfig()
  const dialog = useDialog()
  const toast = useToast()
  const status = createMemo(() => sync.data.session_status?.[props.sessionID ?? ""] ?? { type: "idle" })
  const history = usePromptHistory()
  const historyNavigation = createHistoryNavigation(history.entries)
  const promptAdmission = createPromptAdmission<ReturnType<typeof preparePromptPayload>, PromptInfo>()
  const stash = usePromptStash()
  const drafts = usePromptDraft()
  const keymap = useOpencodeKeymap()
  const agentShortcut = useCommandShortcut("agent.cycle")
  const paletteShortcut = useCommandShortcut("command.palette.show")
  const renderer = useRenderer()
  const exit = useExit()
  const dimensions = useTerminalDimensions()
  const { theme, syntax } = useTheme()
  const kv = useKV()
  const animationsEnabled = createMemo(() => kv.get("animations_enabled", true))
  const list = createMemo(() => props.placeholders?.normal ?? [])
  const shell = createMemo(() => props.placeholders?.shell ?? [])
  const fileContextEnabled = createMemo(() => kv.get("file_context_enabled", true))
  const [dismissedEditorSelectionKey, setDismissedEditorSelectionKey] = createSignal<string>()
  const editorContext = createMemo(() => {
    const selection = fileContextEnabled() ? editor.selection() : undefined
    if (!selection) return
    return editorSelectionKey(selection) === dismissedEditorSelectionKey() ? undefined : selection
  })
  const editorPath = createMemo(() => editorContext()?.filePath)
  const editorSelectionLabel = createMemo(() => {
    const ranges = editorContext()?.ranges
    if (!ranges) return
    const first = ranges.find(hasEditorRangeSelection) ?? ranges[0]
    if (!first) return
    return [getEditorRangeLabel(first), ranges.length > 1 ? `+${ranges.length - 1}` : undefined]
      .filter(Boolean)
      .join(" ")
  })
  const editorFileLabel = createMemo(() => {
    const value = editorPath()
    if (!value) return
    const filename = path.basename(value)
    const file = /^index\.[^./]+$/.test(filename)
      ? [path.basename(path.dirname(value)), filename].filter(Boolean).join("/")
      : filename
    return `${file.split(path.sep).join("/")}${editorSelectionLabel() ?? ""}`
  })
  const editorFileLabelDisplay = createMemo(() => {
    const file = editorFileLabel()
    if (!file) return
    return Locale.truncateMiddle(file, Math.max(12, Math.min(48, Math.floor(dimensions().width / 3))))
  })
  const editorContextLabelState = createMemo(() => editor.labelState())
  const [auto, setAuto] = createSignal<AutocompleteRef>()
  const workspace = usePromptWorkspace(props.sessionID)
  const move = usePromptMove({ projectID: project.project, sessionID: () => props.sessionID })
  const homeDestination = useHomeSessionDestination()
  createEffect(() => {
    if (props.sessionID) return
    const selected = workspace.selection()
    homeDestination?.setWorkspaceID(selected?.type === "existing" ? selected.workspaceID : undefined)
  })
  const [cursorVersion, setCursorVersion] = createSignal(0)
  const currentProviderLabel = createMemo(() => local.model.parsed().provider)
  const hasRightContent = createMemo(() => Boolean(props.right))

  function promptModelWarning() {
    toast.show({
      variant: "warning",
      message: "Connect a provider to send prompts",
      duration: 3000,
    })
    if (sync.data.provider.length === 0) {
      dialog.replace(() => <DialogProviderConnect />)
    }
  }

  function dismissEditorContext() {
    setDismissedEditorSelectionKey(editorSelectionKey(editorContext()))
    editor.clearSelection()
  }
  const fileStyleId = syntax().getStyleId("extmark.file")!
  const agentStyleId = syntax().getStyleId("extmark.agent")!
  const pasteStyleId = syntax().getStyleId("extmark.paste")!
  let promptPartTypeId = 0
  const removedParts = new Map<number, PromptInfo["parts"][number]>()
  const event = useEvent()
  let lastSelectionFailure: string | undefined
  onCleanup(event.on("session.next.preparation.failed", (evt) => {
    const failure = evt.properties
    if (failure.sessionID !== props.sessionID || failure.messageID === lastSelectionFailure) return
    if (failure.code !== "model-unavailable" && failure.code !== "variant-unavailable" && failure.code !== "unsupported-api") return
    lastSelectionFailure = failure.messageID
    toast.show({ variant: "warning", message: failure.message })
  }))

  event.on("tui.prompt.append", (evt, { workspace }) => {
    if (workspace !== project.workspace.current()) return
    if (!input || input.isDestroyed) return
    input.insertText(evt.properties.text)
    setTimeout(() => {
      // setTimeout is a workaround and needs to be addressed properly
      if (!input || input.isDestroyed) return
      input.gotoBufferEnd()
      renderer.requestRender()
    }, 0)
  })

  createEffect(() => {
    if (!input || input.isDestroyed) return
    if (props.disabled) input.cursorColor = theme.backgroundElement
    if (!props.disabled) input.cursorColor = theme.text
    if (tuiConfig.cursor) input.cursorStyle = tuiConfig.cursor
  })

  const lastUserMessage = createMemo(() => {
    if (!props.sessionID) return undefined
    const messages = sync.data.message[props.sessionID]
    if (!messages) return undefined
    return messages.findLast((m): m is UserMessage => m.role === "user")
  })

  const usage = createMemo(() => {
    if (!props.sessionID) return
    const session = sync.session.get(props.sessionID)
    const msg = sync.data.message[props.sessionID] ?? []
    const last = msg.findLast((item): item is AssistantMessage => item.role === "assistant" && item.tokens.output > 0)
    if (!last) return

    const tokens =
      last.tokens.input + last.tokens.output + last.tokens.reasoning + last.tokens.cache.read + last.tokens.cache.write
    if (tokens <= 0) return

    const model = sync.data.provider.find((item) => item.id === last.providerID)?.models[last.modelID]
    const pct = model?.limit.context ? `${Math.round((tokens / model.limit.context) * 100)}%` : undefined
    const cost = session?.cost ?? 0
    return {
      context: pct ? `${Locale.number(tokens)} (${pct})` : Locale.number(tokens),
      cost: cost > 0 ? money.format(cost) : undefined,
    }
  })

  const [store, setStore] = createStore<{
    prompt: PromptInfo
    mode: "normal" | "shell"
    extmarkToPartIndex: Map<number, number>
    placeholder: number
  }>({
    placeholder: randomIndex(list().length),
    prompt: {
      input: "",
      parts: [],
    },
    mode: "normal",
    extmarkToPartIndex: new Map(),
  })

  onMount(() => {
    if (!props.sessionID || sync.session.unavailable(props.sessionID)) return
    const saved = drafts.get(props.sessionID)
    if (!saved || !input || input.isDestroyed) return
    const draft = structuredClone(unwrap(saved))
    setStore("prompt", draft.prompt)
    setStore("mode", draft.mode)
    input.setText(draft.prompt.input)
    restoreExtmarksFromParts(draft.prompt.parts)
    input.cursorOffset = draft.cursor
  })

  onCleanup(() => {
    if (!props.sessionID) return
    if (sync.session.unavailable(props.sessionID)) {
      drafts.invalidate(props.sessionID)
      return
    }
    drafts.save(props.sessionID, {
      prompt: { ...structuredClone(unwrap(store.prompt)), input: input?.plainText ?? store.prompt.input },
      mode: store.mode,
      cursor: input?.cursorOffset ?? 0,
    })
  })

  createEffect(
    on(
      () => [props.sessionID, location()?.directory, location()?.workspaceID] as const,
      () => {
        historyNavigation.reset()
        removedParts.clear()
        setStore("placeholder", randomIndex(list().length))
      },
      { defer: true },
    ),
  )

  const promptCommands = createMemo(() =>
    [
      {
        title: "Clear prompt",
        name: "prompt.clear",
        category: "Prompt",
        hidden: true,
        run: () => {
          clearPrompt()
          dialog.clear()
        },
      },
      {
        title: "Submit prompt",
        name: "prompt.submit",
        category: "Prompt",
        hidden: true,
        run: async () => {
          if (!input.focused) return
          const handled = await submit()
          if (!handled) return

          dialog.clear()
        },
      },
      {
        title: "Remove editor context",
        name: "prompt.editor_context.clear",
        category: "Prompt",
        enabled: Boolean(editorContext()),
        run: () => {
          dismissEditorContext()
          dialog.clear()
        },
      },
      {
        title: "Paste",
        name: "prompt.paste",
        category: "Prompt",
        hidden: true,
        run: async (ctx: CommandContext<Renderable, KeyEvent>) => {
          ctx.event.preventDefault()
          ctx.event.stopPropagation()
          const content = await clipboard.read?.()
          if (content?.mime.startsWith("image/")) {
            await pasteAttachment({
              filename: "clipboard",
              mime: content.mime,
              content: content.data,
            })
            return
          }
          if (content?.mime === "text/plain") {
            await pasteInputText(content.data)
          }
        },
      },
      {
        title: "Open editor",
        category: "Session",
        name: "prompt.editor",
        slashName: "editor",
        run: async () => {
          dialog.clear()

          // replace summarized text parts with the actual text
          const text = expandTrackedPastedText(store.prompt.input, trackedPastedTextRanges(store.prompt.parts, store.prompt.input))

          const nonTextParts = structuredClone(unwrap(store.prompt.parts)).filter((p) => p.type !== "text")

          const value = text
          const result = await openEditor({
            renderer,
            value,
            cwd:
              (project.instance.path().worktree === "/" ? undefined : project.instance.path().worktree) ||
              project.instance.directory() ||
              paths.cwd,
          })
          if (result._tag === "read-error") toast.show({ message: result.message, variant: "error" })
          if (result._tag !== "ok") return
          const content = result.value
          const normalized = normalizePromptContent(content)

          input.setText(normalized)

          const updatedNonTextParts = restoreEditedMentions(normalized, nonTextParts)

          setStore("prompt", {
            input: normalized,
            // keep only the non-text parts because the text parts were
            // already expanded inline
            parts: updatedNonTextParts,
          })
          restoreExtmarksFromParts(updatedNonTextParts)
          input.cursorOffset = promptOffsetWidth(normalized)
        },
      },
      {
        title: "Skills",
        name: "prompt.skills",
        category: "Prompt",
        slashName: "skills",
        run: () => {
          dialog.replace(() => (
            <DialogSkill
              onSelect={(skill) => {
                input.setText(`/${skill} `)
                setStore("prompt", {
                  input: `/${skill} `,
                  parts: [],
                })
                input.gotoBufferEnd()
              }}
            />
          ))
        },
      },
      {
        title: "Warp",
        desc: "Change the workspace for the session",
        name: "workspace.set",
        category: "Session",
        enabled: Flag.OPENCODE_EXPERIMENTAL_WORKSPACES,
        slashName: "warp",
        run: () => {
          workspace.open()
        },
      },
      {
        title: "Move session",
        desc: "Move to another project dir",
        name: "session.move",
        category: "Session",
        slashName: "move",
        run: () => {
          move.open()
        },
      },
    ].map((entry) => ({
      namespace: "palette",
      ...entry,
    })),
  )

  useBindings(() => ({
    commands: promptCommands(),
  }))

  useBindings(() => ({
    mode: OPENCODE_BASE_MODE,
    bindings: tuiConfig.keybinds.gather("prompt.palette", [
      "prompt.submit",
      "prompt.editor",
      "prompt.editor_context.clear",
      "prompt.stash",
      "prompt.stash.pop",
      "prompt.stash.list",
      "prompt.skills",
      "workspace.set",
      "session.move",
    ]),
  }))

  const ref: PromptRef = {
    get autocompleteVisible() {
      return !!auto()?.visible
    },
    get focused() {
      return input.focused
    },
    get current() {
      return store.prompt
    },
    focus() {
      input.focus()
    },
    blur() {
      input.blur()
    },
    set(prompt) {
      input.setText(prompt.input)
      setStore("prompt", prompt)
      restoreExtmarksFromParts(prompt.parts)
      input.gotoBufferEnd()
    },
    reset() {
      historyNavigation.reset()
      removedParts.clear()
      input.clear()
      input.extmarks.clear()
      setStore("prompt", {
        input: "",
        parts: [],
      })
      setStore("extmarkToPartIndex", new Map())
    },
    submit() {
      void submit()
    },
  }

  onMount(() => {
    const saved = stashed?.sessionID === props.sessionID ? stashed : undefined
    stashed = undefined
    if (store.prompt.input) return
    if (saved && saved.prompt.input) {
      setStore("mode", saved.mode)
      input.setText(saved.prompt.input)
      setStore("prompt", saved.prompt)
      restoreExtmarksFromParts(saved.prompt.parts)
      input.cursorOffset = saved.cursor
    }
  })

  onCleanup(() => {
    if (store.prompt.input) {
      stashed = {
        sessionID: props.sessionID,
        prompt: structuredClone(unwrap(store.prompt)),
        cursor: input.cursorOffset,
        mode: store.mode,
      }
    }
    setInputTarget(undefined)
    props.ref?.(undefined)
  })

  createEffect(() => {
    if (!input || input.isDestroyed) return
    if (props.visible === false || dialog.stack.length > 0) {
      if (input.focused) input.blur()
      return
    }

    // Slot/plugin updates can remount the background prompt while a dialog is open.
    // Keep focus with the dialog and let the prompt reclaim it after the dialog closes.
    if (!input.focused) input.focus()
  })

  createEffect(() => {
    if (!input || input.isDestroyed) return
    input.traits = {
      ...input.traits,
      ...computePromptTraits({
        mode: store.mode,
        autocompleteVisible: !!auto()?.visible,
      }),
    }
  })

  function restoreExtmarksFromParts(parts: PromptInfo["parts"]) {
    input.extmarks.clear()
    removedParts.clear()
    setStore("extmarkToPartIndex", new Map())

    parts.forEach((part, partIndex) => {
      let start = 0
      let end = 0
      let virtualText = ""
      let styleId: number | undefined

      if (part.type === "file" && part.source?.text) {
        start = part.source.text.start
        end = part.source.text.end
        virtualText = part.source.text.value
        styleId = fileStyleId
      } else if (part.type === "agent" && part.source) {
        start = part.source.start
        end = part.source.end
        virtualText = part.source.value
        styleId = agentStyleId
      } else if (part.type === "text" && part.source?.text) {
        start = part.source.text.start
        end = part.source.text.end
        virtualText = part.source.text.value
        styleId = pasteStyleId
      }

      if (virtualText) {
        const extmarkId = input.extmarks.create({
          start,
          end,
          virtual: true,
          styleId,
          typeId: promptPartTypeId,
        })
        setStore("extmarkToPartIndex", (map: Map<number, number>) => {
          const newMap = new Map(map)
          newMap.set(extmarkId, partIndex)
          return newMap
        })
      }
    })
  }

  function syncExtmarksWithPromptParts() {
    const allExtmarks = input.extmarks.getAllForTypeId(promptPartTypeId)
    const result = reconcilePromptParts(
      structuredClone(unwrap(store.prompt.parts)),
      store.extmarkToPartIndex,
      removedParts,
      allExtmarks,
    )
    setStore("prompt", "parts", result.parts)
    setStore("extmarkToPartIndex", result.indexes)
  }

  const [stashBusy, setStashBusy] = createSignal(false)

  async function stashAction(action: "save" | (() => Promise<StashEntry | undefined>)) {
    if (stashBusy()) return false
    const target = input
    if (!target || target.isDestroyed) return false
    // The shortcut can run before the renderer delivers onContentChange.
    if (action === "save" && target.plainText !== store.prompt.input) {
      setStore("prompt", "input", target.plainText)
      syncExtmarksWithPromptParts()
    }
    const sessionID = props.sessionID
    const prompt = structuredClone(unwrap(store.prompt))
    const current = () => !target.isDestroyed && target === input && props.sessionID === sessionID &&
      target.plainText === prompt.input && JSON.stringify(store.prompt) === JSON.stringify(prompt)
    setStashBusy(true)
    try {
      if (action === "save") {
        if (!prompt.input) return false
        await stash.push({ input: prompt.input, parts: prompt.parts })
        if (current()) {
          input.extmarks.clear()
          input.clear()
          setStore("prompt", { input: "", parts: [] })
          setStore("extmarkToPartIndex", new Map())
        }
        return true
      }
      const entry = await action()
      if (!entry) {
        toast.show({ message: "Stash entry is no longer available", variant: "info" })
        return false
      }
      if (!current()) {
        await stash.push(entry)
        return false
      }
      input.setText(entry.input)
      setStore("prompt", { input: entry.input, parts: entry.parts })
      restoreExtmarksFromParts(entry.parts)
      input.gotoBufferEnd()
      return true
    } catch (error) {
      toast.show({ title: "Unable to update stash", message: errorMessage(error), variant: "error" })
      return false
    } finally {
      setStashBusy(false)
    }
  }

  const stashCommands = createMemo(() =>
    [
      {
        title: "Stash prompt",
        name: "prompt.stash",
        category: "Prompt",
        enabled: !!store.prompt.input && !stashBusy(),
        run: async () => {
          if (await stashAction("save")) dialog.clear()
        },
      },
      {
        title: "Stash pop",
        name: "prompt.stash.pop",
        category: "Prompt",
        enabled: !stashBusy(),
        run: async () => {
          if (await stashAction(stash.pop)) dialog.clear()
        },
      },
      {
        title: "Stash list",
        name: "prompt.stash.list",
        category: "Prompt",
        enabled: !stashBusy(),
        run: () => dialog.replace(() => <DialogStash onSelect={(key) => stashAction(() => stash.remove(key))} />),
      },
    ].map((entry) => ({
      namespace: "palette",
      ...entry,
    })),
  )

  useBindings(() => ({
    commands: stashCommands(),
  }))

  useBindings(() => {
    return {
      target: inputTarget,
      enabled: inputTarget() !== undefined && !props.disabled,
      bindings: tuiConfig.keybinds.get("prompt.paste"),
    }
  })

  useBindings(() => {
    return {
      target: inputTarget,
      enabled: inputTarget() !== undefined && !props.disabled && store.prompt.input !== "",
      bindings: tuiConfig.keybinds.get("prompt.clear"),
    }
  })

  useBindings(() => {
    return {
      target: inputTarget,
      enabled: (() => {
        cursorVersion()
        return (
          inputTarget() !== undefined &&
          !props.disabled &&
          store.mode === "normal" &&
          !auto()?.visible &&
          input?.visualCursor.offset === 0
        )
      })(),
      bindings: [
        {
          key: "!",
          desc: "Shell mode",
          group: "Prompt",
          cmd: () => {
            setStore("placeholder", randomIndex(shell().length))
            setStore("mode", "shell")
          },
        },
      ],
    }
  })

  useBindings(() => {
    return {
      target: inputTarget,
      enabled: inputTarget() !== undefined && store.mode === "shell" && status().type === "idle",
      bindings: [{ key: "escape", desc: "Exit shell mode", group: "Prompt", cmd: () => setStore("mode", "normal") }],
    }
  })

  useBindings(() => {
    return {
      target: inputTarget,
      enabled: (() => {
        cursorVersion()
        return inputTarget() !== undefined && store.mode === "shell" && input?.visualCursor.offset === 0
      })(),
      bindings: [{ key: "backspace", desc: "Exit shell mode", group: "Prompt", cmd: () => setStore("mode", "normal") }],
    }
  })

  useBindings(() => {
    return {
      target: inputTarget,
      enabled: (() => {
        cursorVersion()
        return inputTarget() !== undefined && !props.disabled && !auto()?.visible && input !== undefined
      })(),
      commands: [
        {
          name: "prompt.history.previous",
          title: "Previous prompt history",
          category: "Prompt",
          run() {
            if (input.cursorOffset !== 0) {
              if (input.scrollY + input.visualCursor.visualRow === 0) input.cursorOffset = 0
              return false
            }

            const item = historyNavigation.move(-1, {
              prompt: { ...structuredClone(unwrap(store.prompt)), input: input.plainText, mode: store.mode },
              cursor: input.cursorOffset,
            })
            if (!item) return false
            input.setText(item.prompt.input)
            setStore("prompt", item.prompt)
            setStore("mode", item.prompt.mode ?? "normal")
            restoreExtmarksFromParts(item.prompt.parts)
            input.cursorOffset = item.cursor
          },
        },
      ],
      bindings: tuiConfig.keybinds.get("prompt.history.previous"),
    }
  })

  useBindings(() => {
    return {
      target: inputTarget,
      enabled: (() => {
        cursorVersion()
        return inputTarget() !== undefined && !props.disabled && !auto()?.visible && input !== undefined
      })(),
      commands: [
        {
          name: "prompt.history.next",
          title: "Next prompt history",
          category: "Prompt",
          run() {
            if (input.cursorOffset !== input.plainText.length) {
              if (
                input.scrollY + input.visualCursor.visualRow ===
                Math.max(0, input.editorView.getTotalVirtualLineCount() - 1)
              )
                input.cursorOffset = input.plainText.length
              return false
            }

            const item = historyNavigation.move(1, {
              prompt: { ...structuredClone(unwrap(store.prompt)), input: input.plainText, mode: store.mode },
              cursor: input.cursorOffset,
            })
            if (!item) return false
            input.setText(item.prompt.input)
            setStore("prompt", item.prompt)
            setStore("mode", item.prompt.mode ?? "normal")
            restoreExtmarksFromParts(item.prompt.parts)
            input.cursorOffset = item.cursor
          },
        },
      ],
      bindings: tuiConfig.keybinds.get("prompt.history.next"),
    }
  })

  let submitting = false
  async function submit() {
    // Prevent overlapping invocations (e.g. a double-pressed Enter, or the
    // input's native onSubmit racing another dispatch). Without this guard,
    // a second call slips past the empty-input check before the first call
    // clears `store.prompt.input`, then awaits its own `session.create` and
    // ultimately reads the now-empty store — sending a phantom empty prompt
    // to a freshly created session.
    if (submitting) return false
    submitting = true
    try {
      return await submitInner()
    } finally {
      submitting = false
    }
  }

  async function submitInner() {
    workspace.clearNotice()

    // IME: double-defer may fire before onContentChange flushes the last
    // composed character (e.g. Korean hangul) to the store, so read
    // plainText directly and sync before any downstream reads.
    if (input && !input.isDestroyed && input.plainText !== store.prompt.input) {
      setStore("prompt", "input", input.plainText)
      syncExtmarksWithPromptParts()
    }
    if (props.disabled) return false
    if (workspace.creating() || move.creating()) return false
    if (auto()?.visible) return false
    if (!store.prompt.input) return false
    // Opening a local tool must not require a model, create a session or send
    // the colliding legacy server command to the agent.
    const slash = store.mode === "normal" ? matchCommandSlash(commandSlashes(), store.prompt.input) : undefined
    if (slash) {
      historyNavigation.reset()
      input.extmarks.clear()
      input.clear()
      setStore("prompt", { input: "", parts: [] })
      setStore("extmarkToPartIndex", new Map())
      slash.onSelect?.()
      return true
    }
    const projectOpen = store.mode === "normal" ? parseProjectOpen(store.prompt.input) : undefined
    if (projectOpen) {
      if (!projectOpen.identifier) {
        toast.show({ message: `invalid-input: ${projectOpen.error}`, variant: "error" })
        return false
      }
      const identifier = projectOpen.identifier
      try {
        const label = await (async () => {
          if (!props.sessionID) {
            const response = await sdk.request(`/experimental/positronic/projects/${encodeURIComponent(identifier)}`)
            if (!response.ok) throw new Error(projectOpenError(response.status, response.statusText))
            const opened = (await response.json()) as { displayName?: string; projectKey: string; projectRoot: string }
            homeDestination?.setDestination({
              type: "directory",
              directory: opened.projectRoot,
              subdirectory: false,
              projectKey: opened.projectKey,
              displayName: opened.displayName,
            })
            return { message: `Opened ${opened.displayName ?? opened.projectRoot}`, variant: "success" as const }
          }
          const result = await placement.select(props.sessionID, identifier)
          const opened = result.state.projectKey ?? result.state.directory
          if (result.state.availability === "unavailable") {
            return {
              message: `Opened ${opened}; project-unavailable-after-open: the confirmed session selection cannot load its capsule`,
              variant: "warning" as const,
            }
          }
          if (result.journal.status === "journal-failure-after-open") {
            return {
              message: `Opened ${opened}; journal-failure-after-open: Journal is unavailable and the session selection was not reverted`,
              variant: "warning" as const,
            }
          }
          return { message: `Opened ${opened}`, variant: "success" as const }
        })()
        historyNavigation.reset()
        input.extmarks.clear()
        input.clear()
        setStore("prompt", { input: "", parts: [] })
        setStore("extmarkToPartIndex", new Map())
        toast.show({ message: label.message, variant: label.variant })
      } catch (error) {
        toast.show({ message: `Unable to open project: ${errorMessage(error)}`, variant: "error" })
      }
      return true
    }
    const projectClose = store.mode === "normal" ? parseProjectClose(store.prompt.input) : undefined
    if (projectClose) {
      if (projectClose.error) {
        toast.show({ message: `invalid-input: ${projectClose.error}`, variant: "error" })
        return false
      }
      try {
        if (props.sessionID) {
          await placement.close(props.sessionID)
        } else {
          homeDestination?.clear()
        }
        historyNavigation.reset()
        input.extmarks.clear()
        input.clear()
        setStore("prompt", { input: "", parts: [] })
        setStore("extmarkToPartIndex", new Map())
        toast.show({ message: "Project closed", variant: "success" })
      } catch (error) {
        toast.show({ message: `Unable to close project: ${errorMessage(error)}`, variant: "error" })
      }
      return true
    }
    const trimmed = store.prompt.input.trim()
    if (trimmed === "exit" || trimmed === "quit" || trimmed === ":q") {
      void exit()
      return true
    }
    const homeCreation = props.sessionID ? undefined : homeDestination?.capture()
    const capturedPromptInput = store.prompt.input
    const capturedPromptParts = structuredClone(unwrap(store.prompt.parts))
    const capturedMode = store.mode
    const capturedEditorSelection = editorContext()
    const capturedEditorParts =
      capturedEditorSelection && editor.labelState() === "pending"
        ? [{ type: "text" as const, text: formatEditorContext(capturedEditorSelection) }]
        : []
    const capturedCursor = input.cursorOffset
    const capturedRoute = route.data.type
    const capturedSession = props.sessionID
    const capturedLocation = location()
    const capturedWorkspace = workspace.selection()
    const capturedFingerprint = JSON.stringify({ input: capturedPromptInput, parts: capturedPromptParts, mode: capturedMode })
    const destinationCurrent = () =>
      route.data.type === capturedRoute &&
      (route.data.type !== "session" || route.data.sessionID === capturedSession) &&
      props.sessionID === capturedSession &&
      location()?.directory === capturedLocation?.directory && location()?.workspaceID === capturedLocation?.workspaceID &&
      (!homeCreation || (homeDestination?.isCurrent(homeCreation.token) && homeDestination.destination() === homeCreation.destination))
    const draftCurrent = () =>
      destinationCurrent() && !input.isDestroyed && input.plainText === capturedPromptInput &&
      input.cursorOffset === capturedCursor &&
      JSON.stringify({ input: store.prompt.input, parts: unwrap(store.prompt.parts), mode: store.mode }) === capturedFingerprint
    const selectedModel = capturedSession
      ? await local.model.refreshSession().catch((error) => {
          toast.show({ title: "Unable to verify session selection", message: errorMessage(error), variant: "error" })
          return undefined
        })
      : local.model.current()
    if (!destinationCurrent()) return false
    if (!selectedModel) {
      if (props.sessionID) {
        toast.show({ message: "Loading the session model; try sending again", variant: "info" })
        return false
      }
      void promptModelWarning()
      return false
    }

    const agent = local.agent.current()
    if (!agent) return false
    const workspaceSession = props.sessionID ? sync.session.get(props.sessionID) : undefined
    const workspaceID = workspaceSession?.workspaceID
    const workspaceStatus = workspaceID ? (project.workspace.status(workspaceID) ?? "error") : undefined
    if (props.sessionID && workspaceID && workspaceStatus !== "connected") {
      dialog.replace(() => (
        <DialogWorkspaceUnavailable
          onRestore={() => {
            workspace.open()
            return false
          }}
        />
      ))
      return false
    }

    const variant = local.model.variant.current()
    const capturedDestination = homeCreation?.destination
    const confirmedSessionID = capturedSession ?? homeDestination?.sessionID()
    let sessionID = confirmedSessionID ?? homeCreation?.sessionID
    let finishMoveProgress = false
    if (confirmedSessionID == null) {
      const workspaceID = capturedWorkspace?.type === "existing" ? capturedWorkspace.workspaceID : undefined

      const directory = await move.getDirectory(capturedPromptInput)
      if (move.pending() && !directory) return false
      finishMoveProgress = Boolean(move.progress())

      try {
        const result = await sdk.client.v2.model.list(
          { location: { directory, workspace: workspaceID } },
          { throwOnError: true },
        )
        if (
          !result.data.data.some(
            (model) =>
              model.providerID === selectedModel.providerID &&
              model.id === selectedModel.modelID &&
              model.enabled && model.status !== "deprecated" && ModelV2.supportedChatApi(model.api),
          )
        ) {
          if (finishMoveProgress) move.finishSubmit()
          toast.show({
            message: `Model ${selectedModel.providerID}/${selectedModel.modelID} is unavailable in this location`,
            variant: "warning",
          })
          return false
        }
      } catch {
        if (finishMoveProgress) move.finishSubmit()
        toast.show({ message: "Unable to load models for the selected location", variant: "error" })
        return false
      }

      if (!destinationCurrent()) {
        move.finishSubmit()
        return false
      }
      if (homeCreation && homeDestination?.isCurrent(homeCreation.token)) homeDestination.mark("creating")
      let response: Response
      try {
        response = await sdk.request("/api/session", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            id: homeCreation?.sessionID,
            exact: true,
            location: { directory, workspaceID },
            agent: agent.name,
            model: { providerID: selectedModel.providerID, id: selectedModel.modelID, variant },
          }),
        })
      } catch (error) {
        if (finishMoveProgress) move.finishSubmit()
        if (homeCreation && homeDestination?.isCurrent(homeCreation.token)) homeDestination.mark("uncertain")
        toast.show({
          message: `Creating a session failed: ${errorMessage(error)}. Retry to reconcile it.`,
          variant: "error",
        })
        return false
      }
      if (!response.ok) {
        if (finishMoveProgress) move.finishSubmit()
        if (homeCreation && homeDestination?.isCurrent(homeCreation.token)) homeDestination.mark("uncertain")

        toast.show({
          message: `Creating a session failed (${response.status}). Retry this same prompt to reconcile it.`,
          variant: "error",
        })

        return true
      }
      try {
        const created = (await response.json()) as { data?: { id?: string } }
        if (!created.data?.id || (homeCreation && created.data.id !== homeCreation.sessionID))
          throw new Error("Invalid session confirmation")
        sessionID = created.data.id
      } catch (error) {
        if (finishMoveProgress) move.finishSubmit()
        if (homeCreation && homeDestination?.isCurrent(homeCreation.token)) homeDestination.mark("uncertain")
        toast.show({ message: `Unable to confirm session creation: ${errorMessage(error)}`, variant: "error" })
        return false
      }
      if (homeCreation && homeDestination?.isCurrent(homeCreation.token)) {
        homeDestination.setSessionID(sessionID)
        homeDestination.mark("created")
      }
    }
    if (!sessionID || !destinationCurrent()) {
      move.finishSubmit()
      return false
    }
    const activeSessionID = sessionID
    if (!capturedSession) {
      const destination = capturedDestination
      if (destination?.type === "directory" && destination.projectKey) {
        try {
          await placement.select(activeSessionID, destination.projectKey)
          if (homeCreation && homeDestination?.isCurrent(homeCreation.token)) homeDestination.mark("created")
        } catch (error) {
          if (finishMoveProgress) move.finishSubmit()
          toast.show({ message: `Project selection failed: ${errorMessage(error)}`, variant: "error" })
          return false
        }
      }
    }

    let admittedDraft: PromptInfo | undefined
    const pastedTextRanges = trackedPastedTextRanges(capturedPromptParts, capturedPromptInput)
    const inputText = expandTrackedPastedText(capturedPromptInput, pastedTextRanges)

    // Filter out text parts (pasted content) since they're now expanded inline
    const nonTextParts = capturedPromptParts.filter((part) => part.type !== "text")

    // Capture mode before it gets reset
    const currentMode = capturedMode
    const editorParts = capturedEditorParts
    const serverCommand =
      currentMode !== "shell" && inputText.startsWith("/")
        ? (await sync.load.command(),
          sync.data.command.some((x) => x.name === inputText.split("\n")[0].split(" ")[0].slice(1)))
        : false

    if (!destinationCurrent()) {
      move.finishSubmit()
      return false
    }
    if (serverCommand && capturedSession && !local.model.isValid(selectedModel)) {
      toast.show({
        message: `Model ${selectedModel.providerID}/${selectedModel.modelID} is unavailable in this location`,
        variant: "warning",
      })
      return false
    }

    move.startSubmit()
    if (currentMode === "shell" || serverCommand) {
      const model = { providerID: selectedModel.providerID, modelID: selectedModel.modelID }
      const label = currentMode === "shell" ? "Shell command" : "Server command"
      try {
        const loaded = capturedLocation
          ? undefined
          : (await sdk.client.v2.session.get({ sessionID }, { throwOnError: true })).data?.data
        const source = capturedLocation ?? (loaded
          ? { directory: loaded.directory, workspaceID: loaded.workspaceID }
          : undefined)
        if (!source?.directory) throw new Error("Unable to confirm the command's location")
        if (!destinationCurrent()) {
          move.finishSubmit()
          return false
        }
        const target = { sessionID, directory: source.directory, workspace: source.workspaceID }
        const firstLineEnd = inputText.indexOf("\n")
        const [command, commandArguments] = parseSlashCommandInput(
          firstLineEnd === -1 ? inputText : inputText.slice(0, firstLineEnd),
          firstLineEnd === -1 ? "" : inputText.slice(firstLineEnd + 1),
        )
        const response = currentMode === "shell"
          ? await sdk.client.session.shell({ ...target, agent: agent.name, model, command: inputText })
          : await sdk.client.session.command({
              ...target,
              command: command.slice(1),
              arguments: commandArguments,
              agent: agent.name,
              model: `${model.providerID}/${model.modelID}`,
              variant,
              parts: nonTextParts.filter((part) => part.type === "file"),
            })
        const status = response.response.status
        if (!response.response.ok || !response.data) {
          if (status >= 400 && status < 500 && status !== 408) {
            toast.show({ message: `${label} rejected (HTTP ${status}). Draft kept.`, variant: "error" })
            move.finishSubmit()
            return false
          }
          throw new Error(`HTTP ${status}`)
        }
      } catch (error) {
        toast.show({
          message: `${label} outcome uncertain (${errorMessage(error)}). Check the session before retrying. Draft kept.`,
          variant: "error",
        })
        move.finishSubmit()
        return false
      }
      if (homeCreation && homeDestination?.isCurrent(homeCreation.token)) homeDestination.mark("delivered")
    } else {
      const payload = preparePromptPayload(capturedPromptInput, capturedPromptParts, editorParts[0]?.text)
      const fingerprint = capturedFingerprint
      let admission = promptAdmission.begin({
        sessionID,
        messageID: homeCreation?.messageID ?? createPromptMessageID(),
        payload,
        fingerprint,
        draft: { input: capturedPromptInput, parts: capturedPromptParts, mode: capturedMode },
      })
      while (true) {
        if (homeCreation && homeDestination?.isCurrent(homeCreation.token)) homeDestination.mark("admitting")
        try {
          const response = await sdk.request(`/api/session/${encodeURIComponent(admission.attempt.sessionID)}/prompt`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ id: admission.attempt.messageID, prompt: admission.attempt.payload, resume: true }),
          })
          if (!response.ok) throw new Error(`prompt admission failed (${response.status})`)
        } catch (error) {
          if (homeCreation && homeDestination?.isCurrent(homeCreation.token)) homeDestination.mark("uncertain")
          toast.show({
            title: "Failed to send prompt",
            message: `${errorMessage(error)}. Retry this same prompt to reconcile it.`,
            variant: "error",
          })
          move.finishSubmit()
          return false
        }
        promptAdmission.accept(admission.attempt)
        if (admission.matches) {
          admittedDraft = admission.attempt.draft
          break
        }
        history.append(admission.attempt.draft)
        admission = promptAdmission.begin({
          sessionID,
          messageID: createPromptMessageID(),
          payload,
          fingerprint,
          draft: { input: capturedPromptInput, parts: capturedPromptParts, mode: capturedMode },
        })
      }
      if (homeCreation && homeDestination?.isCurrent(homeCreation.token)) {
        homeDestination.mark("delivered")
        homeDestination.advanceMessage()
      }
      if (destinationCurrent() && editorParts.length > 0) editor.markSelectionSent()
    }
    history.append(admittedDraft ?? { input: capturedPromptInput, parts: capturedPromptParts, mode: currentMode })
    const draftUnchanged = draftCurrent()
    if (draftUnchanged) {
      historyNavigation.reset()
      removedParts.clear()
      input.extmarks.clear()
      setStore("prompt", { input: "", parts: [] })
      setStore("extmarkToPartIndex", new Map())
      setStore("mode", "normal")
      input.clear()
    }
    if (capturedSession && (route.data.type !== "session" || route.data.sessionID !== capturedSession)) {
      const saved = drafts.get(capturedSession)
      if (saved?.cursor === capturedCursor &&
        JSON.stringify({ input: saved.prompt.input, parts: saved.prompt.parts, mode: saved.mode }) === capturedFingerprint)
        drafts.clear(capturedSession)
    }
    if (destinationCurrent()) props.onSubmit?.()
    if (!capturedSession && draftUnchanged && destinationCurrent()) {
      if (editorParts.length > 0) editor.preserveSelectionFromNewSession()
      const navigated = route.navigate({ type: "session", sessionID })
      if (navigated && homeCreation) homeDestination?.forgetSession()
      move.finishSubmit(navigated)
      return true
    }
    move.finishSubmit()
    return true
  }

  function pasteText(text: string, virtualText: string) {
    const currentOffset = input.cursorOffset
    const extmarkStart = currentOffset
    const extmarkEnd = extmarkStart + promptOffsetWidth(virtualText)

    input.insertText(virtualText + " ")

    const extmarkId = input.extmarks.create({
      start: extmarkStart,
      end: extmarkEnd,
      virtual: true,
      styleId: pasteStyleId,
      typeId: promptPartTypeId,
    })

    setStore(
      produce((draft) => {
        const partIndex = draft.prompt.parts.length
        draft.prompt.parts.push(pastedTextPart(text, virtualText, extmarkStart, extmarkEnd))
        draft.extmarkToPartIndex.set(extmarkId, partIndex)
      }),
    )
  }

  async function pasteInputText(text: string) {
    const normalizedText = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n")
    const pastedContent = normalizedText.trim()
    const filepath = pastedFilepath(pastedContent, terminalEnvironment.platform)
    const isUrl = /^(https?):\/\//.test(filepath)
    if (!isUrl) {
      const attachment = await readLocalAttachment(filepath)
      const filename = path.basename(filepath)
      if (attachment?.type === "text") {
        pasteText(attachment.content, `[SVG: ${filename ?? "image"}]`)
        return
      }
      if (attachment?.type === "binary") {
        await pasteAttachment({
          filename,
          filepath,
          mime: attachment.mime,
          content: Buffer.from(attachment.content).toString("base64"),
        })
        return
      }
    }

    const lineCount = (pastedContent.match(/\n/g)?.length ?? 0) + 1
    if (
      (lineCount >= 3 || pastedContent.length > 150) &&
      kv.get("paste_summary_enabled", !sync.data.config.experimental?.disable_paste_summary)
    ) {
      pasteText(pastedContent, `[Pasted ~${lineCount} lines]`)
      return
    }

    input.insertText(normalizedText)

    setTimeout(() => {
      if (!input || input.isDestroyed) return
      renderer.requestRender()
    }, 0)
  }

  async function pasteAttachment(file: { filename?: string; filepath?: string; content: string; mime: string }) {
    const currentOffset = input.cursorOffset
    const extmarkStart = currentOffset
    const pdf = file.mime === "application/pdf"
    const count = store.prompt.parts.filter((x) => {
      if (x.type !== "file") return false
      if (pdf) return x.mime === "application/pdf"
      return x.mime.startsWith("image/")
    }).length
    const virtualText = pdf ? `[PDF ${count + 1}]` : `[Image ${count + 1}]`
    const extmarkEnd = extmarkStart + virtualText.length
    const textToInsert = virtualText + " "

    input.insertText(textToInsert)

    const extmarkId = input.extmarks.create({
      start: extmarkStart,
      end: extmarkEnd,
      virtual: true,
      styleId: pasteStyleId,
      typeId: promptPartTypeId,
    })

    const part: Omit<FilePart, "id" | "messageID" | "sessionID"> = {
      type: "file" as const,
      mime: file.mime,
      filename: file.filename,
      url: `data:${file.mime};base64,${file.content}`,
      source: {
        type: "file",
        path: file.filepath ?? file.filename ?? "",
        text: {
          start: extmarkStart,
          end: extmarkEnd,
          value: virtualText,
        },
      },
    }
    setStore(
      produce((draft) => {
        const partIndex = draft.prompt.parts.length
        draft.prompt.parts.push(part)
        draft.extmarkToPartIndex.set(extmarkId, partIndex)
      }),
    )
    return
  }

  function clearPrompt() {
    if (props.sessionID) drafts.clear(props.sessionID)
    historyNavigation.reset()
    removedParts.clear()
    if (store.prompt.input.trim().length >= DRAFT_RETENTION_MIN_CHARS || store.prompt.parts.length > 0) {
      history.append({
        ...store.prompt,
        mode: store.mode,
      })
    }
    input.clear()
    input.extmarks.clear()
    setStore("prompt", {
      input: "",
      parts: [],
    })
    setStore("extmarkToPartIndex", new Map())
  }

  const highlight = createMemo(() => {
    if (leader()) return theme.border
    if (store.mode === "shell") return theme.primary
    const agent = local.agent.current()
    if (!agent) return theme.border
    return local.agent.color(agent.name)
  })

  const showVariant = createMemo(() => {
    const variants = local.model.variant.list()
    if (variants.length === 0) return false
    const current = local.model.variant.current()
    return !!current
  })

  const agentMetaAlpha = createFadeIn(() => !!local.agent.current(), animationsEnabled)
  const modelMetaAlpha = createFadeIn(() => !!local.agent.current() && store.mode === "normal", animationsEnabled)
  const variantMetaAlpha = createFadeIn(
    () => !!local.agent.current() && store.mode === "normal" && showVariant(),
    animationsEnabled,
  )
  const borderHighlight = createMemo(() => tint(theme.border, highlight(), agentMetaAlpha()))

  const placeholderText = createMemo(() => {
    if (props.showPlaceholder === false) return undefined
    if (store.mode === "shell") {
      if (!shell().length) return undefined
      const example = shell()[store.placeholder % shell().length]
      return `Run a command… "${example}"`
    }
    if (!list().length) return undefined
    return `Ask anything… "${list()[store.placeholder % list().length]}"`
  })

  const spinnerDef = createMemo(() => {
    const agent =
      status().type !== "idle"
        ? (local.agent.list().find((a) => a.name === lastUserMessage()?.agent) ?? local.agent.current())
        : local.agent.current()
    const color = agent ? local.agent.color(agent.name) : theme.border
    return {
      frames: createFrames({
        color,
        style: "blocks",
        inactiveFactor: 0.6,
        // enableFading: false,
        minAlpha: 0.3,
      }),
      color: createColors({
        color,
        style: "blocks",
        inactiveFactor: 0.6,
        // enableFading: false,
        minAlpha: 0.3,
      }),
    }
  })
  const maxHeight = createMemo(() => tuiConfig.prompt?.max_height ?? Math.max(6, Math.floor(dimensions().height / 3)))
  const moveLabelWidth = createMemo(() => Math.max(12, Math.min(44, dimensions().width - 48)))

  return (
    <>
      <box ref={(r: BoxRenderable) => (anchor = r)} visible={props.visible !== false} width="100%">
        <box
          width="100%"
          border={["left"]}
          borderColor={borderHighlight()}
          customBorderChars={{
            ...SplitBorder.customBorderChars,
            bottomLeft: "╹",
          }}
        >
          <box
            paddingLeft={2}
            paddingRight={2}
            paddingTop={1}
            flexShrink={0}
            backgroundColor={theme.backgroundElement}
            flexGrow={1}
            width="100%"
          >
            <textarea
              width="100%"
              placeholder={placeholderText()}
              placeholderColor={theme.textMuted}
              textColor={leader() ? theme.textMuted : theme.text}
              focusedTextColor={leader() ? theme.textMuted : theme.text}
              minHeight={1}
              maxHeight={maxHeight()}
              onContentChange={() => {
                const value = input.plainText
                setStore("prompt", "input", value)
                auto()?.onInput(value)
                syncExtmarksWithPromptParts()
                setCursorVersion((value) => value + 1)
              }}
              onCursorChange={() => setCursorVersion((value) => value + 1)}
              onKeyDown={(e: { preventDefault(): void }) => {
                if (props.disabled) {
                  e.preventDefault()
                  return
                }
              }}
              onSubmit={() => {
                // IME: double-defer so the last composed character (e.g. Korean
                // hangul) is flushed to plainText before we read it for submission.
                setTimeout(() => setTimeout(() => submit(), 0), 0)
              }}
              onPaste={async (event: PasteEvent) => {
                if (props.disabled) {
                  event.preventDefault()
                  return
                }

                // Normalize line endings at the boundary
                // Windows ConPTY/Terminal often sends CR-only newlines in bracketed paste
                // Replace CRLF first, then any remaining CR
                const normalizedText = decodePasteBytes(event.bytes).replace(/\r\n/g, "\n").replace(/\r/g, "\n")
                const pastedContent = normalizedText.trim()

                // Windows Terminal <1.25 can surface image-only clipboard as an
                // empty bracketed paste. Windows Terminal 1.25+ does not.
                if (!pastedContent) {
                  keymap.dispatchCommand("prompt.paste")
                  return
                }

                // Once we cross an async boundary below, the terminal may perform its
                // default paste unless we suppress it first and handle insertion ourselves.
                event.preventDefault()

                await pasteInputText(normalizedText)
              }}
              ref={(r: TextareaRenderable) => {
                input = r
                Object.assign(r, {
                  getClipboardText: (text: string) => {
                    const selection = input.getSelection()
                    if (!selection || text !== input.getSelectedText()) return text
                    return expandSelectedPastedText(input.plainText, store.prompt.parts, selection)
                  },
                })
                setInputTarget(r)
                if (promptPartTypeId === 0) {
                  promptPartTypeId = input.extmarks.registerType("prompt-part")
                }
                props.ref?.(ref)
                setTimeout(() => {
                  // setTimeout is a workaround and needs to be addressed properly
                  if (!input || input.isDestroyed) return
                  input.cursorColor = theme.text
                  if (tuiConfig.cursor) input.cursorStyle = tuiConfig.cursor
                }, 0)
              }}
              onMouseDown={(r: MouseEvent) => r.target?.focus()}
              focusedBackgroundColor={theme.backgroundElement}
              cursorColor={props.disabled ? theme.backgroundElement : theme.text}
              cursorStyle={tuiConfig.cursor}
              syntaxStyle={syntax()}
            />
            <box flexDirection="row" flexShrink={0} paddingTop={1} gap={1} justifyContent="space-between">
              <box flexDirection="row" gap={1}>
                <Show when={local.agent.current()} fallback={<box height={1} />}>
                  {(agent) => (
                    <>
                      <text fg={fadeColor(highlight(), agentMetaAlpha())}>
                        {store.mode === "shell" ? "Shell" : Locale.titlecase(agent().name)}
                      </text>
                      <Show when={store.mode === "normal" && local.permission.mode === "auto"}>
                        <text fg={fadeColor(theme.textMuted, agentMetaAlpha())}>auto</text>
                      </Show>
                      <Show when={store.mode === "normal"}>
                        <box flexDirection="row" gap={1}>
                          <text fg={fadeColor(theme.textMuted, modelMetaAlpha())}>·</text>
                          <text
                            flexShrink={0}
                            fg={fadeColor(leader() ? theme.textMuted : theme.text, modelMetaAlpha())}
                          >
                            {local.model.parsed().model}
                          </text>
                          <text fg={fadeColor(theme.textMuted, modelMetaAlpha())}>{currentProviderLabel()}</text>
                          <Show when={showVariant()}>
                            <text fg={fadeColor(theme.textMuted, variantMetaAlpha())}>·</text>
                            <text>
                              <span style={{ fg: fadeColor(theme.warning, variantMetaAlpha()), bold: true }}>
                                {local.model.variant.current()}
                              </span>
                            </text>
                          </Show>
                        </box>
                      </Show>
                    </>
                  )}
                </Show>
              </box>
              <Show when={hasRightContent()}>
                <box flexDirection="row" gap={1} alignItems="center">
                  {props.right}
                </box>
              </Show>
            </box>
          </box>
        </box>
        <box
          height={1}
          border={["left"]}
          borderColor={borderHighlight()}
          customBorderChars={{
            ...EmptyBorder,
            vertical: theme.backgroundElement.a !== 0 ? "╹" : " ",
          }}
        >
          <box
            height={1}
            border={["bottom"]}
            borderColor={theme.backgroundElement}
            customBorderChars={
              theme.backgroundElement.a !== 0
                ? {
                    ...EmptyBorder,
                    horizontal: "▀",
                  }
                : {
                    ...EmptyBorder,
                    horizontal: " ",
                  }
            }
          />
        </box>
        <box width="100%" flexDirection="row" justifyContent="space-between">
          <Switch>
            <Match when={status().type !== "idle" || props.interruptArmed}>
              <box
                flexDirection="row"
                gap={1}
                flexGrow={1}
                justifyContent={status().type === "retry" ? "space-between" : "flex-start"}
              >
                <box flexShrink={0} flexDirection="row" gap={1}>
                  <box marginLeft={1}>
                    <Show when={kv.get("animations_enabled", true)} fallback={<text fg={theme.textMuted}>[⋯]</text>}>
                      <spinner color={spinnerDef().color} frames={spinnerDef().frames} interval={40} />
                    </Show>
                  </box>
                  <box flexDirection="row" gap={1} flexShrink={0}>
                    {(() => {
                      const retry = createMemo(() => {
                        const s = status()
                        if (s.type !== "retry") return
                        return s
                      })
                      const message = createMemo(() => {
                        const r = retry()
                        if (!r) return
                        if (r.message.includes("exceeded your current quota") && r.message.includes("gemini"))
                          return "gemini is way too hot right now"
                        if (r.message.length > 80) return r.message.slice(0, 80) + "…"
                        return r.message
                      })
                      const isTruncated = createMemo(() => {
                        const r = retry()
                        if (!r) return false
                        return r.message.length > 120
                      })
                      const [seconds, setSeconds] = createSignal(0)
                      onMount(() => {
                        const timer = setInterval(() => {
                          const next = retry()?.next
                          if (next) setSeconds(Math.round((next - Date.now()) / 1000))
                        }, 1000)

                        onCleanup(() => {
                          clearInterval(timer)
                        })
                      })
                      const handleMessageClick = () => {
                        const r = retry()
                        if (!r) return
                        if (isTruncated()) {
                          void DialogAlert.show(dialog, "Retry Error", r.message)
                        }
                      }

                      const retryText = () => {
                        const r = retry()
                        if (!r) return ""
                        const baseMessage = message()
                        const truncatedHint = isTruncated() ? " (click to expand)" : ""
                        const duration = formatDuration(seconds())
                        const retryInfo = ` [retrying ${duration ? `in ${duration} ` : ""}attempt #${r.attempt}]`
                        return baseMessage + truncatedHint + retryInfo
                      }

                      return (
                        <Show when={retry()}>
                          <box onMouseUp={handleMessageClick}>
                            <text fg={theme.error}>{retryText()}</text>
                          </box>
                        </Show>
                      )
                    })()}
                  </box>
                </box>
                <text fg={props.interruptArmed ? theme.primary : theme.text}>
                  esc{" "}
                  <span style={{ fg: props.interruptArmed ? theme.primary : theme.textMuted }}>
                    {props.interruptArmed ? "again to interrupt" : "interrupt"}
                  </span>
                </text>
              </box>
            </Match>
            <Match when={workspace.notice()}>
              {(notice) => (
                <box paddingLeft={3}>
                  <text fg={theme.accent}>{notice()}</text>
                </box>
              )}
            </Match>
            <Match when={workspace.label()}>
              {(label) => (
                <box paddingLeft={3} flexDirection="row" gap={1}>
                  <Show when={workspace.creating()}>
                    <Spinner color={theme.accent} />
                  </Show>
                  <text fg={workspace.creating() ? theme.accent : theme.text}>
                    {(() => {
                      const item = label()
                      if (item.type === "new") {
                        if (workspace.creating())
                          return `Creating ${item.workspaceType}${".".repeat(workspace.creatingDots())}`
                        return (
                          <>
                            Workspace <span style={{ fg: theme.textMuted }}>(new {item.workspaceType})</span>
                          </>
                        )
                      }
                      return (
                        <>
                          Workspace <span style={{ fg: theme.textMuted }}>{item.workspaceName}</span>
                        </>
                      )
                    })()}
                  </text>
                </box>
              )}
            </Match>
            <Match when={move.progress()}>
              {(progress) => (
                <box paddingLeft={3}>
                  <Spinner color={theme.accent}>
                    {progress()}
                    <span style={{ fg: theme.textMuted }}>{".".repeat(move.creatingDots())}</span>
                  </Spinner>
                </box>
              )}
            </Match>
            <Match when={move.pendingNew()}>
              <box paddingLeft={3}>
                <text fg={theme.accent}>(new working copy)</text>
              </box>
            </Match>
            <Match when={true}>
              {props.hint ?? (
                <Show when={props.sessionID} fallback={<text />}>
                  <box marginLeft={1}>
                    <text fg={theme.textMuted}>{location()?.directory ?? paths.cwd}</text>
                  </box>
                </Show>
              )}
            </Match>
          </Switch>
          <Show when={status().type !== "retry"}>
            <box gap={2} flexDirection="row">
              <Show when={editorContextLabelState() !== "none" ? editorFileLabelDisplay() : undefined}>
                {(file) => (
                  <text fg={editorContextLabelState() === "pending" ? theme.secondary : theme.textMuted}>{file()}</text>
                )}
              </Show>
              <Switch>
                <Match when={store.mode === "normal"}>
                  <Switch>
                    <Match when={usage()}>
                      {(item) => (
                        <text fg={theme.textMuted} wrapMode="none">
                          {[item().context, item().cost].filter(Boolean).join(" · ")}
                        </text>
                      )}
                    </Match>
                    <Match when={true}>
                      <text fg={theme.text}>
                        {agentShortcut()} <span style={{ fg: theme.textMuted }}>agents</span>
                      </text>
                    </Match>
                  </Switch>
                  <text fg={theme.text}>
                    {paletteShortcut()} <span style={{ fg: theme.textMuted }}>commands</span>
                  </text>
                </Match>
                <Match when={store.mode === "shell"}>
                  <text fg={theme.text}>
                    esc <span style={{ fg: theme.textMuted }}>exit shell mode</span>
                  </text>
                </Match>
              </Switch>
            </box>
          </Show>
        </box>
      </box>
      <Autocomplete
        sessionID={props.sessionID}
        ref={(r) => {
          setAuto(() => r)
        }}
        anchor={() => anchor}
        input={() => input}
        setPrompt={(cb) => {
          setStore("prompt", produce(cb))
        }}
        setExtmark={(partIndex, extmarkId) => {
          setStore("extmarkToPartIndex", (map: Map<number, number>) => {
            const newMap = new Map(map)
            newMap.set(extmarkId, partIndex)
            return newMap
          })
        }}
        value={store.prompt.input}
        fileStyleId={fileStyleId}
        agentStyleId={agentStyleId}
        promptPartTypeId={() => promptPartTypeId}
      />
    </>
  )
}

export function projectOpenError(status: number, statusText: string): string {
  if (status === 400) return "invalid-input: informe nome, chave ou caminho absoluto"
  if (status === 401 || status === 403) return "operator-required: esta ação exige autorização do operador"
  if (status === 404) return "project-not-found: projeto não encontrado no registry"
  if (status >= 500) return `registry-unavailable: ${status} ${statusText}`
  return `${status} ${statusText}`
}
