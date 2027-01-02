export * as SessionSummary from "./summary"

/**
 * The structure the summarizer asks the model for.
 *
 * Automatic compaction keeps this template. Manual validation reuses its placeholders.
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

/** Guidance for both fresh and incremental manual summaries. */
export const GUIDANCE = `Write a handoff grounded in the supplied history. Cover the objective, decisions and constraints, work in progress, blockers, next steps and relevant references. Suggested sections: Objective, Important Details, Work State, Next Move, Relevant Files. Use prose or lists as appropriate. Preserve exact file paths, symbols, commands, error strings, URLs, and identifiers when known.`

export const UPDATE_GUIDANCE =
  "Combine the prior summary and the conversation into a new handoff. Carry forward relevant facts and unresolved work from both. Prefer newer facts when they conflict and update the work state."

const HEADING = /^#{1,6}(?:\s|$)/
const MARKER = /^(?:[-*+]|\d+[.)])(?:\s+|$)/
const FENCE = /^(`{3,}|~{3,})[^\n]*\n([\s\S]*)\n\1[ \t]*$/
const normalize = (value: string) => value.trim().replace(/\s+/g, " ").replace(/\.$/, "").toLowerCase()
const instructions = new Set(
  [
    ...TEMPLATE.split("\n"),
    GUIDANCE,
    UPDATE_GUIDANCE,
    ...GUIDANCE.split(/(?<=\.) /),
    ...UPDATE_GUIDANCE.split(/(?<=\.) /),
  ].map((line) =>
    normalize(
      line
        .trim()
        .replace(MARKER, "")
        .replace(HEADING, "")
        .replace(/^\[|\]$/g, ""),
    ),
  ),
)
const absence =
  /^(?:none|n[ /]?a|not applicable|no(?:thing| blockers?| pending work| relevant files)?|nenhum[ao]?|sem (?:bloqueios|pendências))$/i

/** Return the usable text, preserving its wording and internal Markdown. */
export const usableText = (answer: string) => {
  const trimmed = answer.trim()
  const text = (FENCE.exec(trimmed)?.[2] ?? trimmed).trim()
  const useful = text.split(/\r?\n/).some((line, index, lines) => {
    const trimmedLine = line.trim()
    if (HEADING.test(trimmedLine) || /^(?:={2,}|-{2,})$/.test(lines[index + 1]?.trim() ?? "")) return false
    const item = trimmedLine.replace(MARKER, "").trim()
    if (!/[\p{L}\p{N}]/u.test(item) || /^(?:`{3,}|~{3,})/.test(item)) return false
    const unwrapped = item.replace(/^[\[(*_`]+|[\]) *_`.]+$/g, "")
    return !absence.test(unwrapped) && !instructions.has(normalize(item)) && !instructions.has(normalize(unwrapped))
  })
  return useful ? text : undefined
}
