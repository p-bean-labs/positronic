import { createMemo } from "solid-js"
import { useLocal } from "../context/local"
import { useSync } from "../context/sync"

export function useConnected() {
  const sync = useSync()
  const { model } = useLocal()
  return createMemo(() =>
    model.catalogReady()
      ? model.list().some((item) => item.providerID !== "opencode" || item.cost[0]?.input !== 0)
      : sync.data.provider.some(
          (provider) =>
            provider.id !== "opencode" || Object.values(provider.models).some((model) => model.cost?.input !== 0),
        ),
  )
}
