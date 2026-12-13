import { createMemo, createSignal, onCleanup } from "solid-js"
import { useLocal } from "../context/local"
import { map, pipe, sortBy, take } from "remeda"
import { DialogSelect } from "../ui/dialog-select"
import { useDialog } from "../ui/dialog"
import { createDialogProviderOptions, DialogProvider } from "./dialog-provider"
import { DialogVariant } from "./dialog-variant"
import * as fuzzysort from "fuzzysort"
import { useData } from "../context/data"
import { useTheme } from "../context/theme"

export function DialogModel(props: { providerID?: string }) {
  const local = useLocal()
  const dialog = useDialog()
  const data = useData()
  const { theme } = useTheme()
  const providerList = () => data.location.provider.list(local.model.location()) ?? []
  const [query, setQuery] = createSignal("")

  const providers = createDialogProviderOptions()
  const catalogLoaded = local.model.catalogReady
  const hasEligibleModels = () => local.model.list().length > 0
  let active = true
  onCleanup(() => { active = false })

  const showExtra = createMemo(() => catalogLoaded() && hasEligibleModels() && !props.providerID)

  const options = createMemo(() => {
    const needle = query().trim()
    const showSections = showExtra() && needle.length === 0
    const favorites = local.model.favorite().filter(local.model.isValid)
    const recents = local.model.recent()

    function toOptions(items: typeof favorites, category: string) {
      if (!showSections) return []
      return items.flatMap((item) => {
        const provider = providerList().find((provider) => provider.id === item.providerID)
        const model = local.model.list().find((model) => model.providerID === item.providerID && model.id === item.modelID)
        if (!model) return []
        return [
          {
            key: item,
            value: { providerID: item.providerID, modelID: model.id },
            title: model.name ?? item.modelID,
            description: provider?.name ?? item.providerID,
            category,
            footer: model.cost[0]?.input === 0 && item.providerID === "opencode" ? "Free" : undefined,
            onSelect: () => {
              onSelect(item.providerID, model.id)
            },
          },
        ]
      })
    }

    const favoriteOptions = toOptions(favorites, "Favorites")
    const recentOptions = toOptions(
      recents.filter(
        (item) => !favorites.some((fav) => fav.providerID === item.providerID && fav.modelID === item.modelID),
      ),
      "Recent",
    )

    const providerOptions = sortModelOptions(
      local.model.list()
        .filter((model) => !props.providerID || model.providerID === props.providerID)
        .filter((model) => !showSections || ![...favorites, ...recents].some((item) => item.providerID === model.providerID && item.modelID === model.id))
        .map((model) => ({
            value: { providerID: model.providerID, modelID: model.id },
            title: model.name,
            releaseDate: model.time.released,
            description: favorites.some((item) => item.providerID === model.providerID && item.modelID === model.id)
              ? "(Favorite)"
              : undefined,
            category: providerList().find((item) => item.id === model.providerID)?.name ?? model.providerID,
            footer: model.cost[0]?.input === 0 && model.providerID === "opencode" ? "Free" : undefined,
            onSelect() {
              onSelect(model.providerID, model.id)
            },
          })),
      props.providerID !== undefined,
    )

    const popularProviders = catalogLoaded() && !hasEligibleModels()
      ? pipe(
          providers(),
          map((option) => ({
            ...option,
            category: "Popular providers",
          })),
          take(6),
        )
      : []

    if (needle) {
      return [
        ...sortModelOptions(
          fuzzysort.go(needle, providerOptions, { keys: ["title", "category"] }).map((x) => x.obj),
          false,
        ),
        ...fuzzysort.go(needle, popularProviders, { keys: ["title"] }).map((x) => x.obj),
      ]
    }

    return [...favoriteOptions, ...recentOptions, ...providerOptions, ...popularProviders]
  })

  const provider = createMemo(() =>
    props.providerID ? providerList().find((item) => item.id === props.providerID) : null,
  )

  const title = createMemo(() => {
    const value = provider()
    if (!value) return "Select model"
    return value.name
  })

  async function onSelect(providerID: string, modelID: string) {
    if (!(await local.model.select({ providerID, modelID }, { recent: true })) || !active) return
    const list = local.model.variant.list()
    const cur = local.model.variant.selected()
    if (cur === "default" || (cur && list.includes(cur))) {
      dialog.clear()
      return
    }
    if (list.length > 0) {
      dialog.replace(() => <DialogVariant />)
      return
    }
    dialog.clear()
  }

  return (
    <DialogSelect<ReturnType<typeof options>[number]["value"]>
      options={options()}
      emptyView={
        <box paddingLeft={4} paddingRight={4} paddingTop={1}>
          <text fg={theme.textMuted}>
            {catalogLoaded() ? "No eligible models for this location" : "Loading models for this location…"}
          </text>
        </box>
      }
      actions={[
        {
          command: "model.dialog.provider",
          title: hasEligibleModels() ? "Change provider" : "Connect provider",
          onTrigger() {
            dialog.replace(() => <DialogProvider />)
          },
        },
        {
          command: "model.dialog.favorite",
          title: "Favorite",
          hidden: !hasEligibleModels(),
          onTrigger: (option) => {
            local.model.toggleFavorite(option.value as { providerID: string; modelID: string })
          },
        },
      ]}
      onFilter={setQuery}
      flat={true}
      skipFilter={true}
      title={title()}
      current={local.model.current()}
    />
  )
}

export function sortModelOptions<T extends { footer?: string; releaseDate: string | number; title: string }>(
  options: T[],
  newestFirst: boolean,
) {
  if (newestFirst) return sortBy(options, [(option) => option.releaseDate, "desc"], (option) => option.title)
  return sortBy(
    options,
    (option) => option.footer !== "Free",
    [(option) => option.releaseDate, "desc"],
    (option) => option.title,
  )
}
