import { expect, test } from "bun:test"
import { SessionSummary } from "@opencode-ai/core/session/summary"

test.each([
  "Continue the migration. Keep the existing receipt IDs.",
  "- Preserve the old IDs\n- Verify receipts after replay",
  "# Referências\n- [docs/Operações locais.md]\n### Próximo passo\n- Validar o recibo",
  "## Bloqueios\n- (none)\n## Objetivo\n- Manter o estado da sessão",
  "[docs/path with spaces.md]",
])("preserves useful summary text in alternative forms (%s)", (text) => {
  expect(SessionSummary.usableText(text)).toBe(text)
})

test("removes an outer Markdown fence and preserves the inner formatting", () => {
  const text = "### Decisões\n- Preserve the receipt ID\n  and its canonical parameters."
  expect(SessionSummary.usableText("```markdown\n" + text + "\n```")).toBe(text)
})

test.each([
  "   ",
  "# Objective\n## Work State\n- \n1. \n---",
  "Work State\n==========",
  "## Objective\n- (none)\n## Work State\n1. [N/A]\n- Nenhum",
  SessionSummary.TEMPLATE,
  SessionSummary.GUIDANCE,
  '- [current work, partial changes, or investigation state; otherwise "(none)"]',
])("refuses text that carries no summary content (%s)", (text) => {
  expect(SessionSummary.usableText(text)).toBeUndefined()
})
