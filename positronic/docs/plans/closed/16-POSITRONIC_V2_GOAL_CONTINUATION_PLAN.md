# Plano 16 — Revisão e continuação automática de goals no V2

**Prioridade alta · Etapa 8 no checkout.** Integrar o `/goal` existente ao
runner V2 e pilotar continuação optante na fronteira de ociosidade, sem
trabalho em segundo plano. Contexto, limites e evidência já existem no
`Goal.Service`. A execução que os consome hoje é a do processor legado. O
upstream é a referência de revisão ao ficar ocioso e de proteção contra
estagnação.
[OpenCode PR #59437](https://github.com/anomalyco/opencode/pull/59437) ·
[SHA 8de03239754b](https://github.com/anomalyco/opencode/commit/8de03239754b44d2c7f3ffd6b689020edef9f8b3) ·
[ADR 0009](../../decisions/0009-goals.md)

## Entregas e dependências

- [x] **Revisão do plano.** Conferir o checkout, o contrato entregue pelo
  [Plano 15](15-POSITRONIC_SCHEDULE_V2_TARGETS_PLAN.md) e o estado real de
  goal, runner e origem de execução. Registrar lacunas antes de implementar.
- [x] **Etapa 1 — Geração, opt-in e decisão persistida no goal.** Sem chamada
  ao modelo e sem acordar o runner.
- [x] **Etapa 2 — Contexto e contabilidade no caminho V2.** Continuação
  automática permanece desligada. O processor legado continua a funcionar.
- [x] **Etapa 3 — Fronteira de ociosidade no runner.** O Core oferece o gancho;
  o adapter Positronic decide. Nesta etapa o gancho só observa e recusa.
- [x] **Etapa 4 — Revisor estruturado e admissão da continuação.**
- [x] **Etapa 5 — Humano, agenda e origem ambígua.** Consome o marcador das
  fases 2–3 do Plano 15.
- [x] **Etapa 6 — Estagnação, orçamento e recuperação após queda.**
- [x] **Etapa 7 — CLI, HTTP, TUI e piloto.**
- [x] **Etapa 8 — ADR 0009, guia e registro de execução.**

A qualificação da release instalada do Plano 15 não bloqueia este plano. O
que este plano consome já está no checkout: origem durável no inbox, um
corte de seleção por turno, grants só na cadeia da agenda e recuperação que
não repete trabalho com possível efeito. A Fase 5 do Plano 15 ainda deixa em
aberto a leitura por uma versão anterior instalada e a qualificação no host;
isso não muda o contrato de origem.

Fora de escopo: jobs em segundo plano, sessão filha criada pela agenda,
nova autoridade de ferramenta, mudança de baseline do OpenCode e migração
do processor legado. Uma sessão filha do Plano 15 é outra `sessionID` e não
herda o shard de goal do pai. Trabalho em segundo plano, quando a conclusão
depender dele, faz o piloto pausar ou aguardar.

## O que o Plano 15 entrega para este plano

Revisão de 2026-11-26. Fases 1–4 e 6 do Plano 15 estão implementadas no
checkout. A Fase 5 tem superfícies e piloto de fixture; rollback em versão
anterior instalada continua ação do operador.

| Contrato do Plano 15 | Uso neste plano |
| --- | --- |
| `SessionInput.Origin` é `human` ou `schedule` com `scheduleID` e `runID`. A API pública de prompt não forja origem nem grants. | A continuação de goal é uma terceira origem interna, atribuída só pelo servidor. Não reutiliza a origem `schedule` e não passa pela API pública. |
| `SessionExecutionOrigin.fromInputs` marca a cadeia como ambígua quando as entradas promovidas não compartilham a mesma origem. Origem ausente no replay conta como humana. | O revisor só corre quando a última cadeia promovida é humana e não ambígua. Agenda ou ambiguidade adiam a revisão até uma entrada humana posterior. |
| Seleção: `steer` humano precede; sem steer, no máximo uma entrada de agenda por turno; `queue` humano à frente conserva a vez. | A revisão acontece depois de esgotar `steer` e `queue` já admitidos. Uma entrada humana que chegue durante a revisão ou entre a decisão e a promoção invalida a continuação. |
| Grants da agenda valem só na cadeia daquele run. O turno humano seguinte usa a política da sessão. Eventos `Tool.Called`, `Tool.Success` e `Tool.Failed` carregam a proveniência. | A continuação usa a política efetiva da sessão, com origem própria. Não herda grants da agenda. A primeira ferramenta depois da retomada humana ou da continuação segue a origem nova. |
| Recibo V2: intenção, admissão, promoção, fechamento e `uncertain`. Cadeia promovida ou com possível efeito não é reexecutada no restart. | A revisão e a intenção de continuação têm identidade própria. Depois da promoção, a queda segue a mesma política: reconciliar e não repetir efeito incerto. |
| Fase 6: uma filha por ocorrência, ID derivado do `run.id`, sem herdar a superfície geral de delegação do Plano 19. | O goal continua preso à sessão dona do shard. A filha da agenda não dispara revisão do goal do pai. |

## Como o código se comporta hoje

Revisão de 2026-11-26 sobre as fontes do checkout.

| Área | Estado no Positronic | Trabalho para este plano |
| --- | --- | --- |
| Goal | `@positronic/goal` persiste um shard JSON por sessão em `$POSITRONIC_HOME/goals/<sessionID>.json`. No máximo um goal não terminal. Estados: `active`, `paused`, `blocked`, `budget_limited`, `complete`. `recordUsage` soma turnos e tokens e move para `budget_limited` por turnos, tokens ou duração. Não há chave de idempotência: a mesma chamada soma de novo. `noProgressTurns` é zerado a cada uso. Não há revisão, opt-in de continuação nem recibo de decisão. | Acrescentar geração, opt-in e recibo de revisão de forma compatível com shards v1. Contabilizar cada operação uma vez. [Schema](../../../../packages/positronic-goal/src/schema.ts) · [Store](../../../../packages/positronic-goal/src/store.ts) · [Service](../../../../packages/positronic-goal/src/service.ts) |
| Contexto | `Goal.Service.context` emite `<positronic_active_goal>` só para status `active`, com objetivo cortado em 2000 caracteres e rótulo de dado não confiável. A injeção está em `packages/opencode/src/session/system.ts`, no fluxo legado. O system context V2 em `packages/opencode/src/system-context/positronic.ts` não lê o goal. A ADR 0009 ainda marca essa injeção V2 como pendência de F1.8. | Injetar o mesmo texto no contexto da sessão V2, sem duplicar na sessão que ainda passa pelo legado. |
| Contabilidade | `packages/opencode/src/session/processor.ts` chama `recordUsage` no fim do passo legado. O runner V2 em `packages/core/src/session/runner/llm.ts` não chama o goal. | Encaminhar uso observado do turno V2 com identidade de operação. Manter o processor legado. |
| Ociosidade V2 | `SessionRunner.run` promove `steer` e depois `queue` num laço. Publica `idle` no `ensuring`, depois de o laço terminar. Não há gancho entre “inbox vazio” e “idle”. `SessionExecution.wake` só drena entradas já admitidas. | Decidir a continuação antes de publicar `idle`. Se a continuação for admitida, o mesmo drain segue. Se for recusada, publicar `idle` como hoje. |
| Origem | `execution-origin.ts` e o inbox distinguem humano, agenda e cadeia ambígua. O runner repassa `origin` aos eventos de ferramenta. | Ler essa origem na fronteira de ociosidade. Introduzir origem interna `goal` só no adapter, com `goalID` e ID da decisão. |
| Superfície | CLI `goal`, HTTP `experimental/positronic/goal/:sessionID` e `/goal-workshop` cobrem criar, editar, pausar, retomar, limpar e ler. O workshop não mostra revisão, opt-in nem motivo de espera. | Estender leitura e o opt-in. Conclusão continua exigindo `goal_complete` com evidência. |
| Upstream | O PR #59437 revisa ao ficar ocioso, limita iterações e trata repetição sem progresso. Não é o modelo de inbox, origem de agenda nem shard de goal do Positronic. | Portar o comportamento de revisão e de estagnação. Não copiar o loop legado nem a persistência upstream. |

O Core não depende de `@positronic/goal`. O gancho de ociosidade fica no
Core com implementação vazia. A política, o shard e o modelo do revisor
ficam no adapter de `opencode serve`.

## O que aproveitar do OpenCode

O plano usa o comportamento descrito no PR #59437 e no commit `8de03239754b`,
não um backport integral. Se aparecer um commit menor e autocontido,
ensaiá-lo com `positronic/scripts/positronic-fork.py` e registrar SHA,
adaptação e regressão conforme a
[ADR 0001](../../decisions/0001-fork-strategy.md).

| Comportamento de referência | Aplicação ao Positronic |
| --- | --- |
| Ao terminar o trabalho visível, um revisor sem ferramentas olha o objetivo e o recorte recente e escolhe continuar, parar ou declarar conclusão. | Mesmas quatro saídas locais: continuar, pausar, aguardar ou propor conclusão. Conclusão só persiste se `Goal.Service.complete` aceitar a evidência. Texto do modelo não completa o goal. |
| Há teto de iterações e detecção de repetição sem progresso. | Usar os limites já gravados no shard (`maxTurns`, `maxTokens`, `maxDurationSeconds`, `maxNoProgressTurns`) mais tetos próprios da revisão: duração, tokens e uma revisão por fronteira de ociosidade. |
| A continuação não deve furar a fila de uma mensagem humana que chegou no meio. | Invalidar a decisão se a geração mudar ou se o inbox ganhar `steer` ou `queue` humano antes da promoção. |

## Contrato

- Reusar armazenamento, estados, limites e evidência do `Goal.Service`. A
  geração muda em editar, pausar, retomar, bloquear, completar, limpar e
  trocar o opt-in. Decisão feita para outra geração não admite continuação.
- O revisor corre na fronteira de ociosidade do drain V2, depois das
  entradas já admitidas. `steer` e `queue` humanos têm prioridade. A checagem
  final de inbox e de geração precisa continuar válida até a promoção. Se uma
  entrada humana chegar durante a revisão ou entre a admissão e a promoção,
  descartar a continuação e ceder o turno.
- Limitar modelo elegível, recorte de histórico, duração, tokens de revisão,
  iterações e estagnação. Reservar e contabilizar revisão e execução no mesmo
  saldo, com identidade por operação. Contabilizar a revisão iniciada mesmo
  se a decisão for descartada, pelo uso observado. Uso incerto fica registrado
  e não é somado de novo até haver evidência.
- A resposta do revisor é estruturada. Continuar admite uma entrada interna
  com ID estável por decisão. Pausar, aguardar ou propor conclusão não
  admitem prompt. Conclusão usa a validação de evidência existente. O revisor
  não recebe ferramentas. A continuação usa a política efetiva da sessão.
- Grants de agenda e de operações delegadas permanecem nas origens que os
  receberam. No piloto, se o último trabalho promovido foi de agenda ou a
  origem for ambígua, aguardar entrada humana antes de voltar a revisar.
- O piloto pausa ou aguarda quando houver trabalho em segundo plano e a
  conclusão depender dele. Após queda, reconciliar revisão e intenção já
  admitida. Trabalho que possa ter efetuado uma operação segue a política
  V2 já usada pela agenda: não repetir automaticamente. Uma continuação do
  processo anterior só volta a valer por política explícita e observável.

## Etapa 1 — Geração, opt-in e decisão persistida

Sem modelo e sem `wake`. O shard v1 continua legível. Campos novos são
opcionais na leitura e passam a ser gravados na próxima escrita.

- [x] Acrescentar `revision` numérica ao shard. Incrementar em `edit`,
  `updateLimits`, `pause`, `resume`, `block`, `complete` e na troca do
  opt-in. `create` começa em 1. Shards antigos sem o campo leem como
  revisão 1 até a próxima escrita.
- [x] Acrescentar opt-in `continuation` com valores `off` e `on`. O default
  de shard novo e de shard antigo é `off`. `resume` não liga o opt-in.
  `pause`, `block`, `budget_limited` e `complete` não disparam revisão.
- [x] Persistir o recibo da última revisão no shard ou num arquivo irmão
  por `goalID`: ID da decisão, revisão, estado (`absent`, `started`,
  `decided`, `admitted`, `promoted`, `discarded`, `uncertain`), motivo,
  uso observado e IDs de mensagem quando existirem. Não gravar o prompt
  completo nem segredos no recibo exposto à interface.
- [x] Definir a decisão estruturada: `continue`, `pause`, `wait`,
  `propose_complete`. `propose_complete` carrega `GoalEvidence`. Validar
  com schema. Resposta fora do schema é decisão inválida, não continuação.
- [x] Cobrir no `packages/positronic-goal`: shard v1, incremento de revisão,
  opt-in default, recibo idempotente para o mesmo ID de decisão e recusa
  de decisão cuja revisão não é a atual.

**Concluída quando** um shard anterior abrir com continuação desligada e a
mesma decisão só reconciliar com o mesmo goal, a mesma revisão e o mesmo ID.

## Etapa 2 — Contexto e contabilidade no caminho V2

A continuação segue desligada. Esta etapa faz o turno V2 enxergar o goal e
descontar o saldo uma vez.

- [x] Injetar `Goal.Service.context` no system context da sessão V2 pelo
  produtor Positronic já registrado em `opencode`. Usar o mesmo texto e o
  mesmo corte de 2000 caracteres. Não injetar para status diferente de
  `active`.
- [x] Evitar duas injeções na sessão que ainda monta contexto pelo
  `session/system.ts` e pelo registry V2. Um teste de composição deve ver
  um único bloco `<positronic_active_goal>`.
- [x] Encaminhar o uso do turno V2 para o saldo do goal com uma chave
  `(sessionID, operationID)`. Repetir a mesma chave não soma de novo.
  Uso do processor legado permanece; a chave nova não altera chamadas
  legadas que só passam `{ turns, tokens }`.
- [x] Separar uso de revisão e uso de execução na chave, para a Etapa 4
  contabilizar a revisão descartada sem misturar com o turno seguinte.
- [x] Testar contexto na sessão certa, goal pausado sem bloco, soma única
  e segunda entrega da mesma operação.

**Concluída quando** um turno V2 de fixture com goal ativo mostrar o bloco
no contexto e o saldo refletir uma única escrita de uso.

## Etapa 3 — Fronteira de ociosidade no runner

O runner ainda não chama modelo de revisão. O gancho existe e o default
não admite nada.

- [x] Definir no Core um serviço interno de fronteira de ociosidade, com
  implementação vazia. O adapter Positronic substitui o serviço na
  composição de `opencode serve`. Pacotes Core e Server continuam sem
  depender de `@positronic/goal`.
- [x] Chamar o gancho dentro de `SessionRunner.run`, no ponto em que o laço
  não tem `steer` nem `queue` pendente e ainda não publicou `idle`.
  Passar `sessionID` e a origem da última cadeia promovida
  (`SessionExecutionOrigin`). Não passar grants.
- [x] Se o gancho admitir uma entrada, o mesmo drain a promove pela seleção
  existente. Se recusar ou não houver opt-in, o fluxo publica `idle` como
  hoje.
- [x] Provar com teste de runner que inbox vazio publica `idle` quando o
  gancho recusa, e que uma entrada admitida pelo gancho entra no turno
  seguinte sem um `wake` externo.
- [x] Provar que `steer` ou `queue` já pendente impede a chamada ao gancho.

**Concluída quando** a suíte do runner cobrir recusa, admissão interna e
precedência do inbox, com a continuação de goal ainda desligada no adapter.

## Etapa 4 — Revisor estruturado e admissão

- [x] Implementar o revisor no adapter. Modelo elegível da sessão; se o
  modelo estiver indisponível, aguardar sem admitir continuação e sem
  trocar de modelo. Histórico delimitado. Timeout de duração e teto de
  tokens da revisão. Cancelar se a sessão for interrompida ou a geração
  mudar durante a chamada.
- [x] O revisor não recebe o registry de ferramentas. A chamada é um único
  `llm.stream` ou o equivalente já usado para um turno sem tools, isolado
  do turno do agente.
- [x] Gravar `started` antes da chamada. Ao terminar, gravar `decided` com
  motivo e uso. Contabilizar esse uso na chave da revisão mesmo se a
  decisão for descartada depois.
- [x] Para `continue`, admitir no inbox com ID de mensagem derivado do ID
  da decisão, entrega `queue`, origem interna `goal` (`goalID`, decision
  ID, revisão). `resume: false` na admissão; o drain atual promove em
  seguida. Repetir a mesma decisão reencontra a mesma entrada.
- [x] Para `pause`, chamar `Goal.Service.pause` com o motivo. Para `wait`,
  não admitir e publicar `idle`. Para `propose_complete`, chamar
  `complete` com a evidência; evidência inválida não completa e não
  continua — o recibo fica `decided` com motivo `invalid-evidence`.
- [x] Se goal e inbox não compartilham a mesma transação, reconciliar pela
  identidade persistida: decisão `admitted` sem linha no inbox pode
  readmitir a mesma identidade; decisão `promoted` não readmite.

**Concluída quando** cada saída do revisor de fixture produzir um único
efeito observável: uma entrada, uma pausa, uma espera ou uma conclusão
validada.

## Etapa 5 — Humano, agenda e origem ambígua

- [x] Não revisar quando a última cadeia promovida tem origem `schedule`
  ou `ambiguous: true`. Guardar motivo `waiting-human` no recibo. A
  próxima cadeia humana não ambígua reabre a revisão se o opt-in seguir
  ligado e a geração for a mesma.
- [x] Se `steer` ou `queue` humano chegar durante o revisor, descartar a
  decisão, contabilizar o uso já observado e promover a entrada humana.
- [x] Se a entrada humana chegar depois da admissão da continuação e antes
  da promoção, a seleção existente dá a vez ao `steer`. A entrada de goal
  só promove se continuar sendo a próxima da fila e a geração ainda
  valer. Geração diferente marca a entrada como descartada e a retira da
  seleção, no mesmo padrão de disposição do Plano 15.
- [x] A continuação não herda `scheduleID` nem grants. A primeira
  ferramenta do turno de goal usa a política da sessão. Um turno humano
  depois disso também não herda autoridade do goal além da política normal.
- [x] Sessão filha de agenda não lê o goal do pai. Goal no pai não revisa
  por causa de atividade só na filha.
- [x] Cobrir: agenda como último trabalho, origem mista, steer durante a
  revisão, queue humano à frente, edição da goal com continuação já
  admitida, pausa e duas chamadas concorrentes de retomada.

**Concluída quando** a fixture mostrar o goal aguardando após a agenda e a
primeira ferramenta após a retomada atribuída à origem nova.

## Etapa 6 — Estagnação, orçamento e recuperação

- [x] Aplicar `maxTurns`, `maxTokens` e `maxDurationSeconds` antes de chamar
  o revisor. Saldo esgotado move para `budget_limited` pela transição já
  existente e não admite continuação.
- [x] Contar estagnação com `maxNoProgressTurns` sobre decisões `continue`
  cujo turno seguinte não alterar o critério registrado nesta etapa
  (mudança de evidência, de arquivos observados ou de estado do goal).
  Não usar tamanho de texto como progresso. Ao estourar, pausar com motivo
  `no-progress` em vez de admitir outra continuação.
- [x] Uma revisão por fronteira de ociosidade. O turno nascido da
  continuação pode continuar por ferramentas, como qualquer turno, e só
  volta ao revisor quando esse drain for esvaziar de novo.
- [x] Após queda, ler o recibo. `started` sem decisão vira `uncertain` se
  não houver uso observável; se houver uso, contabilizar uma vez e não
  repetir a chamada sozinho. `decided` ainda não admitida pode repetir a
  admissão da mesma identidade se a geração e a autorização seguirem
  válidas. `admitted` pendente pede `wake` só se a entrada continuar
  pendente. `promoted` ou com possível efeito de ferramenta não repete o
  turno; fica `uncertain` até evidência de desfecho.
- [x] Interrupção e revogação do opt-in no meio da revisão cancelam a
  decisão e não admitem. Desligar o opt-in preserva objetivo, saldo e
  recibos. A retomada manual da sessão continua disponível.
- [x] Simular queda entre decisão e admissão e durante um turno com
  ferramenta. Contar entradas no inbox, pedidos ao provider, uso no shard
  e chamadas de ferramenta.

**Concluída quando** a fixture não mostrar segunda execução de um turno
que já pode ter produzido efeito, e o saldo não crescer na releitura do
mesmo recibo.

## Etapa 7 — CLI, HTTP, TUI e piloto

- [x] Estender o HTTP de goal com opt-in e campos de leitura: revisão,
  estado da revisão, motivo e saldos. `create` e `edit` aceitam o opt-in
  sem ligá-lo por omissão. Regenerar o client com `bun run generate` em
  `packages/client` se o HttpApi público mudar.
- [x] Estender a CLI `goal` para mostrar e alterar o opt-in no mesmo
  serviço. Manter `status`, `pause`, `resume` e `clear`.
- [x] No `/goal-workshop`, mostrar opt-in e o estado visível: revisando,
  aguardando humano, pausado, limitado ou concluído, com o motivo curto.
  Não disparar revisão ao abrir o workshop.
- [x] Piloto num `opencode serve` isolado, HOME temporário, provider de
  fixture. Goal ativo com opt-in, sessão que fica ociosa, uma continuação
  admitida, depois uma entrada humana que impede a revisão seguinte.
  Repetir com opt-in desligado e confirmar que o drain publica `idle`.
- [x] Documentar no guia da capability os limites do piloto: sem segundo
  plano, sem herdar grants de agenda, uma revisão por fronteira, recuperação
  sem replay de efeito.

**Concluída quando** o mesmo goal puder ser criado com opt-in, revisado uma
vez e interrompido por entrada humana nas três superfícies de leitura.

## Etapa 8 — ADR e registro

- [x] Atualizar a ADR 0009 com geração, opt-in, origem `goal`, contabilidade
  por operação e a política de retomada. Não duplicar o relato nesta ADR e
  neste plano; o plano guarda a evidência de execução.
- [x] Rodar as suítes focadas abaixo com Bun 1.4.2, a partir de cada pacote.
- [x] Preencher o registro de execução com política de revisão, consumo da
  fixture, competição com entrada humana e o que ficou de fora.

## Verificação

Executar com Bun 1.4.2 a partir do pacote. Reusar resultado que continue
válido para o mesmo artefato.

| Etapas | Verificação de partida |
| --- | --- |
| 1 | `packages/positronic-goal` — `bun test test/`. |
| 2 e 3 | `packages/core` — testes do runner e do system context afetados. `packages/opencode` — teste de contexto Positronic e, se o processor legado for tocado, o teste de usage já existente. |
| 4–6 | `packages/opencode` — fixture do revisor, inbox e queda. `packages/core` — precedência de `steer`/`queue` se a seleção mudar. |
| 7 | `packages/tui` — workshop de goal. `bun typecheck` em cada pacote alterado. `bun run generate` em `packages/client` quando o HttpApi mudar. |

Cenários que a suíte precisa nomear, não apenas o caminho feliz:

- decisão `continue`, `pause`, `wait`, `propose_complete`;
- evidência inválida, orçamento esgotado, resposta ilegível, modelo
  indisponível, repetição sem progresso;
- `steer` e `queue` antes da revisão, durante ela e depois da admissão;
- edição, pausa, interrupção e duas retomadas concorrentes;
- último trabalho de agenda e origem ambígua;
- queda entre decisão e admissão e durante turno com ferramenta;
- opt-in desligado preservando objetivo, saldo e recibos.

## Registro de execução

Etapa 1 concluída no checkout em 2026-11-26. `GoalStore` grava `revision`
(criação em 1) e `continuation` (`off` por omissão). Shard v1 sem esses
campos lê revisão 1 e continuação desligada. `edit`, `updateLimits`,
`pause`, `resume`, `block`, `complete` e a troca efetiva do opt-in
incrementam a revisão. `recordUsage` não incrementa. `resume` não liga o
opt-in. `recordDecision` valida `continue`, `pause`, `wait` e
`propose_complete` (esta última com `GoalEvidence`); resposta fora do
schema é `invalid-input`. A mesma identidade reconcilia sem segunda
escrita. Outra revisão ou outro goal é `invalid-transition`. O recibo fica
no shard (`review`) e não guarda o prompt. Sem chamada de modelo e sem
`wake`. Verificação: `packages/positronic-goal` com Bun 1.4.2, `bun test test/`
28/28 e `bun typecheck`.

Etapa 2 concluída no checkout em 2026-11-26. O produtor
`positronic/active-goal` injeta `Goal.Service.context` no turno V2. Sessão
V2 com placement omite o bloco em `SystemPrompt.goal`, então a composição
vê uma tag. `recordUsage` com `operationID` grava a chave `kind:operationID`
(`execution` ou `review`); a mesma chave não soma de novo e não reescreve o
shard. Chamadas `{ turns, tokens }` continuam aditivas. `Step.Ended` do
runner V2 alimenta o saldo com kind `execution`. Continuação permanece
desligada. Sem chamada de modelo e sem `wake`. Verificação com Bun 1.4.2: `packages/positronic-goal` `bun test test/` 29/29 e
`bun typecheck`; `packages/opencode` os testes de system context, `session/system`
e `goal-v2-usage` 17/17 e `bun typecheck`. Etapas 3–8 pendentes.

Etapa 3 concluída no checkout em 2026-11-26. `SessionIdleBoundary` no Core
observa a fronteira e, por omissão, não admite. `SessionRunner.run` chama o
gancho quando não há `steer` nem `queue` pendente, antes de publicar
`idle`, com `sessionID` e a origem da última cadeia promovida. Entrada
admitida pelo gancho segue no mesmo drain. `steer` ou `queue` já pendente
não chama o gancho. O adapter de `opencode serve` substitui o serviço e
recusa; a continuação de goal permanece desligada. Sem chamada de modelo.
Verificação com Bun 1.4.2: `packages/core` `bun test` dos três arquivos do
runner 111/111 e `bun typecheck`; `packages/opencode` `goal-idle-boundary`
1/1 e `bun typecheck`. Etapas 4–8 pendentes.

Etapa 4 concluída no checkout em 2026-11-26. O adapter de
`SessionIdleBoundary` em `opencode serve` revisa um goal ativo com opt-in.
Modelo indisponível grava `wait` / `model-unavailable` e não troca de
modelo. A chamada é um `llm.stream` sem ferramentas, com histórico
cortado, teto de 1024 tokens e timeout de 45s. `started` precede a
chamada; interrupção deixa esse estado. Geração alterada durante a chamada
descarta o recibo e contabiliza o uso na chave `review`. `continue` admite
uma `queue` com origem `goal` e ID `msg_<decisionID>`; a admissão não acorda
outro drain. A mesma decisão pendente reencontra a linha; `promoted` não
readmite. `pause`, `wait` e `propose_complete` não admitem. Evidência
inválida permanece `decided` com `invalid-evidence`. A API pública de
prompt recusa origem `goal`. Verificação com Bun 1.4.2: `packages/positronic-goal` `bun test test/store.test.ts` 26/26 e `bun typecheck`; `packages/opencode` `goal-review` e `goal-idle-boundary` 10/10 e `bun typecheck`; `packages/core` `bun typecheck`.

Etapa 5 concluída no checkout em 2026-11-26. Cadeia `schedule` ou ambígua grava `wait` / `waiting-human` e não chama o modelo. A cadeia humana seguinte, com o mesmo opt-in e a mesma geração, revisa. `steer` ou `queue` humano durante a chamada descarta a decisão, contabiliza o uso e devolve o drain para promover a entrada humana. `steer` continua na frente pela seleção já existente. Geração diferente dispõe a continuação com `skipped` e motivo `goal revision changed`. A origem `goal` não carrega `scheduleID` nem grants; a primeira ferramenta usa a política da sessão, e o turno humano seguinte também. A sessão filha não lê o shard do pai. Duas retomadas concorrentes: uma conclui e a outra vê o goal já ativo. Verificação com Bun 1.4.2: `packages/positronic-goal` `bun test test/store.test.ts` 27/27; `packages/opencode` `goal-review` e `goal-idle-boundary` 15/15, o teste de grants do runtime V2 1/1 e `bun typecheck`. Etapas 6–8 pendentes.

Etapa 6 concluída no checkout em 2026-11-26. `enforceBudget` aplica `maxTurns`, `maxTokens` e `maxDurationSeconds` antes do modelo e move para `budget_limited` sem somar uso. O carimbo de estagnação compara status, evidência e arquivos observados; texto não entra. `maxNoProgressTurns` continuations iguais pausam com `no-progress`. Cada fronteira chama o revisor uma vez; o turno de continuação só volta ao revisor quando o drain esvazia de novo. `recoverReview` lê o recibo: `started` vira `uncertain` e, se a chave `review` já existe, não soma de novo nem chama o modelo; `decided` readmite a mesma identidade; `admitted` pendente pede `wake` uma vez; `promoted` fica `uncertain` e não repete ferramenta. Interrupção grava `discarded` / `interrupted`. Desligar o opt-in conserva objetivo, saldo e recibo. A retomada manual da sessão não foi alterada. Verificação com Bun 1.4.2: `packages/positronic-goal` `bun test test/store.test.ts` 27/27 e `bun typecheck`; `packages/opencode` `goal-review` e `goal-idle-boundary` 23/23 e `bun typecheck`. Etapas 7–8 pendentes.

Etapa 7 concluída no checkout em 2026-11-26. HTTP `create` e `edit` aceitam `continuation` e o omitido permanece desligado. A leitura devolve revisão, estado, motivo, opt-in e saldo. A CLI `goal status` mostra os mesmos campos; `goal continuation --set` altera o opt-in no `Goal.Service`. `status`, `pause`, `resume` e `clear` permanecem. O `/goal-workshop` mostra opt-in e o estado visível e só lê ao abrir. O piloto com HOME temporário admite uma continuação e a entrada humana seguinte não chama o modelo de novo; com opt-in desligado a fronteira recusa e o drain publica `idle`. O guia `positronic/docs/guides/goal-continuation.md` registra os limites. O HttpApi público do client em `packages/client` não inclui o grupo Positronic, então `bun run generate` não tem efeito nesta etapa. Verificação com Bun 1.4.2: `packages/opencode` `goal-pilot` 2/2, `goal-review` 22/22 e `bun typecheck`; `packages/tui` o teste de render do workshop; `packages/positronic-goal` `bun typecheck`. Etapa 8 pendente.

Etapa 8 concluída no checkout em 2026-11-26. A ADR 0009, emenda 5, registra geração, opt-in, origem `goal`, contabilidade por operação e a política de retomada. A evidência permanece neste plano.

Política de revisão: uma chamada sem ferramentas por fronteira de ociosidade, só com goal ativo e opt-in ligado. `continue` admite uma fila; `pause`, `wait` e `propose_complete` não admitem. Orçamento esgotado limita; repetição sem mudança de status, evidência ou arquivos pausa com `no-progress`. Agenda ou origem ambígua espera humano.

Consumo da fixture: o piloto usa resposta fixa `continue`, 4 tokens, e não chama provider pago. A suíte do revisor cobre as quatro decisões, evidência inválida, resposta ilegível, modelo indisponível, orçamento, estagnação, queda e opt-in desligado.

Competição com entrada humana: `steer` ou `queue` já pendente não chama o gancho. Entrada humana durante a chamada descarta a decisão e devolve o drain. Depois da admissão, `steer` segue na frente. A leitura do workshop não dispara revisão.

Fora desta execução: trabalho em segundo plano, sessão filha herdando o goal do pai, nova autoridade de ferramenta, migração do processor legado, mudança da baseline OpenCode e qualificação da release instalada. O client em `packages/client` não inclui o grupo Positronic.

Verificação com Bun 1.4.2: `packages/positronic-goal` `bun test test/` 31/31; `packages/opencode` goal-review, goal-idle-boundary, goal-pilot, goal-v2-usage e system context Positronic 28/28; `packages/core` os quatro testes de fronteira de ociosidade do runner 4/4; `packages/tui` render do workshop 9/9.

Revisão posterior no checkout. Um carimbo novo na linha de base zera a contagem de estagnação, para a mudança de arquivos não herdar os turnos anteriores. Uma entrada `skipped` não conta como continuação pendente. No arranque do servidor, `recoverStoredReviews` reconcilia os recibos e acorda uma vez a sessão cuja continuação ainda está na fila. O workshop mostra pausa, limite e conclusão antes do rótulo da revisão.
