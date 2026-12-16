import { describe, expect, test } from "bun:test"
import { SessionSummary } from "@opencode-ai/core/session/summary"

/**
 * Plan 32, phase 1.
 *
 * The manual summarizer publishes whatever the provider answers, so a
 * summary without the work state becomes the boundary the next turn
 * consumes. The validator reads the shape of the answer and the way the
 * provider ended the turn.
 */

const VALID = `## Objective
- Keep the manual compaction window honest

## Important Details
- (none)

## Work State
### Completed
- (none)

### Active
- Keep the window honest

### Blocked
- (none)

## Next Move
1. (none)

## Relevant Files
- (none)`

const validate = (text: string, finish: "stop" | "unknown" | "length" | "content-filter" | "tool-calls" | "error" = "stop") =>
  SessionSummary.validate({ text, finish })

describe("summary validator", () => {
  test("accepts the structure the template asks for", () => {
    expect(validate(VALID)).toEqual({ ok: true })
  })

  test("accepts a concise summary that carries one fact", () => {
    const concise = `## Objective
- Continue the compaction work

## Important Details
- (none)

## Work State
### Completed
- The validator landed

### Active
- (none)

### Blocked
- (none)

## Next Move
1. (none)

## Relevant Files
- (none)`
    expect(validate(concise)).toEqual({ ok: true })
  })

  test("accepts equivalent Markdown variations", () => {
    const variation = `# Objective
* Continue the compaction work

# Important Details
* (none)

# Work State
## Completed
* The validator landed

## Active
* (none)

## Blocked
* (none)

# Next Move
1. (none)

# Relevant Files
* (none)`
    expect(validate(variation)).toEqual({ ok: true })
  })

  test("accepts the plus bullet as an equivalent marker", () => {
    const plus = `## Objective
+ Continue the compaction work

## Important Details
+ (none)

## Work State
### Completed
+ The validator landed

### Active
+ (none)

### Blocked
+ (none)

## Next Move
1. (none)

## Relevant Files
+ (none)`
    expect(validate(plus)).toEqual({ ok: true })
  })

  test("tolerates a section the template does not name", () => {
    const extra = VALID.replace("## Next Move", "## Notes\n- The validator ignores this section\n\n## Next Move")
    expect(validate(extra)).toEqual({ ok: true })
  })

  test("reads a short bracket as a path", () => {
    const path = VALID.replace("- Keep the window honest", "- The window lives in [config.json]")
    expect(validate(path)).toEqual({ ok: true })
  })

  test("accepts an answer wrapped in an outer fence", () => {
    expect(validate(`\`\`\`markdown
${VALID}
\`\`\``)).toEqual({ ok: true })
  })

  test("ignores a heading inside a code block", () => {
    const withCode = `## Objective
- Continue the compaction work

## Important Details
- The next turn reads the summary

## Work State
### Completed
\`\`\`md
## Objective
- this heading belongs to the block
\`\`\`

### Active
- (none)

### Blocked
- (none)

## Next Move
1. (none)

## Relevant Files
- (none)`
    expect(validate(withCode)).toEqual({ ok: true })
  })

  test("rejects a missing section", () => {
    const missing = VALID.replace("## Relevant Files\n- (none)", "")
    expect(validate(missing)).toEqual({ ok: false, reason: "sections" })
  })

  test("rejects sections out of order", () => {
    const outOfOrder = `## Important Details
- (none)

## Objective
- Continue the compaction work

## Work State
### Completed
- The validator landed

### Active
- (none)

### Blocked
- (none)

## Next Move
1. (none)

## Relevant Files
- (none)`
    expect(validate(outOfOrder)).toEqual({ ok: false, reason: "sections" })
  })

  test("rejects a repeated section", () => {
    const repeated = VALID.replace("## Relevant Files", "## Objective\n- A second objective\n\n## Relevant Files")
    expect(validate(repeated)).toEqual({ ok: false, reason: "sections" })
  })

  test("rejects a subsection at the level of its parent", () => {
    const flat = VALID.replace("### Completed", "## Completed").replace("### Active", "## Active").replace("### Blocked", "## Blocked")
    expect(validate(flat)).toEqual({ ok: false, reason: "sections" })
  })

  test("rejects the guidance of the template left in the answer", () => {
    const placeholder = VALID.replace("- Keep the window honest", "- [current work, partial changes, or investigation state; otherwise \"(none)\"]")
    expect(validate(placeholder)).toEqual({ ok: false, reason: "placeholder" })
  })

  test("rejects an empty objective", () => {
    const empty = VALID.replace("- Keep the manual compaction window honest", "- (none)")
    expect(validate(empty)).toEqual({ ok: false, reason: "objective" })
  })

  test("rejects an answer that reports an empty history", () => {
    const emptyHistory = VALID.replace("- Keep the window honest", "- (none)")
    expect(validate(emptyHistory)).toEqual({ ok: false, reason: "history" })
  })

  test("rejects loose text outside the template", () => {
    const loose = "the summary skipped the whole template"
    expect(loose.length).toBe(38)
    expect(validate(loose)).toEqual({ ok: false, reason: "sections" })
  })

  test("rejects an answer the provider truncated", () => {
    expect(validate(VALID, "length")).toEqual({ ok: false, reason: "termination" })
  })

  test("rejects an answer the provider filtered", () => {
    expect(validate(VALID, "content-filter")).toEqual({ ok: false, reason: "termination" })
  })

  test("rejects an answer that ended in a tool call", () => {
    expect(validate(VALID, "tool-calls")).toEqual({ ok: false, reason: "termination" })
  })

  test("rejects an answer the provider reported as an error", () => {
    expect(validate(VALID, "error")).toEqual({ ok: false, reason: "termination" })
  })

  test("rejects an answer without a terminal event", () => {
    expect(SessionSummary.validate({ text: VALID, finish: undefined })).toEqual({
      ok: false,
      reason: "termination",
    })
  })

  test("accepts a terminal reason the protocol could not map", () => {
    expect(validate(VALID, "unknown")).toEqual({ ok: true })
  })
})
