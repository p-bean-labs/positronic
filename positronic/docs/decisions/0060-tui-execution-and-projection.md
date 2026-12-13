# ADR 0060 — Execução e projeção na TUI

**Aceita em 2026-12-13.** Aplica-se às famílias de composição do runtime,
sessão, HTTP e TUI do [catálogo de incorporação](../../upstream/patches.json).
A [Fase 1 do Plano 29](../plans/29-POSITRONIC_TUI_HARMONIZATION_PLAN.md#fase-1--controle-de-execução-e-projeção)
registra os ensaios.

A autoridade identifica o drain V2 ou o trabalho do runner legado por um
token opaco com vida útil restrita à operação. O cliente usa as rotas
existentes de interrupção e abort com o identificador opcional e verifica
o estado depois da resposta. A TUI arma o atalho na rota da sessão para
continuar disponível quando o compositor perde o foco. A especificação
de compatibilidade está no [contrato HTTP](../../../docs/reference/api.md#targeted-session-interruption).

Undo usa a mensagem visível capturada antes da interrupção. A autoridade
V2 usa o lock de placement para stage e clear e recusa os pedidos enquanto
o drain estiver ativo. As entradas `steer` e `queue` continuam sob controle
do inbox e do runner.

A projeção de ferramentas usa os mesmos IDs de mensagem, parte e chamada
no SSE e na leitura do histórico. O shell V2 em primeiro plano publica
checkpoints com prévia de até 2.048 unidades UTF-16, intervalo mínimo de dois
segundos e limite de 16 checkpoints por chamada. O armazenamento gerenciado
continua dono da captura. A conclusão de uma chamada que entregou um recibo
de trabalho em segundo plano segue o
[Plano 23](../plans/23-POSITRONIC_TUI_ACTIVITY_PANEL_PLAN.md).

Shell e slash do servidor mantêm no compositor o que foi editado durante a
espera. Um resultado incerto exige inspeção da sessão antes de uma nova
submissão pelo usuário. Prompts V2 continuam usando identidade estável
para reconciliar a admissão.
