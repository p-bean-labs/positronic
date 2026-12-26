# Plano 23 — Painel de atividades da TUI

**Planejado.** Abrir a atividade da sessão a partir do rodapé com navegação por teclado. Entregar primeiro leitura de agenda e goal e acrescentar fontes e ações à medida que seus contratos de servidor forem verificados. Usar o Plano 20 para a integração visual e o resolvedor de destino do Plano 21 para abrir sessões. [Referência de interação upstream](https://github.com/anomalyco/opencode/pull/64972)

## Fontes e dependências

| Fonte | Disponível no checkout e trabalho de integração |
| --- | --- |
| Agenda de prompt | Reusar a leitura de runs por nome que o Schedule Workshop já usa. Correlacionar por `scheduleID`, `run.id` e pelos IDs de sessão, mensagem e pai/filha do recibo quando presentes. Um alvo V2 atual identifica o pai e o dispatcher cria uma filha por ocorrência. Para listar pela sessão, pedir uma consulta com escopo e limite explícitos ou mostrar um atalho para o Workshop enquanto a consulta existir apenas por agenda. Qualificar novamente o fluxo de nova ocorrência V2 depois da integração com o Plano 19. [Plano 15](15-POSITRONIC_SCHEDULE_V2_TARGETS_PLAN.md) · [Adaptador do Workshop](../../../../packages/tui/src/feature-plugins/positronic/schedules/api.ts) |
| Comandos fixos | Reusar o histórico da agenda e mostrar no contexto do projeto quando pertinente. O job é dono `schedule`, usa o ID do run e executa sem inbox ou sessão dona. O cancelamento existente pertence à agenda e já tem operação HTTP e CLI. O Workshop atualmente orienta pelo comando CLI. [Plano 18](18-POSITRONIC_SCHEDULE_FIXED_SHELL_PLAN.md) · [Detalhe no Workshop](../../../../packages/tui/src/feature-plugins/positronic/schedules/detail.tsx) |
| Goal | Reusar a leitura de status do Goal Workshop para a sessão dona e sua revisão. Mostrar opt-in, espera humana, pausa, limite e resultado conforme a resposta. O Plano 19 faz a revisão do pai aguardar uma delegação ainda ocupando slot. A filha conserva seu próprio escopo de goal e um shell de sessão ativo pode coexistir com a revisão. [Plano 16](16-POSITRONIC_V2_GOAL_CONTINUATION_PLAN.md#registro-de-execução) · [Plano 19](19-POSITRONIC_V2_BACKGROUND_SUBAGENTS_PLAN.md#etapa-6--integração-com-a-agenda-e-o-goal) · [Apresentação no Workshop](../../../../packages/tui/src/feature-plugins/positronic/goals/presentation.ts) |
| Inbox | O V2 persiste admissão, promoção e disposição e já expõe eventos duráveis no histórico por sequência. Verificar se esses eventos permitem reconstruir a fila com cobertura suficiente após abrir a TUI no meio de um drain ou reconectar. Se faltarem uma leitura inicial completa ou limites adequados, integrar uma consulta autorizada e limitada do estado atual no servidor. Usar `sessionID` e message ID, modo `steer` ou `queue` e origem disponível. Substituir o `QUEUED` inferido da transcrição V2, preservando a compatibilidade do legado. [Histórico V2](../../../../packages/protocol/src/groups/session.ts) · [Inbox](../../../../packages/core/src/session/input.ts) · [Rótulo atual](../../../../packages/tui/src/routes/session/index.tsx) |
| Shell da sessão | O Plano 17 fornece `shell_job` e `shell_job_cancel` ao modelo V2 da sessão dona, usando job ID e Location. Falta operação de observação para a TUI. Projetar leitura autorizada a partir do recibo e qualificar o cancelamento pelo mesmo dono antes de expor a ação. [Plano 17](17-POSITRONIC_V2_BACKGROUND_SHELL_PLAN.md#fase-5--consulta-cancelamento-e-entrega-à-sessão) · [Ferramentas](../../../../packages/core/src/tool/bash.ts) |
| Subagentes V2 | `SessionDelegation` e `task_wait` dão ao pai vínculo, recibo e resultado durável. Uma relação `parentID` permite navegação quando autorizada. A prova pelo `opencode serve` está no registro do Plano 19. A operação geral na TUI continua limite deste painel. A delegação emitida por agenda remete ao run dono. [Plano 19](19-POSITRONIC_V2_BACKGROUND_SUBAGENTS_PLAN.md#registro-de-execução) · [Serviço de delegação](../../../../packages/core/src/session/delegation.ts) |

## Implementação por fases

Preparar os contratos e as fixtures de fonte ao iniciar este plano, na [ordem de execução da TUI](../README.md#ordem-de-execução-e-integração). A primeira entrega cobre agenda e goal em leitura. Qualificar as demais fontes e ações individualmente com o servidor.

### Fase 1 — Protótipo e leitura de agenda e goal

- [x] Prototipar o painel em fixture e ligar as leituras de agenda e goal que já têm consumidores. Mostrar o escopo de sessão ou projeto e distinguir lista vazia, fonte indisponível e estado desatualizado. Usar consultas limitadas no servidor, com autorização e Location verificadas. Evitar consultar o histórico de todas as agendas para abrir um painel de sessão.

**Critérios de conclusão**

- [x] Preparar fixtures de lista vazia, erro de fonte e estado desatualizado, com navegação de teclado e indicação de escopo.
- [x] Qualificar a leitura de agenda e goal pelo servidor e usar o atalho para o Workshop enquanto faltar consulta de runs por sessão.

Execução no checkout sobre `999cac7c2f`, com Bun 1.4.2 e OpenTUI 0.9.9: a
rota `/activity-panel` abre pelo rodapé da sessão e por `ctrl+shift+v`, e
mostra um escopo por vez. O escopo da Fase 1 é o da sessão; o escopo de
projeto ainda não está ligado e a rota sem sessão diz isso em vez de adivinhar.

As duas fontes leem o contrato publicado e nada mais. Agenda: a lista de
agendas é filtrada pela sessão antes de qualquer histórico, e só as agendas
da sessão têm o histórico lido, com `limit` explícito e o `directory` da
sessão na consulta. Goal: a leitura por sessão do Goal Workshop. A
correlação do pai é o alvo V2 e, no legado, o `sessionID` da agenda. O
painel nunca lê o histórico das agendas que não pertencem ao escopo, e
declara quantas entradas ficaram de fora quando o teto de leitura corta
algo. O painel só lê: abrir, fechar, recarregar e mover a seleção não
revisa, promove, acorda nem gera nada.

Os três estados que o operador precisa distinguir são derivados: lista
vazia, fonte indisponível e estado desatualizado, com a última leitura
datada e a falha visível. O atalho para o Workshop substitui a consulta de
runs por sessão enquanto ela não existir; `w` abre o Schedule Workshop e
`g` o Goal Workshop, e `↵` abre o workshop da entrada selecionada.

Evidência no checkout: `bun test test/feature-plugins/positronic/activity-panel.test.tsx`
(14 testes) cobre a derivação de estado, a correlação das agendas da sessão,
o teto e a Location da consulta, as fixtures de lista vazia, erro de fonte e
estado desatualizado, a indicação de escopo, a navegação de teclado e a
ausência de mutação; `bun test` do pacote (938 testes), `bun typecheck`, o
catálogo regenerado e `bun run check:arch` passaram. A fixture do painel
registra as alternativas de tecla, que o app expande pelo registro de
bindings por vírgula.

Qualificação pelo servidor no checkout: `opencode serve` com HOME isolado
respondeu 200 a `GET /experimental/positronic/schedule` (com e sem o
`directory` que a TUI envia), a
`GET /experimental/positronic/schedule/:name/runs?limit=10&directory=...` e a
`GET /experimental/positronic/goal/:sessionID`. A lista expôs o
`sessionID` legado de uma agenda apontada para a sessão, o campo que a
correlação do painel lê. Limite: o alvo V2 exige projeto registrado e a
troca de projeto da sessão respondeu 403 ao cliente não ligado, então a
correlação do pai V2 ficou por fixture; o ciclo do alvo V2 no servidor tem
cobertura própria.

Pendências: a Location da leitura de agenda é a `directory` da sessão e a
Location do objetivo, a sessão dona; o escopo de projeto, a consulta de
runs por sessão e as demais fontes e ações ficam para as fases seguintes.

### Fase 2 — Correlação e integração das fontes

- [x] Apresentar admissão, promoção, execução e desfecho conforme a evidência de cada fonte. Evitar contar uma ocorrência, sua entrada e sua filha como trabalhos independentes. Correlacionar pelos IDs de origem e manter os links para os detalhes. Mostrar separadamente o estado do run, do processo ou da delegação quando puderem divergir. Um retorno de ferramenta, sessão ociosa ou cancelamento solicitado pode coexistir com trabalho pendente. Expor apenas os campos e recortes necessários ao operador. Abrir o painel e seus detalhes é uma operação de leitura.

**Critérios de conclusão**

- [x] Exercitar a identidade da ocorrência e de sua filha com estados divergentes e conferir a navegação autorizada para cada destino.
- [x] Qualificar a reconstrução do inbox após abertura tardia e reconexão. Integrar a consulta limitada se os eventos forem insuficientes.
- [x] Qualificar a leitura autorizada do shell pelo recibo e da delegação geral pelo vínculo e pela Location antes de habilitar cada fonte.

Execução no checkout sobre `fc5f716a57`, com Bun 1.4.2 e OpenTUI 0.9.9: a
fonte da agenda deixou de ser uma lista de ocorrências e virou a fonte de
trabalho do painel. O painel lista **um trabalho por linha**, e as fontes
contribuem facetas dessa linha em vez de linhas próprias.

A correlação é por identidade de origem. A ocorrência vem do recibo da
agenda (`scheduleID` e `runID`); a entrada traz a mesma origem em
`SessionInput.Origin`; a filha da agenda carrega a mesma origem no recibo
da delegação. Uma entrada ou uma delegação que nomeiam a mesma ocorrência
entram como faceta dela; o que não casa fica na sua própria linha, e a
painel mostra só a evidência que tem. Assim a ocorrência, a entrada e a
filha deixam de ser três trabalhos contados três vezes.

Os estados ficam separados por faceta. O detalhe mostra o ciclo de vida
(admissão, promoção, execução e desfecho), cada fase com a evidência da
fonte que a relata e a marcação de "sem evidência" quando nenhuma fonte a
relata, e mostra o estado do run, da entrada, da filha e do processo em
linhas próprias. A divergência é mostrada, não resolvida: um run
terminado com a filha ativa, um cancelamento pedido com o trabalho
seguindo e um processo em dúvida ao lado de um run completo são estados
reais. `↵` abre a sessão filha quando o trabalho tem uma, e a filha vive
na mesma Location da sessão lida, então a navegação fica no escopo
autorizado; sem filha, `↵` abre o workshop que dona a evidência.

O servidor ganhou uma leitura limitada da sessão,
`GET /experimental/positronic/session/:sessionID/activity`, que devolve as
entradas que a sessão ainda deve, as que ela já assentou, as delegações
que ela possui e os processos de shell que ela possui, com o total de
cada lista para o painel declarar o que o teto deixou de fora. Os
delegação e os processos são lidos com autorização: a delegação pelo
vínculo do pai e pela Location da sessão, o processo pelo recibo, com o
dono e a Location conferidos. A leitura não promove, não dispõe, não
acorda e não gera nada.

Os eventos duráveis não bastam para reconstruir a fila. O histórico é
lido para frente a partir de um cursor, então uma entrada admitida há
muito e ainda pendente fica atrás das páginas mais novas; por isso a
reconstrução do inbox é uma consulta de estado, limitada e com totais, e
não a releitura do histórico. A sessão que abre o painel tarde lê a fila
pendente inteira, e uma leitura que falha mantém as entradas anteriores
como vista desatualizada.

Evidência no checkout: `bun test
test/feature-plugins/positronic/activity-panel.test.tsx` (22 testes)
cobre a dobra da ocorrência com a entrada e a filha numa linha só, a
linha própria do que não casa, os estados divergentes e a marcação da
divergência, o ciclo de vida com as lacunas nomeadas, a navegação para a
sessão filha, a leitura limitada da sessão e a ausência de mutação;
`bun test` do pacote TUI (946 testes), `bun typecheck` nos três pacotes
afetados e o `bun test test/session-input-read.test.ts` do core
(2 testes, a separação entre pendente e assentado e a honestidade do
total com o teto) passaram.

Qualificação pelo servidor no checkout: `opencode serve` com HOME isolado
respondeu 200 a `GET /experimental/positronic/session/:sessionID/activity`
com a sessão V2 e com a sessão legada, 404 para sessão inexistente e 400
para `limit` fora de 1 a 50. O recibo de shell apareceu na leitura
apenas para a sessão dona e apenas na Location dela: um recibo de outra
sessão e um recibo da mesma sessão em outra Location ficaram de fora. A
leitura de delegação pelo vínculo e pela Location tem cobertura própria
no core (`SessionDelegation.list`).

Limites: a admissão de uma entrada V2 viva não pôde ser exercitada
porque `POST /api/session/:sessionID/prompt` responde 500 com `Unbound
layer node: @opencode/v2/SessionExecution`, a pendência já registrada no
Plano 22 e visível no mesmo grafo no teste de `LocationServiceMap` do
core. A separação entre pendente e assentado e a leitura do recibo de
shell foram qualificadas no core e no servidor; a fila V2 pendente e uma
filha de delegação viva não puderam ser observadas neste checkout. A
consulta de runs por sessão, o escopo de projeto e as ações por fonte
continuam para as fases seguintes.

### Fase 3 — Ações por fonte e confirmação de desfecho

- [x] Habilitar ações por fonte após verificar a operação e reler o estado pela identidade original. A rota de cancelamento de agenda atual pode devolver `delegation cancelled` mesmo após ignorar uma falha de `SessionDelegation.cancel`. Corrigir e qualificar esse contrato no produtor antes de ligar o botão para uma filha da agenda. Usar o estado confirmado do run e da delegação para mostrar o desfecho, inclusive após resposta perdida. Para shell fixo, conservar a regra de fechamento do slot do Plano 18. [Handler de cancelamento](../../../../packages/opencode/src/server/routes/instance/httpapi/handlers/positronic.ts)

**Critérios de conclusão**

- [x] Exercitar o cancelamento de shell fixo pela agenda e confirmar o fechamento do slot conforme o Plano 18.
- [x] Qualificar cancelamento de shell de sessão e de delegação geral na respectiva operação do servidor antes de expor cada ação.
- [x] Exercitar falha de cancelamento de filha da agenda e perda de resposta, confirmando o desfecho pela identidade original.

Execução no checkout sobre `4bd954e312`, com Bun 1.4.2 e OpenTUI 0.9.9: o
painel deixou de ser apenas uma leitura. `x` cancela o trabalho selecionado,
e a ação pertence à fonte que dona da evidência.

A ação segue o dono. A ocorrência da agenda e a filha que ela abriu são
canceladas pela agenda, que conhece o run e a delegação que posee; a
delegação que a sessão abriu por conta própria é cancelada pela sessão; o
processo de shell que a sessão possui é parado pela sessão. Um trabalho sem
dono próprio, como uma entrada pendente de um humano, não tem ação, e o
detalhe diz isso em vez de oferecer um botão inerte.

O desfecho não é a resposta da operação. Depois da ação o painel relê as
fontes e relata o estado da **identidade original** — o run, a delegação ou
o job. Um cancelamento que o dono não honrou é relatado como pedido, nunca
como feito, e uma resposta perdida continua mostrando o estado confirmado,
com a falha nomeada no rodapé.

O contrato do produtor foi corrigido antes de ligar o botão. A rota de
cancelamento da agenda devolvia `delegation cancelled` mesmo depois de
ignorar uma falha de `SessionDelegation.cancel`; agora ela cancela a
delegação, **relê o estado pela identidade original** e só afirma o
cancelamento quando a delegação está terminal e diz `cancelled`. Uma falha
que não é "não encontrado" vira erro interno, uma delegação ausente vira
404, e o run só é finalizado depois da confirmação. As duas rotas novas
`POST /experimental/positronic/session/:sessionID/delegation/:delegationID/cancel`
e `POST /experimental/positronic/session/:sessionID/process/:jobID/cancel`
autorizam pelo vínculo do pai e pela Location da sessão, e devolvem o estado
lido de volta com a marca de confirmação.

Para que o cancelamento do shell de sessão alcance o processo, o supervisor
de shell passou a ser um serviço do processo: o registro dos processos vivos
é do servidor inteiro, e não de uma instância de grafo. A ferramenta que
lança o processo e a operação que o para alcançam o mesmo processo, mesmo
em grafos de serviço diferentes. O shell fixo da agenda conserva a regra do
Plano 18: o slot só fecha depois que o supervisor confirma o estado
terminal.

Evidência no checkout: `bun test
test/feature-plugins/positronic/activity-panel.test.tsx` do TUI (28 testes)
cobre a ação por fonte (agenda, delegação geral, processo e a ausência de
ação), a rota de cada cancelamento, o desfecho confirmado lido pela
identidade, o cancelamento pela tecla `x` e a resposta perdida; `bun test
test/shell-supervisor.test.ts` do core (8 testes) cobre o cancelamento de
um processo lançado por outra instância do supervisor do mesmo processo;
`bun test test/positronic/activity-cancel.test.ts` do opencode (4 testes)
cobre a regra de desfecho confirmado e o texto que o operador lê; `bun
typecheck` nos três pacotes alterados passou. A suíte do core teve as
mesmas 9 falhas da linha de base, e a suíte do opencode teve 179 falhas
iguais à linha de base mais uma, o teste instável "running subtask
preserves metadata after tool-call transition", que passa isolado. O
catálogo foi regenerado e `bun run check:arch` passou.

Qualificação pelo servidor no checkout, com HOME isolado: o cancelamento de
shell fixo pela agenda respondeu 200 com `skipped` e `shell cancelled reason
cancel`, o run ficou terminal com `finishedAt`, a ocorrência seguinte
voltou a rodar e a seguinte foi pulada por sobreposição — o slot fechou
depois do estado terminal, como o Plano 18 exige. Um run sem intenção de
shell respondeu 404, e nenhum caminho devolve `delegation cancelled` sem a
confirmação. As rotas novas responderam 404 para sessão inexistente, para
delegação que a sessão não possui, para job de outra sessão e para job da
mesma sessão em outra Location; o job da própria sessão respondeu 200 com
`confirmed: false` e o texto `the cancel did not reach the process`, sem
um cancelamento fictício.

Limites: a filha da agenda viva não pôde ser observada neste checkout. A
ocorrência V2 exige sessão de projeto registrado e a admissão V2 continua
quebrada por `Unbound layer node: @opencode/v2/SessionExecution`, a
pendência já registrada no Plano 22. O caminho de cancelamento da filha,
a confirmação pela identidade original e o cancelamento que não foi honrado
ficaram qualificados no core (`SessionDelegation.cancel` e `status` pela
identidade) e na regra de desfecho testada no opencode, não ao vivo. O
cancelamento de um job de shell vivo da sessão também não pôde ser
exercitado: o modelo não roda no HOME isolado, e o registro de processo do
servidor é o mesmo que a rota usa, provado pelo teste de núcleo e pelo
cancelamento de shell fixo ao vivo. A consulta de runs por sessão, o escopo
de projeto e a confirmação de desfecho para a agenda por projeto continuam
para as fases seguintes.

## Fase 4 — Verificação e recuperação

- [x] Demonstrar cada fonte pelo consumidor de produto contra `opencode serve`. Exercitar reconexão e resposta atrasada após troca de sessão ou projeto, falha de leitura, ausência de histórico suficiente, autorização em outro escopo e duas TUIs cancelando o mesmo item quando houver ação. Verificar que abrir, fechar e reconectar o painel preservam entradas, processos, contabilidade e slots, sem disparar revisão, promoção, wake ou spawn.
- [x] Rodar testes focados e `bun typecheck` nos packages afetados com Bun `1.4.2`. Registrar mudanças de contrato no plano que possui a fonte e aplicar a [geração de cliente correspondente](../README.md#contratos-e-verificações-em-comum).

Execução no checkout sobre `f4e9005c9`, com Bun 1.4.2 e OpenTUI 0.9.9: a
verificação encontrou duas falhas de honestidade do painel e as corrigiu antes
de registrar a fase.

**A resposta atrasada trocava a sessão.** O painel lia as fontes e pintava o
resultado quando ele chegava. Com a sessão trocada no meio da leitura, a
resposta da sessão antiga chegava depois e sobrescrevia a sessão nova, e as
linhas da sessão antiga ficavam na tela sob o cabeçalho da nova. Agora cada
leitura pertence ao escopo que a pediu: o painel guarda a identidade do
escopo das entradas na tela, descarta a resposta de uma leitura superada e
relê o escopo novo quando a sessão ou o projeto muda. As entradas do escopo
antigo saem da tela com ele.

**O teto do histórico não era declarado.** A leitura do histórico da agenda
era limitada e o servidor não dizia quantas ocorrências a agenda tem. O
painel mostrava uma lista truncada como se fosse o histórico inteiro. O
contrato do produtor mudou: a rota do histórico devolve agora `total` ao lado
da lista limitada, e o painel declara o que o limite deixou de fora. Um
servidor que não envie o total deixa o corte desconhecido, e o painel não
inventa um.

Os cenários foram exercitados pelo consumidor de produto — o cliente da TUI
(`activityApi`) e a correlação do painel (`workItems`) — contra `opencode
serve` com HOME isolado.

- **Reconexão.** Duas leituras seguidas da mesma sessão devolveram as mesmas
  entradas e a mesma contabilidade: pendentes, assentados, delegações e
  processos inalterados, e o mesmo número de trabalhos.
- **Resposta atrasada após troca de sessão.** Coberto pelo teste do painel
  (a resposta da sessão anterior chega depois da troca e não substitui a
  sessão nova). O servidor responde pelo escopo nomeado no caminho: a leitura
  de uma sessão nunca traz a evidência de outra.
- **Falha de leitura.** Um `limit` fora do intervalo faz a leitura falhar
  (400); a falha é nomeada e a vista anterior continua a ser a última
  lida, sem esvaziar a lista.
- **Histórico insuficiente.** Com 13 ocorrências na agenda, o painel lê 10 e
  declara 3 deixadas de fora, pela regra única `omittedByBound`, exercitada
  ao vivo e coberta por teste.
- **Autorização em outro escopo.** A sessão inexistente respondeu 404; a
  delegação que a sessão não possui e o job de outra sessão ou de outra
  Location responderam 404; a sessão doutra não expõe a evidência desta.
- **Duas TUIs cancelando o mesmo item.** No job de shell da sessão, os dois
  cancelamentos responderam com o mesmo estado lido e a mesma marca
  (`confirmed: false`, "the cancel did not reach the process"): o segundo
  não inventa efeito nem erro. Na ocorrência de shell fixo com processo
  vivo, o primeiro cancelamento respondeu 200 `skipped` com "shell cancelled
  reason cancel" e o processo morreu; o segundo respondeu 200 `skipped` com
  "shell run is not active", e a releitura continuou vendo a ocorrência
  terminal. O painel relata o desfecho pela identidade, então o segundo
  painel mostra o mesmo desfecho confirmado.
- **Abrir, fechar e reconectar.** Três voltas de leitura de todas as fontes
  não mudaram o goal da sessão, o recibo do job, a contabilidade da sessão
  nem o slot da agenda: a mesma próxima execução, as mesmas mensagens, a
  mesma fila. Nenhuma leitura promoveu, acordou ou gerou nada.

Evidência no checkout: `bun test
test/feature-plugins/positronic/activity-panel.test.tsx` do TUI (32 testes)
cobre a resposta atrasada da sessão anterior, a troca de escopo, o corte
declarado do histórico, o segundo cancelamento do mesmo item e a regra do
corte; `bun test test/store.test.ts` do `positronic-schedule` (25 testes)
cobre a contagem das ocorrências; `bun test
test/server/httpapi-positronic-schedule.test.ts` do opencode cobre o `total`
do histórico; `bun typecheck` nos três pacotes alterados passou. A suíte do
opencode teve as mesmas 179 falhas da linha de base, sem uma a mais; a do
core teve as mesmas 9; a do TUI passou com 955 testes e 1 pulado; e a do
`positronic-schedule` teve a mesma falha do dispatcher já existente. O
catálogo foi regenerado, `bun run check:arch` e `bun run
docs:capabilities:check` passaram, e a documentação de capacidades ganhou a
capacidade `experimental.positronic.schedule.run-count`.

Limites: a filha viva da agenda continua não observável neste checkout, pela
pendência já registrada no Plano 22 (`Unbound layer node:
@opencode/v2/SessionExecution`); a admissão de uma entrada viva segue sem
qualificação ao vivo, e a delegação e o processo de sessão foram qualificados
por recibo e fixture, como nas fases anteriores. O goal exigiu o
`projectKeyOrName` explícito, porque a sessão criada no diretório do projeto
pertence ao projeto global e o goal resolve o projeto pelo nome registrado.
O escopo de projeto do painel e a consulta de runs por sessão continuam
abertos.

Observação fora do escopo do painel: o servidor não para os processos de
shell vivos ao encerrar. A ocorrência seguinte da agenda de shell fixo
abriu um novo processo depois do cancelamento da anterior — a regra do Plano
18, que fecha o slot só depois do estado terminal — e esse processo
sobreviveu ao desligamento do servidor. O recibo reaberto vira `uncertain` e
bloqueia a agenda até a reconciliação, como o Plano 18 já descreve; o registro
ficou no plano que possui a fonte.

## Registro de execução

Por fonte, a interface efetivamente usada, os estados expostos, as ações
suportadas e a evidência.

| Fonte | Interface usada | Estados expostos | Ação | Evidência |
| --- | --- | --- | --- | --- |
| Agenda de prompt | `GET /experimental/positronic/schedule` filtrada pela sessão e `GET /experimental/positronic/schedule/:name/runs?limit=10&directory=...`, com `total` no histórico | ocorrência `running`, `succeeded`, `skipped`, `blocked`, `uncertain`, `failed` | pela agenda: a ocorrência de shell fixo e a ocorrência que abriu filha. A ocorrência de prompt sem filha não tem ação, porque o servidor não cancela prompt | servidor ao vivo com HOME isolado: a agenda da sessão teve ocorrência do dispatcher (`blocked`, `grants-absent`) e 13 ocorrências lidas como 10 com 3 declaradas fora do teto |
| Goal | `GET /experimental/positronic/goal/:sessionID` | `active`, `paused`, `blocked`, `budget_limited`, `complete`, e a ausência de goal | nenhuma: o goal é estado da sessão, não trabalho | servidor ao vivo: goal `active` da sessão do projeto, com a mesma revisão antes e depois das leituras |
| Inbox | `GET /experimental/positronic/session/:sessionID/activity`, listas `pending` e `settled` com totais | `admitted`, `promoted`, `dispositioned` (`blocked`, `skipped`) | nenhuma: a entrada pendente de um humano não tem dono | leitura ao vivo com a fila vazia e a contabilidade inalterada; a admissão viva segue bloqueada pelo Plano 22 |
| Shell da sessão | `GET /experimental/positronic/session/:sessionID/activity`, lista `processes` pelo recibo com dono e Location conferidos | `running`, `reserved`, `completed`, `error`, `cancelled`, `uncertain`, com `cancelRequested` | parar o processo pela sessão | servidor ao vivo: o recibo da sessão aparece na leitura e os dois cancelamentos do mesmo item responderam o mesmo estado lido, sem efeito fictício |
| Subagentes V2 | `GET /experimental/positronic/session/:sessionID/activity`, lista `delegations` pelo vínculo do pai e pela Location | fase `admitted`, `progress`, `active`, `queued`, `cancel_requested`, `terminal` com `outcome` | cancelar a delegação pela sessão | core (`SessionDelegation.list`, `cancel`, `status` pela identidade) e rota ao vivo: 404 para a delegação que a sessão não possui; a filha viva segue não observável pelo Plano 22 |
| Comandos fixos | a mesma leitura de agenda, com a faceta `fixedShell` da ocorrência | `running`, `completed`, `cancelled`, `uncertain` do recibo do shell | cancelar a ocorrência de shell fixo pela agenda | servidor ao vivo: cancelamento com processo vivo respondeu 200 `skipped` com "shell cancelled reason cancel" e o processo morreu; o segundo cancelamento do mesmo item respondeu "shell run is not active" |

Marcar cada caixa após verificar o item. Registrar abaixo da fase a revisão avaliada, o ambiente, a evidência e as pendências observadas.
