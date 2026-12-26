# ADR 0036 — Schedules, Heartbeat e Goals

- **Status:** Accepted
- **Date:** 2026-10-19
- **Phase:** F3.8 / RP0–RP4
- **Deciders:** operador (plano F3.8) + agente (auditoria e execução)
- **Companions:** ADR 0001 e auditoria F3.8

## Context

Dispatch externo precisa compor instâncias e admissão de prompts upstream.

## Decision

Preservar dispatcher e grants por run, coordenação por HOME e estado opt-in.

Runs V2 mantêm um recibo por ocorrência e não podem ser tratados como runs
legados durante desativação ou recovery. A runtime valida a identidade do
schedule, run, revisão, alvo e payload antes de admitir ou promover; uma
entrada incompatível fica sem promoção. Após pausa, `cancelV2Run` permite ao
operador fechar a ocorrência original atomicamente, com recibo `cancelled`, run
`skipped` e histórico preservado. Compatibilidade de versão anterior e
restauração dos domínios HOME/sessão são qualificação operacional em cópia, não
uma propriedade presumida do checkout.

A leitura do histórico da agenda é limitada. A rota HTTP do histórico
devolve, desde 27 de novembro de 2026, o total de ocorrências da agenda ao
lado da lista limitada, para que o consumidor declare o que o limite deixou
de fora em vez de apresentar uma lista truncada como o histórico inteiro. A
contagem vem do próprio store (`ScheduleStore.countRuns`) e o total é
obrigatório na resposta do servidor; um cliente que não o receba não afirma
nenhum corte. A evidência e os limites estão no
[Plano 23](../plans/closed/23-POSITRONIC_TUI_ACTIVITY_PANEL_PLAN.md).

O diff mínimo e a distinção entre adições próprias e alterações upstream
ficam no [catálogo versionado](../../upstream/patches.json), família `scheduled-dispatch`.
O inventário [audit.json](../../upstream/audit.json) preserva a revisão original;
o catálogo de patches é regenerado da base por SHA e verificado por replay.

## Regression

- `packages/opencode/test/server/httpapi-positronic-schedule.test.ts`
- `packages/opencode/test/server/httpapi-positronic-heartbeat.test.ts`
- `packages/opencode/test/session/goal-usage.test.ts`

A verificação de integridade/replay cobre cada arquivo da família, incluindo
assets e suporte. Testes comportamentais exercitam o contrato em execução;
retirar o diff ou as adições próprias invalida o catálogo e/ou esses contratos.
Aceites e resultados são registrados no relatório F3.8, sem presumir sucesso.

## Elimination path

Usar hook público Session.promptExternal se surgir com garantias equivalentes de admissão e recuperação.

## Consequences and alternatives

Na revisão de uma release do Positronic, reavaliar os patches da família,
especialmente os mantidos por mais de seis meses. A alternativa de reescrever
o runtime é fora do escopo. A fachada não torna internals upstream estáveis;
mudanças de contrato exigem revalidação. Não muda autoridade de serve,
storage, política, defaults opt-in ou migração de HOME.

## References

- [Plano F3.8](../plans/closed/POSITRONIC_F3_EXECUTION_PLAN.md#f38--reestruturação-para-independência-fork-patched)
- [Auditoria](../plans/closed/POSITRONIC_F3_FORK_PATCHED_AUDIT_PLAN.md)
