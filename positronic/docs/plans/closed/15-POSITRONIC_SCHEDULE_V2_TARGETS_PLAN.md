# Plano 15 — Agenda e destinos de prompt no V2

**Encerrado no checkout em 2026-12-26.** A Fase 5 foi encerrada como entrega
de checkout. O plano começou pela entrega a uma sessão V2 existente do mesmo
projeto. Após a integração com o Plano 19, o dispatcher usa a sessão
selecionada como pai de uma filha por ocorrência de `wake_session` V2. O
contrato do alvo ainda guarda um único `sessionID`, sem opção de execução
direta nessa sessão. As ocorrências e seus recibos continuam consultáveis. A
matriz de restart ficou provada por um segundo `opencode serve` sobre estado
já durável. A Etapa 7 do Plano 19 continua aberta pelo piloto de delegação,
que é outro escopo. [Revisão de 2026-12-26](#revisão-contra-o-checkout--2026-12-26)

## Entregas e dependências

- [x] **Revisão do plano.** Conferir o checkout, comparar a release e o branch
  de desenvolvimento do OpenCode e registrar as lacunas.
- [x] **Fase 1 — Destino explícito, compatibilidade e recibos.** Contrato
  discriminado, resolução local registrada, autorização versionada e recibo
  durável implementados; os consumidores do runner e das superfícies seguem
  nas fases 3–5.
- [x] **Fase 2 — Admissão durante um drain e promoção por origem.**
- [x] **Fase 3 — Autorização durante a execução e fechamento do run.**
- [x] **Fase 4 — Dispatcher V2 e recuperação por identidade.**
- [x] **Fase 5 — CLI, HTTP, TUI e piloto em sessão existente.** Encerrada como
  entrega de checkout em 2026-12-26. A sessão selecionada é o pai. A ocorrência
  executa na filha da Fase 6. Qualificação de release instalada e leitura por
  binário anterior deixam de ser tarefas deste plano.
- [x] **Fase 6 — Uma sessão filha por ocorrência.** Depende do vínculo durável
  do [Plano 19](19-POSITRONIC_V2_BACKGROUND_SUBAGENTS_PLAN.md).

A primeira entrega cobre as fases 1–5. O [Plano 18](18-POSITRONIC_SCHEDULE_FIXED_SHELL_PLAN.md)
pode usar o contrato da Fase 1 para projetar o recibo de lançamento de um
comando fixo. A Fase 5 qualifica o contrato com um recibo real de admissão.
O [Plano 16](16-POSITRONIC_V2_GOAL_CONTINUATION_PLAN.md) usa a distinção de
origem das fases 2–3 para decidir quando pode voltar a revisar um goal.
A sessão existente pode ser entregue independentemente desses três planos.

O escopo cobre prompts por horário, intervalo e cron, com horário único
como primeiro cenário de ponta a ponta. A opção V2 entra por destino
explícito. Agendas anteriores continuam no caminho legado. Os mesmos arquivos
Markdown, histórico SQLite, comandos `/schedule*` e autoridade de
`opencode serve` atendem ambos os caminhos. Ações de shell pertencem ao Plano
18. Eventos MCP, Code Mode e mudança de baseline do OpenCode têm escopo próprio.

## Como o código se comporta hoje

Revisão de 2026-11-25. Checkout `69c993971f58246bd509e47db1eb79b78562bfaa`
com base incorporada `3dd1b3053979971d8eb03ef37b29de07b892d95c`. Os achados
abaixo descrevem as fontes do checkout. [Catálogo de patches](../../../upstream/patches.json)

| Área | Estado no Positronic | Trabalho para este plano |
| --- | --- | --- |
| Definição e ocorrência | `@positronic/schedule` lê Markdown v1 em `$POSITRONIC_HOME/schedules`. `schedules.sqlite` mantém índice, lease, runs e eventos. O claim grava o run e avança o próximo horário na mesma transação. O fingerprint de aprovação já inclui o alvo legado, o prompt, o timing, o projeto e os grants. | Acrescentar um destino discriminado, fingerprint versionado e recibo por run. Preservar horas futuras, grants e histórico dos registros v1. [Schema](../../../../packages/positronic-schedule/src/schema.ts) · [Store](../../../../packages/positronic-schedule/src/store.ts) · [Fingerprint](../../../../packages/positronic-schedule/src/authorization.ts) |
| Dispatcher e recuperação | O adapter de `opencode serve` atende `wake_session` pelo legado. Usa `promptIfIdle`, ID derivado do run e metadata nas partes da mensagem. Ao reencontrar a mensagem, chama o loop legado. No startup, marca runs abertos como `uncertain`; o store também oferece retry explícito de alguns casos incertos mediante confirmação de possível duplicata. `run_skill` e `notify_only` são pulados pelo adapter. | Tratar o recibo do V2 como admissão, manter o run aberto durante a espera e recuperar cada ocorrência pelo ID original. Distinguir a retomada de admissão da execução de ferramentas. [Runtime](../../../../packages/opencode/src/schedule/runtime.ts) · [Dispatcher](../../../../packages/positronic-schedule/src/dispatcher.ts) · [Store](../../../../packages/positronic-schedule/src/store.ts) |
| Admissão e placement | `SessionV2.prompt` usa `SessionPlacementGuard` e `SessionAdmission`, grava `session_input` e pede `wake` salvo com `resume: false`. O retry V2 compara sessão, prompt e modo de entrega. O executor local também mantém o guard de placement durante todo o drain. Assim, o inbox suporta `queue`, mas a admissão pela composição atual do servidor pode esperar o drain terminar. | Permitir a gravação enquanto o turno está ativo, conservando a exclusão contra mudança de Location e a barreira de atualização. Provar com a composição real do executor local. [SessionV2](../../../../packages/core/src/session.ts) · [Executor local](../../../../packages/core/src/session/execution/local.ts) · [Regressão do lock](../../../../packages/core/test/session-runner.test.ts) |
| Seleção de entradas | O runner dá preferência a `steer` ao iniciar o drain. Na ramificação `queue`, pode promover uma entrada enfileirada e os steers do corte para o mesmo turno. A preparação, a compactação e a continuação usam o histórico projetado. | Selecionar a origem antes de publicar as promoções, delimitar a cadeia de turnos de uma agenda e decidir com evidência quais entradas continuam elegíveis após falha ou reinício. [Inbox](../../../../packages/core/src/session/input.ts) · [Runner](../../../../packages/core/src/session/runner/llm.ts) |
| Permissões | Os grants legados passam no serviço Effect `ScheduleAuthorization` durante a chamada do adapter. O V2 tem seu runner, registry de ferramentas e serviço de permissões. O wake só identifica a sessão, e o contrato público de prompt não recebe autoridade de agenda. | Transportar proveniência durável com a admissão, recuperar a origem no runner e aplicar a política vigente na execução. [Contexto legado](../../../../packages/opencode/src/schedule/authorization-context.ts) · [Registro de ferramentas V2](../../../../packages/core/src/tool/registry.ts) · [Permissões V2](../../../../packages/core/src/permission.ts) · [Handler de prompt](../../../../packages/server/src/handlers/session.ts) |
| Interfaces | A CLI `schedule add` grava pelo serviço local e aceita `--session`. O HTTP de agenda valida esse ID no serviço legado. O Schedule Workshop usa a API de agenda para listar, detalhar, editar prompt, pausar, retomar, remover, consultar histórico e solicitar retry. | Fazer criação, seleção e alteração do destino V2 passarem pelo mesmo resolvedor no servidor. Mostrar destino, validade da autorização e recibos no Workshop e na CLI. [CLI](../../../../packages/opencode/src/cli/cmd/positronic-schedule.ts) · [HTTP](../../../../packages/opencode/src/server/routes/instance/httpapi/handlers/positronic.ts) · [Workshop](../../../../packages/tui/src/feature-plugins/positronic/schedules/layout.tsx) |

## O que aproveitar do OpenCode

A release 2.x mais recente publicada na data da revisão é a **v2.4.1**,
`6f0514052a3c859894ad01bb14cc14dda1e44b96` (23/11/2026). Foi comparada
com o `dev` em `c85b83eb08c3d2666b842848215325acb282d92b`, consultado
em 25/11/2026. A mudança de referência para automações entrou na v2.4.0
com `62d06fab2233855cc32d7c304f638fd6ea8e301f`. [Release v2.4.1](https://github.com/anomalyco/opencode/releases/tag/v2.4.1) · [Origem da mudança](https://github.com/anomalyco/opencode/commit/62d06fab2233855cc32d7c304f638fd6ea8e301f) · [Comparação dos snapshots](https://github.com/anomalyco/opencode/compare/6f0514052a3c859894ad01bb14cc14dda1e44b96...c85b83eb08c3d2666b842848215325acb282d92b)

| Comportamento upstream verificado | Aplicação ao Positronic |
| --- | --- |
| A automação resolve sessão existente no projeto ou cria filha com ID derivado da ocorrência. Ao adotar uma filha já criada, confere pai, agente, projeto, Location e permissões. | Reusar o princípio de identidade estável e verificação no reaproveitamento. Resolver a sessão criadora para um ID concreto e usar o vínculo durável e a política de delegação do Plano 19 para a filha. [Resolução upstream](https://github.com/anomalyco/opencode/blob/v2.4.1/packages/core/src/automation.ts#L389-L422) |
| A v2.4.1 entrega com `steer`, registra a ocorrência no momento da admissão e usa o último ID registrado para recuperar um wake perdido. Pode coalescer um timer cujo prompt anterior ainda esteja no inbox. O `dev` inspecionado preserva esse caminho de entrega e de wake. | Adotar `queue` no piloto e manter um recibo por ocorrência. Contabilizar admissão e resultado em etapas distintas. Reaproveitar a revalidação de liderança por ocorrência e a ideia de pedir wake para uma entrada comprovadamente pendente. [Entrega v2.4.1](https://github.com/anomalyco/opencode/blob/v2.4.1/packages/core/src/automation.ts#L534-L596) · [Lease e wake upstream](https://github.com/anomalyco/opencode/blob/v2.4.1/packages/core/src/automation.ts#L651-L751) · [Código em dev](https://github.com/anomalyco/opencode/blob/c85b83eb08c3d2666b842848215325acb282d92b/packages/core/src/automation.ts#L527-L588) |
| O upstream mantém configuração e persistência próprias para automações. A linha atual também oferece criação, listagem e remoção a plugins Effect e Promise. | Adaptar pontualmente os padrões acima dentro de `@positronic/schedule`, do adapter de servidor e do inbox local. Manter o histórico por run, os grants vinculados à definição e a superfície `/schedule`. [Schema upstream](https://github.com/anomalyco/opencode/blob/v2.4.1/packages/core/src/automation/sql.ts) · [API de plugins](https://github.com/anomalyco/opencode/pull/65747) |

O commit de automações cruza Core, Schema, Protocol, Server e Client, com
migrações próprias e mudanças de ferramentas. A estratégia é portar os
comportamentos selecionados. Se surgir um commit menor e autocontido, ensaiá-lo
isoladamente e registrar SHA, adaptação e regressão conforme a
[ADR 0001](../../decisions/0001-fork-strategy.md).

## Fase 1 — Destino explícito, compatibilidade e recibos

- [x] Definir no schema e no codec Markdown a ação de prompt com destino
  explícito por geração. Interpretar `wake_session` v1 com `session_id`
  como legado. O destino V2 grava Session ID, chave e raiz canônica do projeto.
  A seleção de “sessão atual” na interface apenas como atalho para gravar seu
  ID estável fica na Fase 5. Combinações ambíguas, campos desconhecidos e
  gerações não suportadas são recusados no codec.
- [x] Definir o resolvedor no servidor. Usar o registro Positronic para a
  identidade e raiz canônica do projeto e `SessionV2` para sessão, projeto e
  placement efetivo. Validar o vínculo entre ambos, inclusive diretório,
  `workspaceID` e revisão de placement quando disponível. O piloto atende
  projetos registrados em placement implicitamente local. Rejeitar alvo
  ausente, arquivado, externo ao projeto, global sem vínculo ou com placement
  explícito sem suporte. `resolveV2Target` implementa o escopo implicitamente
  local; consumidores repetirão a validação no dispatch e no runner nas Fases
  3–4. A exceção legada para sessão global continua restrita ao adapter legado.
- [x] Preservar o cálculo exato do fingerprint v1. Versionar a autorização
  dos destinos V2 abrangendo a ação, o alvo, o escopo canônico, o conteúdo,
  os parâmetros de horário e os grants. Vínculo inválido ou revisão alterada
  muda o fingerprint. A pausa grava marcador persistente que sobrevive à
  retomada; revogação remove os grants e exclusão remove a definição, mantendo
  o histórico. A leitura do Markdown em cada fronteira do dispatcher será
  conectada na Fase 4.
- [x] Persistir de forma aditiva a intenção V2 antes de tocar no inbox.
  Vincular schedule ID, run ID, ocorrência, ação, revisão da definição,
  escopo de autorização, Session ID, Location/placement, ID estável de
  mensagem, `queue` e referência imutável ao payload. Um hash pode comparar
  identidade, mas a recuperação precisa do payload original ou de uma
  referência imutável que o recupere. `recordV2Intent` grava o payload em
  tabela separada e o histórico expõe apenas o hash. Corpo e segredos não
  aparecem em eventos nem no recibo da interface.
- [x] Definir transições condicionais, idempotentes e monotônicas para
  intenção, admissão e resultado. Usar o claim existente para identificar a
  ocorrência, conservar as transições em histórico append-only e manter a
  próxima ocorrência independente. `transitionV2Receipt` usa estágio esperado
  e CAS; repetição idêntica é idempotente. O recibo projeta status e a sequência
  de admissão, sem motivo ou payload sensível. O Plano 18 fornecerá a
  referência de job intermediária.
- [x] Exercitar compatibilidade v1, autorização, leitura, pausa/retomada,
  reindexação, timings, histórico e SQLite anterior. Verificar exclusão da
  definição sem perda do recibo e que registros anteriores não ganham destino
  V2 por migração. Cobrir intenção idêntica/conflictante e impedir retry
  genérico de run com recibo V2. O cancelamento por identidade de runs ainda
  pendentes fica com a recuperação da Fase 4. Registrar o contrato nas ADRs
  0010 e 0020.

Implementação da Fase 1: schema/codec em
[`@positronic/schedule`](../../../../packages/positronic-schedule/src/schema.ts),
fingerprint compatível em
[`authorization.ts`](../../../../packages/positronic-schedule/src/authorization.ts),
recibos SQLite em [`store.ts`](../../../../packages/positronic-schedule/src/store.ts)
e resolvedor servidor em
[`v2-target.ts`](../../../../packages/opencode/src/schedule/v2-target.ts).
Revalidação de fronteira e integração com o runner pertencem às Fases 3–4;
seleção e apresentação pública pertencem à Fase 5.

**Concluída quando** uma fixture anterior continuar elegível pelo mesmo
fingerprint v1 e a mesma identidade reconciliar sua intenção V2 apenas com
o mesmo alvo, revisão, payload e modo. O contrato de recibos já deve ser
suficiente para o Plano 18 modelar o lançamento.

### Etapas que o histórico precisa distinguir

| Etapa do run V2 | Evidência e comportamento |
| --- | --- |
| Intenção gravada | O claim e a intenção identificam a entrega. A ausência de resposta exige leitura por ID antes de repetir qualquer operação. |
| Admitido, pendente | Existe uma entrada no inbox com Session ID, ID de mensagem e sequência de admissão vinculados ao run. Permanece aberto enquanto aguarda promoção. |
| Promovido ou em execução | Promoção durável e cadeia de turnos associadas à origem. Ainda pode haver chamada ao modelo ou ferramenta em curso. |
| Fechado com resultado | Há evidência de término da cadeia atribuível à origem. `succeeded` indica conclusão do trabalho do runner sem erro de sessão. O sucesso semântico de ações externas requer sua própria evidência. |
| Bloqueado, pulado, cancelado ou falhou | Registrar a causa e a etapa. Preservar `blocked` para revisão de política quando cabível e `skipped` para negação terminal do gatilho. Usar cancelamento comprovado antes do efeito e falha confirmada quando houver evidência suficiente. |
| Incerto | Falta evidência de desfecho após promoção ou fronteira de possível efeito. Conservar identidades e recibos para revisão. O runtime não inicia outra execução do mesmo trabalho. |

## Fase 2 — Admissão durante um drain e promoção por origem

Implementação concluída no checkout em 2026-11-25: o drain fixa a Location
sob o guard sem mantê-lo durante a chamada ao provider; o coordenador continua
impedindo mudanças de placement enquanto a execução estiver ativa. A origem
humana ou de agenda é persistida no evento e no inbox, retries exigem a mesma
origem, e a seleção usa um corte único. Steers humanos têm precedência; sem
eles, no máximo uma entrada de agenda é selecionada por turno. Disposições
`blocked` e `skipped` são eventos duráveis e removem entradas da seleção.
Testes cobrem admissão com provider suspenso, placement concorrente, corte,
proveniência, retry conflitante e disposição. A verificação de autorização
específica da definição de agenda continua pertencendo ao adapter das fases
3–4; esta fase fornece a fronteira durável para essa decisão.

- [x] Rastrear o lock e a barreira em `SessionV2.prompt`,
  `SessionExecutionLocal`, `transitionPlacement` e na composição de
  `AppNodeBuilderV1`. Encurtar a exclusão de placement ao necessário para
  fixar a Location e admitir entradas. Preservar ownership por Session ID
  durante o drain, impedir a mudança de placement durante execução ativa ou
  com inbox pendente e serializar validação e gravação contra mudanças
  concorrentes. Reusar `SessionAdmission` para a admissão e a execução.
  [Guard](../../../../packages/core/src/session/placement-guard.ts) · [Composição](../../../../packages/opencode/src/effect/app-node-builder-v1.ts)
- [x] Introduzir proveniência interna durável no inbox e em sua projeção,
  com compatibilidade de replay dos eventos anteriores. O adapter de servidor
  atribui origem e identidade da intenção. A API pública continua recebendo
  prompt e modo de entrega, sem capacidade de associar grants ou forjar
  recibos. Incluir proveniência no teste de equivalência do retry interno.
- [x] Fazer a seleção considerar um corte consistente do inbox antes de
  promover. Promover uma entrada de agenda por turno, sem outro run ou
  entrada humana no mesmo lote. `steer` humano elegível tem precedência;
  `queue` mantém FIFO no limite de ociosidade. Um steer após o corte só
  participa da próxima fronteira segura. Um `queue` que já estava à frente
  da agenda mantém sua vez. Preservar o comportamento atual dos turnos sem
  agenda. Usar a mesma seleção para identificar as entradas afetadas quando
  a preparação de um turno falhar, de modo que o erro aponte para a origem
  que efetivamente teria sido promovida.
- [x] Verificar a elegibilidade antes de promover. Ao recusar em definitivo
  uma entrada ainda pendente, persistir sua disposição e retirá-la da
  seleção de forma consistente, para liberar a fila e conservar o recibo.
  Interrupção e negação de barreira de atualização precisam de tratamento
  distinto de alvo inválido ou grant revogado.
- [x] Cobrir entrada agendada admitida enquanto a resposta humana está
  suspensa no provider, mudança de placement concorrente, barreira fechada,
  duas agendas na mesma sessão, `queue` humano à frente e `steer` concorrente
  à promoção. Atualizar a regressão do lock para preservar a exclusão contra
  mudança de placement e provar a nova admissão durante o drain.

**Concluída quando** a linha V2 estiver presente antes de liberar o turno
já em andamento, o alvo continuar fixo e a promoção produzir um turno com
uma única origem de agenda.

## Fase 3 — Autorização durante a execução e fechamento do run

Implementação concluída no checkout em 2026-11-25: o runner
deriva a origem a partir das entradas promovidas, mantém a identidade durante
as continuações e entrega `scheduleID/runID` ao registro de ferramentas. Os
eventos duráveis `Tool.Called`, `Tool.Success` e `Tool.Failed` carregam essa
proveniência, e o adapter Positronic rejeita uma origem de agenda sem o mesmo
contexto de autorização ou com identidade divergente. Origens mistas não
ganham autoridade implícita e bloqueiam a chamada de ferramenta.

O dispatcher V2 agora admite a ocorrência, mantém o recibo aberto durante a
execução e fecha a transição com resultado ou `uncertain`. A recuperação por
identidade e a observação não bloqueante do dispatcher continuam detalhadas
na Fase 4.

- [x] Dar ao runner um contrato interno para selecionar e transportar a origem
  até a fronteira de ferramenta. O Core possui a fronteira genérica de
  admissão e execução; o fechamento do run continua no adapter do dispatcher.
  O adapter Positronic em `opencode serve` resolve a definição e a política
  vigentes. A composição de Location reutiliza a identidade Effect e a
  árvore de serviços existentes. `@positronic/schedule` continua responsável
  pelo contrato de definição e histórico.
- [x] Revalidar identidade, revisão, condição ativa, revogação, projeto e
  placement na promoção e antes de cada autorização de ferramenta. Combinar
  o escopo do run com a política efetiva da Location, do agente e da
  capability. `deny` explícito prevalece e `ask` fica bloqueado em execução
  autônoma. Preservar gates de operador, inclusive nas ferramentas e nas
  chamadas delegadas que fazem verificações próprias. Qualificar primeiro as
  ferramentas cujo caminho de execução passa por essa fronteira.
- [x] Registrar a origem ativa e a associação do run com as chamadas reais.
  Cobrir materialização de ferramentas, dispatch local, verificações
  internas de ferramentas e capacidades executadas pelo provider. Restringir
  o piloto aos caminhos em que a autorização e o possível efeito podem ser
  atribuídos. Persistir a passagem pela fronteira de possível efeito de modo
  que uma queda entre autorização, chamada e resultado continue
  diagnosticável. A fronteira registra a identidade nos eventos de chamada e
  resultado; revogação e fechamento do recibo dependem do adapter das fases
  3–4.
- [x] Manter grants apenas na cadeia de turnos atribuível ao run. Tratar
  continuação de ferramentas, compactação, overflow e interrupção sem
  inferir origem pelo último texto, pela contagem de turnos ou pelo estado
  global da sessão. Ao entrar um `steer` humano elegível, encerrar a
  autoridade da agenda na fronteira segura e registrar o desfecho com a
  evidência disponível. Uma cadeia de origem ambígua fica suspensa para
  reconciliação. Um turno humano subsequente usa sua própria política.
  Expor o marcador de origem para o Plano 16 adiar a revisão de goal até
  haver entrada humana, quando o revisor estiver disponível.
- [x] Projetar o desfecho com base no término ou na interrupção da cadeia
  de origem, nas falhas e nos recibos de possíveis efeitos. Testar
  resposta final do provider, erro antes da primeira ferramenta,
  `ask`/negação, revogação durante a cadeia e queda com efeito em curso.
  Confirmar que o busy/idle da sessão pode mudar sem fechar o run errado.

**Concluída quando** cada solicitação de ferramenta da fixture puder ser
atribuída à sua origem, com a decisão aplicável e o desfecho consultáveis.
O primeiro turno humano posterior deve operar sem herdar grants da agenda.
A integração com o revisor será exercitada quando o Plano 16 a consumir.

## Fase 4 — Dispatcher V2 e recuperação por identidade

Implementação concluída no checkout em 2026-11-25: o dispatcher consulta o
recibo V2 por `runID` antes de redispatchar, delega a recuperação ao adapter e
mantém um run aberto quando a admissão ainda aguarda wake. A admissão de
recuperação reutiliza o `messageID`, payload, origem, alvo, revisão e escopo
originais; uma entrada já existente é consultada por identidade em
`SessionV2.input`. Wakes recuperados são executados em fibra escopada com o
mesmo contexto de autorização, sem bloquear o tick.

O lease por HOME é verificado pelo loop do servidor e novamente pelo
dispatcher antes de claims e recuperação. Claims, transições condicionais e
IDs estáveis impedem que um dono antigo finalize um estado novo. No startup,
runs legados ainda abertos são marcados como `uncertain`, mas runs V2 com
recibo permanecem abertos para reconciliação; uma cadeia V2 promovida ou com
possível efeito nunca é repetida automaticamente e passa a `uncertain` quando
não há evidência de execução ativa. A recuperação continua conservadora para
payload, autorização, alvo, sessão e projeto alterados. Testes cobrem wake
pendente, preservação do run V2 no startup, lease, identidade e não-replay.

- [x] Acrescentar um ramo V2 ao dispatcher existente. Fixar a intenção,
  validar o alvo e a definição, admitir internamente via `SessionV2.prompt`
  com `delivery: "queue"` e `resume: false`, gravar o recibo e solicitar
  `SessionExecution.wake` se a entrada estiver pendente e elegível. Confirmar
  que outros wakes da sessão também respeitam a elegibilidade da entrada,
  inclusive no intervalo entre a admissão e a gravação do recibo. Nesse
  intervalo, manter a entrada de agenda pendente e liberar a seleção de
  trabalho humano elegível. Se só houver trabalho aguardando recibo,
  encerrar o drain até o próximo wake.
- [x] Usar o lease por HOME e verificar a posse por ocorrência antes de
  iniciar a entrega. Tornar as transições de run resistentes a troca de
  dono durante um tick. A exclusão em memória só coordena um processo.
  Combinar claims, transições condicionais e IDs estáveis para que o antigo
  dono não avance um estado mais novo nem crie uma segunda entrada. Evitar
  segurar o tick esperando o modelo; runs admitidos são observados e
  reconciliados enquanto o dispatcher continua processando ocorrências.
- [x] No startup e na perda de resposta, consultar `session_input` pela
  mensagem original e recuperar o recibo exato. Antes da admissão, repetir
  somente a intenção idêntica e ainda autorizada. Depois da admissão, emitir
  novo wake apenas se a entrada continuar pendente e elegível. Depois da
  promoção, reconciliar por evidência durável e marcar como incerto quando
  faltar desfecho. Manter a recuperação conservadora dos runs legados.
- [x] Definir retry explícito por etapa. Um bloqueio comprovadamente anterior
  à entrega pode reutilizar o run sob as condições de identidade da Fase 1.
  Uma revisão ou payload alterado requer intenção nova e vinculada quando
  houver necessidade de reapresentar o trabalho. Um run V2 promovido ou com
  possível efeito permanece consultável e segue reconciliação. O retry
  legado com confirmação de possível duplicata fica restrito ao contrato
  que já o oferece.
- [x] Testar interrupção após claim, intenção, admissão, recibo, promoção,
  autorização de ferramenta e antes de gravar o desfecho. Reiniciar no mesmo
  HOME de fixture, incluindo perda de lease e falha na gravação do recibo.
  Medir linhas no inbox, mensagens projetadas, pedidos ao provider e chamadas
  de ferramenta. Verificar se uma agenda removida ou pausada deixa recibos
  legíveis e se a primeira consulta de recuperação usa o ID original.

**Concluída quando** a perda do wake for recuperável e uma ocorrência que já
possa ter produzido efeitos não for executada novamente no restart ou em
retry de transporte. A retomada de um run não altera o calendário de outro.

## Fase 5 — CLI, HTTP, TUI e piloto em sessão existente

- [x] Acrescentar ao HTTP de agenda a seleção de destino verificado e os
  campos de histórico necessários. Usar a mesma validação para criação e
  alteração e preservar a comparação com a definição esperada no fluxo de
  edição. Distinguir alvo inválido, fora do escopo ou desatualizado; apresentar
  também barreira fechada e conflito de tentativa. Regenerar clientes via
  `bun run generate` em `packages/client` se houver mudança no Protocol
  público ou no HttpApi de `packages/server`.
- [x] Ligar a CLI ao servidor para seleção e mutação do destino V2.
  Manter as invocações legadas, incluindo histórico por ID. Exibir no
  formato humano e JSON a geração, Session ID, estado de autorização e
  recibos aplicáveis. Conferir o caminho de `/schedule-add` com o
  [template existente](../../../../packages/opencode/src/command/template/positronic/schedule-add.txt)
  e usar o resolvedor para a sessão criadora ou outro alvo elegível.
- [x] Estender o Schedule Workshop com seleção de destino da sessão atual ou
  de outra sessão do mesmo projeto. Mostrar o estado da definição e os runs
  em espera, em execução e fechados. Permitir consultar o vínculo agenda →
  run → sessão/mensagem e explicar por que a operação de retry está ou não
  disponível. Conservar o fluxo de edição concorrente do Workshop.
  Consultar status e histórico sem iniciar execução ou solicitar wake.
- [x] Qualificar o fluxo público num `opencode serve` isolado, com HOME
  temporário, projeto registrado e provider/ferramenta de fixture. Exercitar
  uma ocorrência de horário único com sessão ociosa e ocupada. Conferir
  cron, intervalo, leitura v1 e operações de agenda já existentes nas
  regressões do pacote. Registrar os IDs e conferir a evolução do mesmo
  run no HTTP, CLI e TUI.
- [x] Ensaiar a desativação em fixture isolada. Identificar e pausar as definições com destino
  V2, reconciliar entradas pendentes pela identidade original e conservar
  histórico e recibos.
  Antes de voltar a uma versão anterior, verificar em uma cópia a leitura
  dos bancos pela versão de destino e impedir que ela promova uma entrada
  V2 cujo contrato já não reconheça. Drenar ou cancelar entradas V2
  pendentes por uma operação suportada no runtime que entende sua origem.
  Se a versão anterior não ler os schemas em segurança, ensaiar restauração
  de um backup coerente dos dois domínios de estado e registrar a janela de
  dados afetada. O store agora oferece `cancelV2Run`, operação atômica por
  `run.id` que fecha o recibo como `cancelled` e o run como `skipped`, sem
  apagar a definição pausada ou seu histórico. A regressão copia o domínio de
  agendas para uma nova HOME e confirma a restauração do estado e do recibo.
  A leitura por uma versão anterior real e a janela de dados de uma instalação
  operacional continuam sendo ação do operador.
- [x] Atualizar o guia da capability e as ADRs conforme o contrato entregue.
  Regenerar e verificar o catálogo de patches se houver mudanças em fontes
  incorporadas. Registrar a revisão, os resultados e as limitações no fim
  deste plano. Qualificação em release instalada fica vinculada a um escopo
  de instalação autorizado e à identificação da implantação. O guia gerado de
  `experimental.positronic.schedule.*` agora inclui `cancel-v2-run`; as ADRs
  0010, 0020 e 0036 registram o contrato de destino V2, a desativação por
  identidade, a proteção contra promoção por contrato desconhecido e o limite
  entre evidência de checkout e qualificação operacional.

**Concluída quando** a mesma ocorrência puder ser criada, autorizada,
entregue e acompanhada até o resultado pelas superfícies existentes de
agenda, com prova de recuperação e de compatibilidade v1. Esta é a entrega
do destino em sessão existente.

## Fase 6 — Uma sessão filha por ocorrência

- [x] Consumir a criação idempotente e a relação durável pai–filha
  qualificadas no Plano 19. Validar o vínculo do pai com o projeto,
  Location e revisão autorizados. A política de delegação do Plano 19
  define agente elegível, profundidade e concorrência.
- [x] Gravar a intenção de criação com o run ID e a identidade prevista da
  filha antes da criação. Ao reencontrá-la, conferir pai, run, agente,
  projeto, placement e vínculo de delegação. Registrar a filha no recibo da
  mesma ocorrência antes de admitir o prompt. Resolver a corrida entre
  pausa/revogação e criação sem perder a trilha da filha já criada.
- [x] Aplicar a autoridade da agenda dentro do escopo delegável e da
  política atual da filha. Revalidar na promoção e em cada autorização de
  ferramenta. Usar o mesmo modelo de encerramento, cancelamento e
  incerteza da sessão existente. A observação do pai segue o contrato de
  relatório do Plano 19.
- [x] Estender a seleção e o histórico nas superfícies existentes para
  mostrar pai e filha por run. Exercitar queda entre criação e recibo,
  após recibo e antes da admissão, e depois da admissão. Cobrir conflitos
  de adoção, pai indisponível, revogação e sessão filha com possível efeito.
  Comprovar uma única filha e uma única admissão por ocorrência.

**Concluída quando** duas ocorrências distintas tiverem filhas diferentes
e a recuperação de uma mesma ocorrência reencontrar a filha e seu recibo
originais, com a política de delegação e a autorização de agenda aplicadas
nos caminhos exercitados.

### Execução da Fase 6 — 2026-11-26

O runtime V2 agora cria uma filha por ocorrência `wake_session`. O ID da filha
é derivado do `run.id`, a intenção grava pai e filha no recibo antes da criação,
e `SessionV2.create({ exact: true, parentID })` adota a mesma identidade após
uma queda. A criação herda agente e modelo do pai; o runtime confere pai,
projeto, diretório e identidade do recibo antes de admitir o prompt. A
admissão, promoção, autorização de ferramenta e wake passam a usar a filha.

O recibo público continua sem payload e passou a expor opcionalmente
`parentSessionID` e `childSessionID`. O vínculo pai–filha é persistido no
schema da sessão (`parent_id`), sem uma segunda tabela concorrente. A política
do piloto é conservadora: a filha herda somente a autoridade já autorizada da
agenda e o contexto do pai; a superfície geral de delegação, limites de
concorrência e observação do Plano 19 continuam fora desta entrega.

Checks com Bun 1.4.2: `packages/core` — `bun typecheck`;
`packages/opencode` — `bun typecheck` e o piloto HTTP V2 de sessão ociosa e
ocupada, 1/1; `packages/positronic-schedule` — `bun test test/`, 44/44. O
piloto confirmou duas ocorrências com filhas diferentes, ambas ligadas ao
mesmo pai, e execução na filha ocupada/ociosa. A recuperação por identidade é
protegida por typecheck e pelos testes de recibo idempotente; uma queda real
entre criação e recibo requer fixture de restart do Plano 19.

### Revisão de código — 2026-11-26

Revisão dos deltas de runtime, persistência, superfícies e testes registrados
pelas fases 1–6. Foi corrigida uma lacuna no recovery da Fase 6: a queda após
gravar a intenção e antes da criação da filha agora permite criar/adotar a
filha pelo ID previsto, somente enquanto o recibo ainda está em
`intent-recorded`. Se a filha já existir, sua relação pai, projeto, diretório,
agente e modelo são conferidos antes da admissão. Filha ausente depois de uma
etapa posterior à intenção continua incerta e não reinicia execução.

Verificação após a correção: `packages/opencode` — `bun typecheck` e piloto
HTTP V2 ocioso/ocupado, 1/1; `git diff --check`. A matriz de queda após criação,
após recibo e após admissão ainda precisa de fixture de restart real; não foi
considerada provada por esta revisão.

### Integração com o Plano 19 — 2026-11-26

A Etapa 6 do Plano 19 faz a filha da ocorrência passar por `SessionDelegation.open` e `admit`, com o mesmo `childSessionID` e `messageID` derivados de `run.id`. O recibo em `schedule_v2_receipts` permanece a autoridade da ocorrência. O estágio `promoted` espera `promoted_seq` no inbox. Recovery de entrada já promovida não pede wake. Cancelamento do run usa `del_<run>` para a filha. Grants ficam no teto delegável. A revisão do goal do pai espera enquanto a delegação ocupa o slot. O piloto HTTP ocioso/ocupado desta fase não foi repetido nesta integração.

Na revisão da TUI, o piloto em processo `V2 schedule pilot` foi reexecutado
em `7eee6f1df709` com Bun 1.4.2 e HOME temporário. A criação e a consulta do
run responderam. O run ocioso terminou em `failed` com
`V2 delegation service is unavailable`, antes de provar a admissão na filha
ou chegar ao cenário ocupado. O runtime depende de `SessionDelegation` e
`SessionExecution` no mesmo grafo. A composição e o piloto precisam ser
verificados antes de usar uma nova ocorrência V2 como evidência de ponta a
ponta no painel. A matriz de restart e a qualificação da release instalada
ficaram registradas como abertas nesta data. A revisão de 2026-12-26 encerra
a qualificação de release como tarefa deste plano e mantém a matriz de restart
como limite de evidência, fora da Fase 5. [Runtime](../../../../packages/opencode/src/schedule/runtime.ts) · [Piloto da agenda](../../../../packages/opencode/test/server/httpapi-positronic-schedule.test.ts) · [Plano 23](23-POSITRONIC_TUI_ACTIVITY_PANEL_PLAN.md)

### Revisão contra o checkout — 2026-12-26

A Fase 5 fica encerrada como entrega de checkout. CLI, HTTP e Workshop
selecionam a sessão existente como pai. A ocorrência não executa nessa sessão:
a Fase 6 entrega uma filha `ses_schedule_<run>` por ocorrência. Não há trabalho
aberto para voltar a injetar o prompt na sessão selecionada.

Dois itens que mantinham a fase aberta deixam de ser tarefas deste plano:

- A qualificação da release instalada descrita em 2026-11-25 cita a unidade
  `positronic-broker-native.service`, uma build com Bun 1.4.2 e uma janela na
  instalação daquela data. Instalação e TUI seguiram nos Planos 26, 27, 29,
  30 e 31. Repetir aquele roteiro não qualifica o produto atual.
- A leitura dos bancos por um binário anterior e o rollback operacional contra
  esse binário não têm um alvo de downgrade definido para esta entrega.
  `cancelV2Run` e a restauração de uma cópia coerente da HOME permanecem no
  checkout e nos testes do pacote.

A matriz de queda do processo foi fechada em 2026-12-26 com dois `opencode
serve` no mesmo `POSITRONIC_HOME` e no mesmo `OPENCODE_DB`. O primeiro
processo grava o estágio e encerra com SIGTERM. O segundo só recupera. A
prova está em `packages/opencode/test/cli/positronic-schedule-v2-restart.test.ts`.

- Com o recibo em `intent-recorded`, sem filha e com filha ainda não admitida,
  o segundo processo deixa uma filha e uma entrada de inbox. Não cria outra.
- Com admissão pendente, a recuperação não grava uma segunda entrada.
- Com a ocorrência já promovida, o run vai para `uncertain` e a entrada
  continua sendo uma.
- Se o recibo já está em `admitted` ou além e a entrada do inbox não está
  visível, o run vai para `uncertain` e não é admitido de novo. O recibo da
  agenda fecha a cada chamada; o inbox fica na transação da sessão.

`POSITRONIC_SCHEDULE_V2_HALT_AFTER` existe só para o teste parar o primeiro
processo num estágio durável. Nesse processo a recuperação não avança o
recibo. Bun 1.4.2: o teste passou em 221 s, 31 asserções. A Etapa 7 do Plano
19 continua aberta pelo piloto de delegação no serve. Não reabre a Fase 5.

O piloto que em 2026-11-26 terminou com `V2 delegation service is unavailable`
foi a composição daquela fixture, sem `SessionDelegation` no grafo. O ramo
permanece no runtime para esse caso. O teste `V2 schedule pilot delivers to an idle session and waits behind an occupied session`
exige duas filhas distintas do mesmo pai, com a sessão ociosa e a ocupada em
`succeeded`. Esta revisão não reexecutou a suíte.

O Workshop mostra geração, estágio, `sessionID` do recibo e a mensagem. Esse
`sessionID` é a filha. Pai e filha estão no recibo e no painel de atividades.

## Verificações e registro de execução

Executar suítes afetadas com **Bun 1.4.2**, a partir dos respectivos pacotes.
Reusar resultados que permaneçam válidos para o mesmo artefato e ambiente.

| Fases | Verificações de partida |
| --- | --- |
| 1 e 4 | `packages/positronic-schedule` — `bun test test/`, incluindo cron, store, dispatcher e policy. |
| 2 e 3 | `packages/core` — `bun test test/session-prompt.test.ts test/session-execution-admission.test.ts test/session-runner.test.ts test/permission.test.ts`. Selecionar também os testes de tool registry e replay se essas fronteiras mudarem. |
| 4 e 5 | `packages/opencode` — `bun test test/server/httpapi-positronic-schedule.test.ts test/server/httpapi-v2-location.test.ts test/update-admission-session.test.ts` e fixture ponta a ponta com o dispatcher de `serve`. |
| 5 e 6 | `packages/tui` — `bun test test/feature-plugins/positronic/schedule-workshop.test.tsx`. Rodar `bun typecheck` nos pacotes afetados de cada fase. Usar `check:arch` e `positronic-fork.py catalog` / `verify` conforme as fontes e fronteiras alteradas. |

[ADR 0010 — Agendas](../../decisions/0010-schedules.md) · [ADR 0020 — Autorização por run](../../decisions/0020-schedule-run-authorization.md) · [ADR 0036 — Dispatch](../../decisions/0036-scheduled-dispatch.md) · [Avaliação de features do OpenCode](../../reports/POSITRONIC_OPENCODE_FEATURE_EVALUATION_2026-11-25.md)

A revisão de 25/11/2026 conferiu fontes locais e upstream. A evidência de
execução será preenchida conforme cada fase for implementada.

### Execução da Fase 5 — 2026-11-25

Implementação parcial no checkout, registrada neste commit. O HTTP aceita
destino discriminado V2 na criação e em `PUT .../:name/target`; as duas
operações usam o mesmo resolvedor de sessão/projeto/placement. A edição usa
snapshot esperado e a mudança de destino invalida a aprovação anterior.
Listagem HTTP inclui destinos e sessões V2 elegíveis, sem solicitar wake, e o
histórico expõe o recibo existente.

O Schedule Workshop ganhou seleção nativa baseada na lista de sessões elegíveis,
edição do destino, exibição da geração e do vínculo run → sessão/mensagem. A
CLI mantém as invocações legadas e possui criação/alteração V2 pelo servidor,
além de exibir geração, sessão, autorização e recibos em texto ou JSON. O
cliente gerado foi atualizado para o contrato HTTP.

Nesta data a Fase 5 permanece aberta. A implementação das três superfícies e o
ensaio de desativação em fixture estão entregues, mas o rollback/compatibilidade
com uma versão anterior instalada e a qualificação da release instalada ainda
estão abertos. A [revisão de 2026-12-26](#revisão-contra-o-checkout--2026-12-26)
encerra esses dois itens e marca a fase como entrega de checkout. O piloto HTTP passa em sessão ociosa e ocupada, incluindo a
espera/reconciliação da sessão ocupada; durante a correção foi necessário
sincronizar a carga do plugin de providers e recarregar o catálogo antes de
resolver o modelo V2. A ocorrência pública também foi executada por um
`opencode serve` em subprocesso, com HOME temporário, sessão criada pelo
servidor e provider de TestLLM. A CLI criou a agenda e consultou o histórico;
HTTP e o adaptador usado pela TUI consultaram o mesmo `schedule.id`, `session.id`
e `run.id`, que terminou em `succeeded`. A ocorrência V2 recebeu margem de três
segundos antes do horário para evitar que a inicialização do fixture isolado
consuma a janela de disparo. Cron, intervalo, leitura v1 e operações legadas
continuam cobertos pela suíte completa do pacote. A regressão de desativação
pausa a definição V2, cancela a entrada pendente pelo `run.id` original,
preserva o `schedule.id`, o histórico e o recibo, e restaura a cópia coerente.
O recovery já recusa identidade, revisão, alvo ou payload incompatíveis antes
de promover; não foi feita leitura por binário anterior nem alterado estado
operacional de uma release instalada.

Checks executados neste checkout com Bun 1.4.2: `packages/positronic-schedule`
— `bun test test/`, 44/44; `packages/tui` —
`schedule-workshop.test.tsx`, 13/13; `packages/core` —
`session-prompt.test.ts`, 28/28 (evidência anterior ainda válida); `packages/opencode`
— `httpapi-positronic-schedule.test.ts` e `cli/positronic-schedule.test.ts`,
11/11. A suíte confirma rejeição de
alvo V2 indisponível antes da persistência, listagem de sessões elegíveis sem
wake, invalidação da autorização ao trocar o destino, conflito de snapshot
obsoleto, preservação de recibo em cópia e o piloto V2 concluindo no mesmo run
com sessão ociosa e ocupada. O teste público cria uma sessão no `serve`, cria a
agenda pela CLI, aguarda o dispatcher e verifica o mesmo run por HTTP, CLI e
TUI API. `bun typecheck` passou em `packages/opencode`,
`packages/positronic-schedule` e `packages/tui` (e a
evidência anterior de `packages/core` permanece válida); `git diff --check`
passou após este registro. O rollback/compatibilidade com versão anterior e a
qualificação em release instalada ainda estão pendentes.

**Ação do operador — release instalada:** em uma janela autorizada, identificar
launcher, unidade `positronic-broker-native.service`, versão servida, HOME,
projetos, MCPs e sessões ativas; construir uma release com Bun 1.4.2 em um
diretório temporário único; revisar `build.json` e o registro de build; parar a
unidade, instalar a release explícita preservando os caminhos configurados e o
backup, iniciar a unidade e conferir versão, health, MCP e TUI reaberta. Se a
qualificação falhar, restaurar o backup/release anterior pelo instalador. Esta
etapa requer intervenção no host da instalação e permanece sem execução neste
checkout.

**Ação do operador — compatibilidade e rollback da desativação:** em uma cópia
coerente da HOME Positronic e do estado da sessão, abrir os bancos com a
versão de destino e confirmar que ela lê o schema; iniciar a runtime de destino
com a definição V2 pausada e verificar que um recibo de contrato desconhecido
fica bloqueado, sem promoção. Pela runtime que entende a origem, drenar ou
cancelar cada entrada V2 pendente usando o `schedule.id`/`run.id` original e
guardar a saída de histórico. Se a leitura falhar, não iniciar o dispatcher:
restaurar conjuntamente o backup da HOME de agendas e o domínio de estado das
sessões, registrar o intervalo entre o último backup coerente e a restauração,
os IDs afetados e o resultado da reabertura. Não executar esse procedimento
contra a instalação ativa sem uma janela autorizada e sem confirmar a identidade
da release, HOME, projetos e serviço.

**Registro documental e de procedência — 2026-11-25:** `bun run
docs:capabilities` regenerou `docs/capabilities/schedule.md` e o índice; `bun
run docs:capabilities:check` passou sem drift. A alteração do contrato tocou a
fonte gerenciada da família `scheduled-dispatch`; `python3
positronic/scripts/positronic-fork.py catalog` regenerou o catálogo completo
(28 patches, 1.603 caminhos, 7.407 fontes gerenciadas), e `verify`/`check:arch`
passaram com cobertura de ADR, testes, fontes e fronteira de dependências.
`git diff --check` também passou. A documentação não qualifica uma release
instalada: a identidade da implantação, HOME, versão servida, sessões, MCP e
janela autorizada continuam obrigatórias antes de qualquer instalação,
desativação ou rollback no host.

| Entrega | Ambiente e revisão | Evidência |
| --- | --- | --- |
| Sessão existente (fases 1–5) | Encerrada no checkout em 2026-12-26. A sessão selecionada é o pai. | HTTP, CLI e Workshop; cancelamento V2 e cópia coerente da HOME. Leitura por binário anterior deixa de ser tarefa deste plano. |
| Sessão filha (fase 6) | Entregue no checkout em 2026-11-26. A matriz de restart foi provada em 2026-12-26. | Filha por `run.id`, pai e filha no recibo, uma admissão por ocorrência e `uncertain` quando o inbox da ocorrência já promovida ou admitida não está visível. |
| Release instalada de 2026-11-25 | Fora deste plano desde 2026-12-26. | O roteiro daquela data não qualifica o produto atual. |

### Contrato do total do histórico — 2026-11-27

A leitura do histórico da agenda é limitada e, desde 27 de novembro de 2026,
a rota `GET /experimental/positronic/schedule/:name/runs` devolve `total` ao
lado da lista. O total é a contagem de ocorrências da agenda no store, e o
painel de atividades o usa para declarar o que o limite deixou de fora em vez
de mostrar uma lista truncada como o histórico inteiro. A regra vive no
cliente (`omittedByBound`, no painel) e a contagem no produtor
(`ScheduleStore.countRuns`), e a resposta do servidor exige o total.

A evidência está no [Plano 23](23-POSITRONIC_TUI_ACTIVITY_PANEL_PLAN.md),
na Fase 4: `packages/positronic-schedule` `test/store.test.ts` (25 testes)
cobre a contagem e `packages/opencode`
`test/server/httpapi-positronic-schedule.test.ts` cobre o `total` na
resposta. A HttpApi pública do cliente não mudou: o grupo experimental da
agenda não é parte do contrato gerado de `packages/client`.
