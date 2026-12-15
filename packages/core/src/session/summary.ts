export * as SessionSummary from "./summary"

import { type FinishReason } from "@opencode-ai/llm"

/**
 * The structure the summarizer asks the model for.
 *
 * The prompt and the validator read the same definition. The validator
 * derives the sections it requires and the placeholders it rejects from the
 * template inside `<template>`, so a change to the template cannot leave the
 * validator checking an older shape.
 */
export const TEMPLATE = `Output exactly the Markdown structure shown inside <template> and keep the section order unchanged. Do not include the <template> tags in your response.
<template>
## Objective
- [one or two brief sentences describing what the user is trying to accomplish]

## Important Details
- [constraints/preferences, decisions and why, important facts/assumptions, exact context needed to continue, or "(none)"]

## Work State
### Completed
- [finished work, verified facts, or changes made; otherwise "(none)"]

### Active
- [current work, partial changes, or investigation state; otherwise "(none)"]

### Blocked
- [blockers, failing commands, or unknowns; otherwise "(none)"]

## Next Move
1. [immediate concrete action, or "(none)"]
2. [next action if known, or "(none)"]

## Relevant Files
- [file or directory path: why it matters, or "(none)"]
</template>

Rules:
- Keep every section, even when empty.
- Use terse bullets, not prose paragraphs.
- Preserve exact file paths, symbols, commands, error strings, URLs, and identifiers when known.
- Do not mention the summary process or that context was compacted.`

/** Why a provider answer cannot become the compaction boundary. */
export type Rejection = "sections" | "placeholder" | "objective" | "history" | "termination"

export type Validation = { readonly ok: true } | { readonly ok: false; readonly reason: Rejection }

type Expected = { readonly title: string; readonly depth: number }

type Section = {
  readonly title: string
  readonly level: number
  readonly items: readonly string[]
}

const HEADING = /^(#{1,6})\s+(.+?)\s*#*$/
const MARKER = /^\s*(?:[-*+]|\d+[.)])\s+(.*)$/
const FENCE = /^\s*(`{3,}|~{3,})/
const OUTER_FENCE = /^(`{3,}|~{3,})[^\n]*\n([\s\S]*)\n\1\s*$/
const BRACKETED = /^\[([^\]]+)\]$/

const normalize = (value: string) => value.trim().replace(/\s+/g, " ").toLowerCase()

const templateBody = /<template>\n([\s\S]*?)\n<\/template>/.exec(TEMPLATE)?.[1] ?? ""

/** The sections the template asks for, in order, with their depth below the top level. */
const structure: readonly Expected[] = (() => {
  const entries = templateBody
    .split("\n")
    .flatMap((line) => {
      const heading = HEADING.exec(line)
      if (!heading) return []
      return [{ title: normalize(heading[2]!), level: heading[1]!.length }]
    })
  const base = Math.min(...entries.map((entry) => entry.level))
  return entries.map((entry) => ({ title: entry.title, depth: entry.level - base }))
})()

/** The guidance the template shows inside brackets, which an answer must not repeat. */
const placeholders = new Set(
  templateBody
    .split("\n")
    .flatMap((line) => {
      const item = (MARKER.exec(line)?.[1] ?? line).trim()
      const bracketed = BRACKETED.exec(item)
      return bracketed ? [normalize(bracketed[1]!)] : []
    }),
)

/**
 * Terminal reasons that publish a boundary.
 *
 * `stop` is the provider confirming the end of the turn. `unknown` is a
 * terminal event whose reason the protocol could not map: the supported
 * routes emit it when the provider ends the turn with a reason they do not
 * recognize, such as an OpenAI-compatible server with its own `finish_reason`,
 * an Anthropic delta without a stop reason, or an unrecognized Bedrock stop
 * reason. The turn ended in both cases, so the shape of the answer decides
 * whether it is usable.
 *
 * `length`, `content-filter`, `tool-calls` and `error` describe an answer
 * that cannot be a summary. A missing terminal event means the stream ended
 * without the protocol closing the turn: the connection was lost.
 */
const PUBLISHABLE: Record<FinishReason, boolean> = {
  stop: true,
  unknown: true,
  length: false,
  "content-filter": false,
  "tool-calls": false,
  error: false,
}

const isNone = (item: string) => item.trim().toLowerCase() === "(none)"

const isPlaceholder = (item: string) => {
  const bracketed = BRACKETED.exec(item.trim())
  if (!bracketed) return false
  if (placeholders.has(normalize(bracketed[1]!))) return true
  // A bracketed phrase with words reads as guidance left in place. A short
  // bracket such as "[config.json]" is a real path.
  return bracketed[1]!.includes(" ") && bracketed[1]!.length > 12
}

/** A line of an answer that carries information. */
const isSubstantive = (item: string) => !isNone(item)

/**
 * Remove a fence that wraps the whole answer.
 *
 * A model that answers inside a fenced block still described the same
 * summary, so the fence is not part of the structure.
 */
const stripOuterFence = (text: string) => {
  const trimmed = text.trim()
  const fenced = OUTER_FENCE.exec(trimmed)
  return fenced ? fenced[2]! : trimmed
}

/**
 * Read the sections of an answer.
 *
 * Headings inside a fenced block belong to the block, not to the structure.
 */
const parse = (text: string): readonly Section[] => {
  const sections: { title: string; level: number; items: string[] }[] = []
  let fence: string | undefined
  let current: (typeof sections)[number] | undefined
  for (const line of text.split("\n")) {
    const marker = FENCE.exec(line)
    if (fence) {
      if (marker && marker[1]![0] === fence[0] && marker[1]!.length >= fence.length) fence = undefined
      continue
    }
    if (marker) {
      fence = marker[1]!
      continue
    }
    const heading = HEADING.exec(line)
    if (heading) {
      current = { title: heading[2]!.trim(), level: heading[1]!.length, items: [] }
      sections.push(current)
      continue
    }
    const item = (MARKER.exec(line)?.[1] ?? line).trim()
    if (item) current?.items.push(item)
  }
  return sections
}

/**
 * Match the sections of an answer against the structure the template asks for.
 *
 * A section the template does not name is tolerated. A named section that is
 * missing, repeated or out of order is not.
 */
const match = (sections: readonly Section[]) => {
  const positions = new Map(structure.map((entry, index) => [entry.title, index]))
  const matched: { readonly entry: Expected; readonly section: Section }[] = []
  let cursor = 0
  let base: number | undefined
  for (const section of sections) {
    const position = positions.get(normalize(section.title))
    if (position === undefined) continue
    if (position !== cursor) return undefined
    const entry = structure[position]!
    if (entry.depth === 0) {
      if (base === undefined) base = section.level
      else if (section.level !== base) return undefined
    } else if (section.level !== (base ?? 0) + 1) return undefined
    matched.push({ entry, section })
    cursor = position + 1
  }
  if (cursor !== structure.length) return undefined
  return matched
}

/**
 * Decide whether a provider answer can become the compaction boundary.
 *
 * The validator reads the shape of the answer and the way the provider ended
 * the turn. It does not read the quality of the summary: the facts the answer
 * preserves are checked against the window the next turn consumes.
 */
export const validate = (input: {
  readonly text: string
  readonly finish: FinishReason | undefined
}): Validation => {
  if (input.finish === undefined || !PUBLISHABLE[input.finish]) return { ok: false, reason: "termination" }
  const matched = match(parse(stripOuterFence(input.text)))
  if (!matched) return { ok: false, reason: "sections" }
  if (matched.some((entry) => entry.section.items.some(isPlaceholder))) return { ok: false, reason: "placeholder" }
  const objective = matched[0]!
  if (!objective.section.items.some(isSubstantive)) return { ok: false, reason: "objective" }
  // The window the manual path summarizes always carries material, so an
  // answer that reports no work state denies a history that exists.
  if (!matched.slice(1).some((entry) => entry.section.items.some(isSubstantive)))
    return { ok: false, reason: "history" }
  return { ok: true }
}
