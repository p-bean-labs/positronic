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

## Transporte de eventos e reconciliação

No attach, a TUI espera atividade em frames SSE por até 45 segundos,
inclusive antes do primeiro handshake. Cada tentativa possui seu próprio
cancelamento. O backoff de 1 a 30 segundos volta ao mínimo após atividade
sustentada. O worker local recebe eventos pelo barramento em RPC e
reconcilia após o descarte da autoridade. A rota da sessão e `/status`
expõem a conexão e a atualidade da leitura.

Na reconexão, a TUI invalida leituras e cursores anteriores, preserva a
última janela confirmada e revalida primeiro a sessão visível e suas
solicitações pendentes. As demais sessões são revalidadas ao abrir.
As projeções legada e V2 precisam responder para publicar uma nova
janela. A hidratação integra eventos aplicados durante a leitura e as
páginas anteriores exigem que conexão, escopo, sessão e cursores ainda
correspondam à solicitação. Identidades de evento recentes evitam
aplicar o mesmo delta duas vezes. Permissões e perguntas são lidas pela
autoridade que as possui. [Plano 29, Fase 2](../plans/29-POSITRONIC_TUI_HARMONIZATION_PLAN.md#fase-2--transporte-e-reconciliação)
