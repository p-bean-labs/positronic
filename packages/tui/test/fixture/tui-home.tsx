/** @jsxImportSource @opentui/solid */
import { testRender, useRenderer } from "@opentui/solid"
import { createDefaultOpenTuiKeymap } from "@opentui/keymap/opentui"
import { ErrorBoundary, type JSX } from "solid-js"
import { ExitProvider } from "../../src/context/exit"
import { EpilogueProvider } from "../../src/context/epilogue"
import { ClipboardProvider } from "../../src/context/clipboard"
import { OpencodeKeymapProvider, registerOpencodeKeymap, useBindings } from "../../src/keymap"
import { ArgsProvider, type Args } from "../../src/context/args"
import { KVProvider } from "../../src/context/kv"
import { ToastProvider } from "../../src/ui/toast"
import { RouteProvider, useRoute } from "../../src/context/route"
import { TuiConfigProvider } from "../../src/config"
import { createPluginRuntime, PluginRuntimeProvider, type PluginRuntime } from "../../src/plugin/runtime"
import { SDKProvider, type EventSource } from "../../src/context/sdk"
import { PlacementProvider } from "../../src/context/placement"
import { PermissionProvider } from "../../src/context/permission"
import { ProjectProvider } from "../../src/context/project"
import { SyncProvider, useSync } from "../../src/context/sync"
import { DataProvider, useData } from "../../src/context/data"
import { ThemeProvider } from "../../src/context/theme"
import { HomeSessionDestinationProvider, useHomeSessionDestination } from "../../src/routes/home/session-destination"
import { PromptDraftProvider } from "../../src/prompt/draft"
import { SessionTabsProvider } from "../../src/context/session-tabs"
import { LocalProvider, useLocal } from "../../src/context/local"
import { PromptStashProvider } from "../../src/component/prompt/stash"
import { DialogProvider, useDialog, type DialogContext } from "../../src/ui/dialog"
import { useToast, type ToastContext } from "../../src/ui/toast"
import { FrecencyProvider } from "../../src/component/prompt/frecency"
import { PromptHistoryProvider } from "../../src/component/prompt/history"
import { PromptRefProvider, usePromptRef } from "../../src/context/prompt"
import { EditorContextProvider } from "../../src/context/editor"
import { LocationProvider } from "../../src/context/location"
import { Home } from "../../src/routes/home"
import { TestTuiContexts } from "./tui-environment"
import { createTuiResolvedConfig } from "./tui-runtime"

export const APP_SOURCE = new URL("../../src/app.tsx", import.meta.url)

// Phase 4 removed the Home effect that opened the connect dialog from an empty
// catalog. `sourceHasAutoOpen` stays so a regression fails if that effect returns.
const AUTO_OPEN_CONDITION = "local.model.catalogReady() && local.model.list().length === 0"
const CONNECT_DIALOG_REPLACE = "dialog.replace(() => <DialogProviderList />)"

export async function readAppSource() {
  return await Bun.file(APP_SOURCE).text()
}

/**
 * True while packages/tui/src/app.tsx still opens the connect dialog from the
 * Home route's empty-catalog condition.
 */
export function sourceHasAutoOpen(source: string) {
  const index = source.indexOf(AUTO_OPEN_CONDITION)
  if (index === -1) return false
  return source.slice(index, index + 600).includes(CONNECT_DIALOG_REPLACE)
}

export type HomeFixtureOptions = {
  fetch: typeof fetch
  events: EventSource
  /** Element rendered when the explicit /connect command opens a dialog. */
  connectDialog: () => JSX.Element
  directory?: string
  state?: string
  args?: Args
}

export type HomeFixtureHandle = {
  app: Awaited<ReturnType<typeof testRender>>
  dialog: DialogContext
  promptRef: ReturnType<typeof usePromptRef>
  route: ReturnType<typeof useRoute>
  sync: ReturnType<typeof useSync>
  local: ReturnType<typeof useLocal>
  data: ReturnType<typeof useData>
  toast: ToastContext
  destination: NonNullable<ReturnType<typeof useHomeSessionDestination>>
  errors: unknown[]
  capture: () => Promise<string>
}

/**
 * Mounts the Home route with the production provider stack of
 * packages/tui/src/app.tsx. `App` itself is not exported. The empty-catalog
 * effect used to live there and is gone: this fixture must not open the
 * connect dialog on its own. It still registers the explicit /connect command
 * the same way the application does.
 */
export async function mountHome(options: HomeFixtureOptions): Promise<HomeFixtureHandle> {
  const errors: unknown[] = []
  let contexts!: Omit<HomeFixtureHandle, "app" | "errors" | "capture">
  let resolveReady!: () => void
  const ready = new Promise<void>((resolve) => {
    resolveReady = resolve
  })

  function Probe() {
    const dialog = useDialog()
    const promptRef = usePromptRef()
    const route = useRoute()
    const sync = useSync()
    const local = useLocal()
    const data = useData()
    const toast = useToast()
    const destination = useHomeSessionDestination()!

    // The explicit "provider.connect" command (slash name /connect) opens the
    // connect dialog on demand. App is not exported, so the fixture registers
    // the command the same way the application does. Passive catalog changes
    // do not.
    useBindings(() => ({
      commands: [
        {
          namespace: "palette",
          name: "provider.connect",
          title: "Connect provider",
          slashName: "connect",
          category: "Provider",
          run: () => dialog.replace(options.connectDialog),
        },
      ],
    }))

    contexts = { dialog, promptRef, route, sync, local, data, toast, destination }
    resolveReady()
    return <box />
  }

  function Stack() {
    const renderer = useRenderer()
    const config = createTuiResolvedConfig()
    const keymap = createDefaultOpenTuiKeymap(renderer)
    // The application registers the OpenCode mode stack and the managed input
    // layer on the keymap (packages/tui/src/app.tsx:225-229). The dialog
    // provider needs the mode stack.
    registerOpencodeKeymap(keymap, renderer, config)
    // The plugin host sets up the slot registry in the application process.
    // Without registered plugins the slot renders its built-in content, which
    // is what the Home route needs for its composer.
    const pluginRuntime: PluginRuntime = {
      ...createPluginRuntime(),
      Slot: (props) => props.children ?? null,
    }
    return (
      <ClipboardProvider>
        <OpencodeKeymapProvider keymap={keymap}>
          <ArgsProvider {...(options.args ?? {})}>
            <KVProvider>
              <ToastProvider>
                <RouteProvider>
                  <TuiConfigProvider config={config}>
                    <PluginRuntimeProvider value={pluginRuntime}>
                      <SDKProvider
                        url="http://test"
                        directory={options.directory}
                        fetch={options.fetch}
                        events={options.events}
                      >
                        <PlacementProvider>
                          <PermissionProvider>
                            <ProjectProvider>
                              <SyncProvider>
                                <DataProvider>
                                  <ThemeProvider mode="dark" source={{ discover: async () => ({}) }}>
                                    <HomeSessionDestinationProvider>
                                      <PromptDraftProvider>
                                        <SessionTabsProvider>
                                          <LocalProvider>
                                            <PromptStashProvider>
                                              <DialogProvider>
                                                <FrecencyProvider>
                                                  <PromptHistoryProvider>
                                                    <PromptRefProvider>
                                                      <EditorContextProvider>
                                                        <LocationProvider>
                                                          <Home />
                                                          <Probe />
                                                        </LocationProvider>
                                                      </EditorContextProvider>
                                                    </PromptRefProvider>
                                                  </PromptHistoryProvider>
                                                </FrecencyProvider>
                                              </DialogProvider>
                                            </PromptStashProvider>
                                          </LocalProvider>
                                        </SessionTabsProvider>
                                      </PromptDraftProvider>
                                    </HomeSessionDestinationProvider>
                                  </ThemeProvider>
                                </DataProvider>
                              </SyncProvider>
                            </ProjectProvider>
                          </PermissionProvider>
                        </PlacementProvider>
                      </SDKProvider>
                    </PluginRuntimeProvider>
                  </TuiConfigProvider>
                </RouteProvider>
              </ToastProvider>
            </KVProvider>
          </ArgsProvider>
        </OpencodeKeymapProvider>
      </ClipboardProvider>
    )
  }

  const app = await testRender(
    () => (
      <ExitProvider exit={() => {}}>
        <EpilogueProvider set={() => {}}>
          <ErrorBoundary
            fallback={(error) => {
              errors.push(error)
              resolveReady()
              return <text>tui fixture render error</text>
            }}
          >
            <TestTuiContexts paths={options.state ? { state: options.state } : undefined}>
              <Stack />
            </TestTuiContexts>
          </ErrorBoundary>
        </EpilogueProvider>
      </ExitProvider>
    ),
    { width: 120, height: 40 },
  )

  await ready

  return {
    ...contexts,
    app,
    errors,
    capture: async () => {
      await app.renderOnce()
      return app.captureCharFrame()
    },
  }
}
