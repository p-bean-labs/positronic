import { createOpencodeClient } from "@opencode-ai/sdk/v2"
import type { GlobalEvent } from "@opencode-ai/sdk/v2"
import { Flag } from "@opencode-ai/core/flag/flag"
import { createSimpleContext } from "./helper"
import { batch, createSignal, onCleanup, onMount } from "solid-js"

export type EventSource = {
  subscribe: (handler: (event: GlobalEvent) => void) => Promise<() => void>
}

export const { use: useSDK, provider: SDKProvider } = createSimpleContext({
  name: "SDK",
  init: (props: {
    url: string
    directory?: string
    fetch?: typeof fetch
    headers?: RequestInit["headers"]
    events?: EventSource
  }) => {
    const abort = new AbortController()
    const [connection, setConnection] = createSignal<"connecting" | "connected" | "reconnecting">("connecting")
    let generation = 0
    let reading = new AbortController()

    const sdk = createOpencodeClient({
      baseUrl: props.url,
      signal: abort.signal,
      directory: props.directory,
      fetch: props.fetch,
      headers: props.headers,
    })

    const request = (path: string, init?: RequestInit) => {
      const headers = new Headers(props.headers)
      new Headers(init?.headers).forEach((value, key) => headers.set(key, value))
      const url = new URL(path, props.url)
      // Query encoding also supports directories that cannot be represented in HTTP headers.
      if (props.directory && !url.searchParams.has("directory") && !headers.has("x-opencode-directory"))
        url.searchParams.set("directory", props.directory)
      return (props.fetch ?? fetch)(url, { ...init, headers })
    }

    const handlers = new Set<(event: GlobalEvent) => void>()
    const emitter = {
      emit(_type: "event", event: GlobalEvent) {
        for (const handler of handlers) handler(event)
      },
      on(_type: "event", handler: (event: GlobalEvent) => void) {
        handlers.add(handler)
        return () => {
          handlers.delete(handler)
        }
      },
    }

    let queue: GlobalEvent[] = []
    let timer: Timer | undefined
    let last = 0
    const idleTimeout = 45_000
    const retryDelay = 1000
    const maxRetryDelay = 30000

    const flush = () => {
      clearTimeout(timer)
      timer = undefined
      if (queue.length === 0) return
      const events = queue
      queue = []
      last = Date.now()
      // Batch all event emissions so all store updates result in a single render
      batch(() => {
        for (const event of events) {
          emitter.emit("event", event)
        }
      })
    }

    const handleEvent = (event: GlobalEvent) => {
      if (abort.signal.aborted) return
      queue.push(event)
      const elapsed = Date.now() - last

      if (timer) return
      // If we just flushed recently (within 16ms), batch this with future events
      // Otherwise, process immediately to avoid latency
      if (elapsed < 16) {
        timer = setTimeout(flush, 16)
        return
      }
      flush()
    }

    let workspacesStarted = false
    function startWorkspaces() {
      if (!Flag.OPENCODE_EXPERIMENTAL_WORKSPACES || workspacesStarted) return
      workspacesStarted = true
      void sdk.sync.start(undefined, { throwOnError: true }).catch(() => {
        workspacesStarted = false
      })
    }

    async function startSSE() {
      let attempt = 0
      while (!abort.signal.aborted) {
        const ctrl = new AbortController()
        const cancel = () => ctrl.abort()
        abort.signal.addEventListener("abort", cancel, { once: true })
        let watchdog: Timer | undefined
        let connectedAt: number | undefined
        const openedAt = Date.now()
        let lastActivity = openedAt
        let failure = "EOF"
        const touch = () => {
          lastActivity = Date.now()
          clearTimeout(watchdog)
          watchdog = setTimeout(() => {
            failure = "idle timeout"
            ctrl.abort()
          }, idleTimeout)
        }
        touch()
        try {
          const events = await sdk.global.event({
            signal: ctrl.signal,
            sseMaxRetryAttempts: 0,
            onSseEvent: () => {
              if (connectedAt !== undefined) touch()
            },
            onSseError: (error) => {
              if (!ctrl.signal.aborted) failure = String(error)
            },
          })
          for await (const event of events.stream) {
            if (ctrl.signal.aborted) break
            if (connectedAt === undefined) {
              if (event.payload.type !== "server.connected") {
                failure = "missing server handshake"
                break
              }
              connectedAt = Date.now()
              touch()
              setConnection("connected")
              console.debug("TUI event stream connected", { openedAt, connectedAt, attempt })
              startWorkspaces()
            }
            handleEvent(event)
          }
        } catch (error) {
          if (!ctrl.signal.aborted) failure = String(error)
        } finally {
          clearTimeout(watchdog)
          abort.signal.removeEventListener("abort", cancel)
          ctrl.abort()
        }
        if (abort.signal.aborted) return
        flush()
        generation++
        reading.abort()
        reading = new AbortController()
        setConnection("reconnecting")
        if (connectedAt !== undefined && lastActivity - connectedAt >= retryDelay) attempt = 0
        const backoff = Math.min(retryDelay * 2 ** attempt++, maxRetryDelay)
        console.debug("TUI event stream disconnected", { openedAt, lastActivity, failure, backoff })
        await new Promise<void>((resolve) => {
          const done = () => {
            clearTimeout(retry)
            abort.signal.removeEventListener("abort", done)
            resolve()
          }
          const retry = setTimeout(done, backoff)
          abort.signal.addEventListener("abort", done, { once: true })
        })
      }
    }

    onMount(() => {
      if (!props.events) {
        void startSSE()
        return
      }
      void props.events.subscribe(handleEvent)
        .then((unsubscribe) => {
          if (abort.signal.aborted) {
            unsubscribe()
            return
          }
          abort.signal.addEventListener("abort", unsubscribe, { once: true })
          setConnection("connected")
          startWorkspaces()
        })
        .catch((error) => {
          if (abort.signal.aborted) return
          setConnection("reconnecting")
          console.debug("TUI event subscription failed", { error: String(error) })
        })
    })

    onCleanup(() => {
      abort.abort()
      reading.abort()
      clearTimeout(timer)
      queue = []
      handlers.clear()
    })

    return {
      client: sdk,
      connection,
      flushEvents: flush,
      generation: () => generation,
      readSignal: () => AbortSignal.any([reading.signal, AbortSignal.timeout(15_000)]),
      signal: abort.signal,
      request,
      directory: props.directory,
      event: emitter,
      fetch: props.fetch ?? fetch,
      url: props.url,
    }
  },
})
