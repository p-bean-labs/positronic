# Issue 0050 — Timeout de ferramenta V2 deixa pedido de permissão na TUI

| Campo | Valor |
| --- | --- |
| Status | **Aberta** — incidente correlacionado com o histórico V2 e cancelamento reproduzido no Core |
| Prioridade | Alta — o pedido obsoleto impede enviar outra mensagem na tela da sessão |
| Owner e decisor | Bill Kopp |
| Aberta em | 2026-12-14 |
| Componentes | Runner de sessões V2, permissões V2, sincronização da TUI |
| Contexto | [Plano 29 — Harmonização da TUI com o OpenCode](../plans/closed/29-POSITRONIC_TUI_HARMONIZATION_PLAN.md) |

## Relato e evidência

Na sessão V2 `ses_5a79cad4a6c248b3b316c73201e975b6`, uma leitura externa solicitou autorização para acessar `~/Projects/positronic-bean-IaC/scripts`. A TUI exibiu **Tool execution timed out** e continuou mostrando **Permission required**. As sete capturas em `~/Pictures/Screenshots/time-out-bug/`, entre 09:50:53 e 09:51:23, mostram que o teclado ainda funcionava. Era possível selecionar **Allow always** e abrir a confirmação, mas o compositor não voltava. O operador relatou que precisou reiniciar a TUI.

A leitura do banco local `~/.positronic/runtime/data/opencode/opencode-local.db` em modo somente leitura correlacionou a captura com o turno `msg_27497437000137Jo6C1XYzYYcu`.

| Hora local (UTC−03) | Evidência |
| --- | --- |
| 09:46:39.993 | O evento V2 de sequência 66 registrou a chamada `read` para `~/Projects/positronic-bean-IaC/scripts/installation_record.py`. |
| 09:46:40.198 e 09:46:40.615 | Os dois `grep` do mesmo turno terminaram com sucesso. |
| 09:48:40.644 | O evento de sequência 75 registrou `Tool execution timed out` para o mesmo `read`. |
| 09:48:40.651 | O evento de sequência 76 registrou a falha do turno com a mesma mensagem. |
| 09:52:31.042 | A sessão admitiu e promoveu uma nova mensagem. |

O log local registra também a parada do servidor às 09:51:30 e o início de outra instância às 09:51:38. A recuperação observada nesse incidente inclui a troca de processo do servidor. As capturas e o log não isolam uma recuperação pela reinicialização apenas do cliente.

## Causa

1. O `read` externo chama `PermissionV2.assert` antes de inspecionar ou ler o arquivo. Depois que o stream do provedor termina, o runner aguarda as ferramentas locais com um limite de dois minutos. A espera por autorização entra nesse prazo. Quando ele vence, o runner interrompe as ferramentas pendentes e publica a falha da ferramenta e do turno. [Leitura externa](../../../packages/core/src/tool/read.ts#L58) · [Limite](../../../packages/core/src/session/runner/llm.ts#L103) · [Tratamento do timeout](../../../packages/core/src/session/runner/llm.ts#L418)
2. Ao interromper a espera de `PermissionV2.assert`, o finalizador remove o pedido da lista em memória sem emitir um evento terminal. Uma confirmação tardia encontra o pedido ausente. O handler V2 mapeia essa condição para `404 PermissionNotFoundError`. [Finalizador](../../../packages/core/src/permission.ts#L197) · [Handler V2](../../../packages/server/src/handlers/permission.ts#L61) · [Erro do protocolo](../../../packages/protocol/src/errors.ts#L80)
3. A TUI guarda o pedido ao receber `permission.v2.asked` e o retira ao receber `permission.v2.replied` ou ao reconciliar a lista pendente. Os eventos de falha atualizam o transcript sem retirar o pedido. Enquanto ele está na lista local, a tela oculta o compositor. A confirmação envia a resposta, descarta seu resultado e deixa de tratar o pedido ausente. [Sincronização de permissões](../../../packages/tui/src/context/sync.tsx#L1039) · [Falha do turno](../../../packages/tui/src/context/sync.tsx#L1299) · [Visibilidade do compositor](../../../packages/tui/src/routes/session/index.tsx#L373) · [Confirmação](../../../packages/tui/src/routes/session/permission.tsx#L163)

## Verificação no checkout

Com Bun 1.4.2, uma fixture temporária usou o serviço real de permissões. Antes da interrupção, a consulta de pendências retornou o pedido. Depois de interromper a execução que aguardava a resposta, a consulta retornou uma lista vazia e a tentativa tardia de **Allow always** retornou `PermissionV2.NotFoundError`. O único evento de permissão observado foi `permission.v2.asked`. A suite e o teste temporário passaram, com 12 testes no total.

O teste existente do runner também passou e confirmou a falha durável de um `read` que excede o prazo. O teste de permissão verificou o erro no serviço. O código HTTP 404 foi identificado no contrato do handler, sem captura da resposta HTTP original. [Testes de permissão](../../../packages/core/test/permission.test.ts) · [Teste de timeout do runner](../../../packages/core/test/session-runner.test.ts#L3728)

## Proposta de correção

1. **Publicar o cancelamento no servidor.** Quando a execução que aguarda autorização for cancelada, retirar o pedido e emitir um evento terminal V2 com o ID da sessão e do pedido. Coordenar cancelamento e resposta concorrente para que apenas o primeiro desfecho produza efeitos. Um pedido cancelado não pode gravar uma autorização persistente tardia.
2. **Reconciliar o estado na TUI.** Remover apenas o pedido cancelado ao receber o evento. Se a confirmação retornar `PermissionNotFoundError`, reconciliar as permissões da sessão com a lista do servidor. Preservar pedidos ainda válidos e restaurar o compositor quando não houver outro bloqueio.
3. **Decidir separadamente o prazo de aprovação humana.** Se for necessário permitir aprovações após dois minutos, separar a espera por autorização do prazo de execução da ferramenta. Manter um limite para ferramentas que deixam de responder e a limpeza de permissões em interrupções manuais.

## Critérios de resolução

- [x] Correlacionar o timeout no histórico V2 e demonstrar que a interrupção remove o pedido do servidor sem emitir um evento terminal.
- [ ] Em fixture com runner, servidor e TUI, abrir um pedido para uma leitura externa, deixar vencer o prazo e verificar que a mesma TUI volta a aceitar uma nova mensagem.
- [ ] Cobrir a corrida entre cancelamento e confirmação, incluindo o 404 tardio com reconciliação e a ausência de autorização gravada quando o cancelamento vence.
- [ ] Verificar que a interrupção manual também fecha o pedido cancelado e que pedidos ainda válidos permanecem disponíveis.
