# Plano 19 — Delegação V2 e subagentes em segundo plano

**Encerrado no checkout em 2026-12-26.** O catálogo V2
inclui as ferramentas de delegação. Uma sessão pai pode aguardar o resultado de uma tarefa
ou pedir explicitamente execução em segundo plano, receber um handle antes do
término e continuar seu próprio trabalho. O vínculo, a autorização, o
cancelamento e o resultado devem sobreviver à perda da resposta ou ao reinício
do servidor. O piloto usa uma tarefa por filha, no mesmo projeto e na mesma
Location implicitamente local do pai.

## Entregas e dependências

- [x] **Revisão do plano.** Conferir os Planos 15–18, o checkout e as mudanças
  de referência do OpenCode.
- [x] **Etapa 1 — Vínculo durável e criação exata.**
- [x] **Etapa 2 — Agentes elegíveis, limites e autoridade efetiva.**
- [x] **Etapa 3 — Ferramenta V2, execução e espera.**
- [x] **Etapa 4 — Estado, resultado e consulta pelo pai.**
- [x] **Etapa 5 — Cancelamento, reinício e desativação.**
- [x] **Etapa 6 — Integração com a agenda e o goal.**
- [x] **Etapa 7 — Piloto pelo servidor, ADR e registro.**

O piloto usa uma única intenção por chamada, profundidade máxima de um nível
e uma filha ativa por pai. A Etapa 2 fecha o teto agregado do servidor e o prazo
absoluto de execução. A Etapa 3 define o prazo de espera. Retomar uma filha com outra tarefa,
delegação entre projetos, workspace explícito, execução distribuída, wake
automático do pai, migração de baseline e painel novo da TUI ficam para trabalho
posterior. O [Plano 23](23-POSITRONIC_TUI_ACTIVITY_PANEL_PLAN.md) poderá
consumir o contrato verificado de observação.

### Evidência dos Planos 15–18

| Plano | Estado verificado e consequência para a delegação |
| --- | --- |
| 15 — Agenda V2 | Fases 1–6 entregues no checkout e o plano foi arquivado em 2026-12-26. A sessão escolhida é o pai, e a ocorrência executa na filha. A matriz de restart foi provada com um segundo `opencode serve`: uma filha e uma admissão por ocorrência, e `uncertain` quando o inbox já não está visível. O piloto de delegação no serve foi registrado em 2026-12-26. [Plano 15](15-POSITRONIC_SCHEDULE_V2_TARGETS_PLAN.md#revisão-contra-o-checkout--2026-12-26) |
| 16 — Goals | Etapas 1–8 concluídas no checkout. O adapter de ociosidade revisa a última cadeia humana elegível, controla revisão e orçamento por sessão e tem origem interna `goal`. O piloto original não detecta trabalho delegado pendente. Adiar a revisão do pai enquanto sua delegação estiver aberta, manter a contabilidade por Session ID e aplicar a mesma verificação na recuperação de continuações pendentes. [Plano 16](16-POSITRONIC_V2_GOAL_CONTINUATION_PLAN.md#registro-de-execução) · [ADR 0009](../../decisions/0009-goals.md) |
| 17 — Shell V2 | Supervisor local, recibo durável, consulta e cancelamento pelo dono e entrega terminal sem wake. Timeout de espera pode devolver handle no modo optante. Um processo com resultado incerto não é relançado. Reusar a distinção entre espera, trabalho em andamento e término confirmado. O ciclo da filha fica no coordenador V2. [Plano 17](17-POSITRONIC_V2_BACKGROUND_SHELL_PLAN.md#registro-de-execução) · [ADR 0058](../../decisions/0058-v2-background-shell.md) |
| 18 — Shell fixo | O run de `fixed_shell` tem intenção e job próprios, dono `schedule`, aprovação da revisão literal e slot por agenda. Falha de leitura do recibo conserva o slot. A execução ocorre sem inbox, sessão filha ou chamada ao modelo. Reusar o critério de manter uma reserva quando a presença de trabalho não puder ser descartada. O job e a aprovação do comando fixo seguem o fluxo próprio. [Plano 18](18-POSITRONIC_SCHEDULE_FIXED_SHELL_PLAN.md#registro-de-execução) · [ADR 0020](../../decisions/0020-schedule-run-authorization.md) |

### Pontos de integração no checkout

| Área | Estado em `39063d81b682` |
| --- | --- |
| Catálogo e legado | O registry legado oferece `task` e tem limite de profundidade, modo optante, reaproveitamento de sessão e permissões derivadas. O helper legado copia denies e regras de diretório externo da sessão pai e avalia o agente filho. A interseção exigida pelo V2 é trabalho deste plano. O catálogo V2 ainda lista `task` como TODO. `BackgroundJob` mantém estado no processo. [Task legado](../../../../packages/opencode/src/tool/task.ts) · [Permissões legadas](../../../../packages/opencode/src/agent/subagent-permissions.ts) · [Catálogo V2](../../../../packages/core/src/tool/builtins.ts) · [BackgroundJob](../../../../packages/core/src/background-job.ts) |
| Sessão e adoção | `SessionV2.create({ exact: true, parentID })` grava `parent_id`. A adoção exata compara diretório, workspace, agente e modelo do evento de criação. O chamador ainda precisa conferir o pai, o projeto e o placement efetivo. O dispatcher de agenda já faz verificações próprias. A coluna `parent_id` representa a árvore, enquanto intenção, autoridade e resultado exigem registro próprio. [SessionV2](../../../../packages/core/src/session.ts) · [Schema SQLite](../../../../packages/core/src/session/sql.ts) · [Runtime da agenda](../../../../packages/opencode/src/schedule/runtime.ts) |
| Agenda e recuperação | Em `wake_session` com alvo V2, o runtime resolve a sessão gravada como pai e cria a filha. O contrato atual do destino não distingue, em um campo próprio, executar na sessão gravada ou criar filha. A descrição histórica do Plano 15 para sessão existente precisa ser conferida com o comportamento do dispatcher e das superfícies. Na recuperação de uma filha já encontrada, `validChild` só compara pai, projeto e diretório. No ramo de criação, o recibo pode avançar a `promoted` antes de o runner promover a entrada. A prova de promoção é a sequência do inbox. [Runtime da agenda](../../../../packages/opencode/src/schedule/runtime.ts) · [Resolvedor](../../../../packages/opencode/src/schedule/v2-target.ts) · [Schema da agenda](../../../../packages/positronic-schedule/src/schema.ts) |
| Execução e ociosidade | O coordenador global serializa por Session ID e permite pai e filha em paralelo. `wake` é consultivo e drena entradas elegíveis. `resume` pode forçar uma chamada ao provider. O runner publica `idle` em finalização, inclusive nos caminhos de falha ou interrupção. `SessionV2.wait` tem rota V2, mas ainda responde indisponível. [Executor local](../../../../packages/core/src/session/execution/local.ts) · [Coordenador](../../../../packages/core/src/session/run-coordinator.ts) · [Runner](../../../../packages/core/src/session/runner/llm.ts) · [SessionV2](../../../../packages/core/src/session.ts) |
| Proveniência e ferramentas | O inbox reconhece `human`, `schedule` e `goal`, compara a origem no retry e conserva a sequência de promoção. A rota pública recebe prompt, ID, modo e `resume`. O registry bloqueia origem ambígua, mas filtrar ferramentas na materialização só controla a oferta ao modelo. A autorização do piloto precisa alcançar o dispatch e as verificações internas de cada ferramenta habilitada. [Schema do inbox](../../../../packages/schema/src/session-input.ts) · [Origem de execução](../../../../packages/core/src/session/execution-origin.ts) · [Registry V2](../../../../packages/core/src/tool/registry.ts) · [Handler HTTP](../../../../packages/server/src/handlers/session.ts) |

### Referência upstream

O OpenCode passou a devolver o ID da filha imediatamente e a enviar reportes a
cada ociosidade. A correção posterior passou a classificar o reporte pelo
trabalho ainda pendente. O Positronic aproveita o retorno antecipado e essa
classificação no modo optante. O piloto mantém a espera explícita, entrega um
resultado terminal durável e deixa o pai consumir esse resultado em seu
próprio ritmo. Portar a lógica pertinente conforme a ADR 0001 e ensaiar
isoladamente qualquer candidato a cherry-pick. [PR #63382](https://github.com/anomalyco/opencode/pull/63382) · [SHA 66e2fb94b148](https://github.com/anomalyco/opencode/commit/66e2fb94b1481bae3884df36e590cb2f3edef86b) · [Correção 46b7916ab7b5](https://github.com/anomalyco/opencode/commit/46b7916ab7b5820e97dfb7b8bfe7a6ed94962b50) · [ADR 0001](../../decisions/0001-fork-strategy.md)

## Etapa 1 — Vínculo durável e criação exata

- [x] Definir o registro de delegação no domínio de Session, com persistência
  coerente com o estado V2. Reservar antes da criação o ID da intenção, pai,
  filho previsto, primeiro message ID, origem, projeto, Location, revisão
  de placement quando aplicável, agente, modelo, modo, prazo e referência
  protegida ao payload original. A origem discrimina a chamada de ferramenta
  do run de agenda. Fixar a identidade interna da chamada por pai, mensagem
  assistente e tool-call. Para agenda, conservar a identidade emitida pelo run.
- [x] Reusar `SessionV2.create` e `parent_id`. Verificar dono, projeto, pai,
  diretório canônico, workspace, placement, agente e modelo na criação e na
  adoção. Reservar e validar sob a exclusão necessária para criação,
  concorrência e mudança de placement. Manter essa exclusão curta, antes de
  aguardar o provider. O mesmo pedido reconcilia o vínculo existente. Mudança
  de payload, modo, agente, escopo ou dono sob o mesmo ID é conflito.
- [x] Definir transições condicionais para intenção registrada, filha vinculada,
  entrada admitida, execução iniciada e terminal. Separar o pedido de
  cancelamento da confirmação e a entrega do resultado do término da filha.
  Fechar a relação entre migração, replay, projeção e exclusão. Preservar a
  leitura de sessões antigas com `parent_id` e reconhecer filhas de agenda
  anteriores por seus recibos originais, sem reconstruir autoridade pela árvore.
- [x] Provar migração aditiva e reabertura, duas criações simultâneas da mesma
  intenção, conflito contra outro pai e contra sessão preexistente divergente,
  além da corrida com arquivamento ou mudança de placement.

**Concluída quando** retries concorrentes retornarem a mesma filha, e cada
conflito falhar antes de admitir entrada ou iniciar execução.

## Etapa 2 — Agentes elegíveis, limites e autoridade efetiva

- [x] Resolver o agente elegível na Location. Exigir autorização de delegação
  para o agente solicitado. Fixar um nível de profundidade, um slot por pai,
  teto agregado de filhas ativas e prazo absoluto de execução. Reservar o slot
  atomicamente com a intenção. Uma operação repetida usa sua reserva. Uma
  nova operação acima do limite recebe recusa estruturada. Sessões com
  presença de trabalho incerta conservam a reserva até reconciliação.
- [x] Gravar o teto de autoridade da intenção e intersectá-lo com a autoridade
  delegável atual do pai, as regras da filha e a política efetiva da Location
  em cada ação. `deny` prevalece e `ask` fica bloqueado no piloto. Grants
  específicos, autorizações de operador e permissões salvas de outra sessão
  só valem se a fronteira documentada admitir sua transferência. A primeira
  entrega aceita delegação geral iniciada por cadeia humana inequívoca.
  O adapter da agenda usa sua revisão e escopo próprios na Etapa 6.
- [x] Atribuir origem interna à entrada inicial da delegação geral, ligada à
  intenção persistida. Preservar a origem `schedule` e o par
  `scheduleID/runID` para agenda. Resolver o contexto a partir da identidade
  durável no runner. Revalidar antes da promoção e da ferramenta, inclusive
  depois de revogação. Cobrir materialização, dispatch e guards internos.
  Expor apenas ferramentas cuja fronteira consiga aplicar o teto de
  autoridade. No piloto, impedir na filha delegação recursiva,
  `bash` destacado, revisão autônoma de goal e execução no provider de
  ferramentas cuja autorização local não possa ser verificada.
- [x] Exercitar agentes ineligíveis, concorrência no último slot, autoridade
  revogada entre admissão e promoção e entre chamadas de ferramenta,
  diretório externo, origem forjada ou ambígua e chamada a ferramenta que
  deixou de estar disponível. Verificar que inspeção, espera e cancelamento
  validam o vínculo e a Location e que outro pai não recebe detalhes.

**Concluída quando** o filho só puder executar ações no escopo autorizado,
mesmo que o provider solicite diretamente uma ferramenta fora desse escopo.

## Etapa 3 — Ferramenta V2, execução e espera

- [x] Registrar a ferramenta de delegação na composição V2. Usar o modo
  síncrono por padrão e exigir opção explícita para devolver handle cedo.
  O retorno após admissão durável traz ID da delegação, ID da filha e seu
  estado observado. Admissão pendente e execução em andamento têm estados
  distintos, inclusive quando o wake ainda não foi processado.
- [x] Gravar o primeiro prompt sob a proteção de `SessionAdmission` e
  placement, com o message ID reservado e `resume: false`. Pedir `wake`
  pelo ID da filha uma vez que o vínculo e a entrada estejam gravados.
  Resolver o escopo da filha pela Location no executor global, preservando
  a barreira de atualização do servidor.
- [x] Implementar espera limitada que observa o mesmo registro e não inicia
  outro drain. Fixar um prazo máximo e documentar o estado devolvido quando
  vence. No modo síncrono, o vencimento do prazo ou a interrupção da
  espera solicita o cancelamento da filha. No modo assíncrono, uma espera
  posterior com prazo apenas devolve o estado observado. Interromper o
  pai depois da admissão assíncrona mantém a filha sob ownership do
  servidor. O prazo absoluto da filha vale nos dois modos.
- [x] Usar provider suspenso por fixture para demonstrar o pai recebendo o
  handle e retomando seu trabalho antes de a filha terminar. Provar também
  que a filha avança enquanto o pai aguarda, com o mesmo resultado nos dois
  modos e uma única admissão inicial após retry.

**Concluída quando** os dois modos passarem pelo mesmo vínculo e coordenador
e a espera do pai não retiver o lock de que a filha precisa.

## Etapa 4 — Estado, resultado e consulta pelo pai

- [x] Distinguir progresso, execução ativa, fila pendente, cancelamento
  solicitado e terminal. Usar evidência da execução da filha, das entradas
  admitidas e das ferramentas ainda abertas. Tratar ociosidade como
  observação. Reconciliar o desfecho com a sequência do inbox e o resultado
  persistido do runner, considerando interrupção, erro do provider e
  continuação pendente. Texto da filha pode descrever progresso sem definir
  estado. O terminal é monotônico e identifica sucesso, falha, cancelamento
  confirmado ou incerteza.
- [x] Persistir um único resultado terminal com ID estável, proveniência, código
  de motivo e saída limitada. Disponibilizar o mesmo resultado ao retorno
  síncrono, à espera posterior e à consulta do pai. No piloto, consumir como
  resposta de ferramenta consultada pelo pai, inclusive em seu próximo
  turno. A conclusão gravada fica visível também ao operador. Se uma etapa
  futura adotar inbox de reporte, ela precisará de origem interna própria,
  ID da entrega reconciliável, conteúdo atribuído à ferramenta e admissão
  sem wake. O conteúdo fornecido pela filha é dado de ferramenta.
- [x] Expor leitura e espera por ID ao pai e ações mínimas de leitura e
  cancelamento ao operador pela superfície V2. Validar sessão, projeto e
  Location com as mesmas regras do vínculo. Listar e ler sem iniciar runner,
  criar mensagens de usuário, disparar revisão do goal ou reexecutar a
  filha. Verificar que relatório grande ou texto que se apresenta como
  progresso ou instrução permanece conteúdo limitado e atribuído.
- [x] Provar que fila ou ferramenta aberta impede falso terminal, inclusive
  com estado visível `idle`. Testar corrida de conclusão com timeout da
  espera e leitura concorrente. Conferir contagem zero de wakes do pai na
  conclusão e um único resultado para o ID.

**Concluída quando** pai e operador observarem o mesmo estado e a mesma
identidade de resultado, com evidência do desfecho após reabrir o servidor.

## Etapa 5 — Cancelamento, reinício e desativação

- [x] Conectar cancelamento por delegação à filha verificada, usando
  `SessionExecution.interrupt(childID)` quando houver execução ativa.
  Bloquear nova promoção ou wake sob o mesmo vínculo, dispor entradas ainda
  pendentes e verificar a limpeza antes de liberar o slot. Serializar
  cancelamento com admissão e conclusão. Um cancelamento tardio que concorra
  com um término conhecido conserva o desfecho vencedor.
- [x] Recuperar pela identidade original em cada fronteira. Intenção sem
  filha pode criar ou adotar a prevista depois de revalidar. Filha conhecida
  sem entrada pode admitir a mensagem prevista. Entrada comprovadamente
  pendente, elegível e sem sinal de passagem pela fronteira de efeito pode
  receber wake. Entrada promovida ou possível efeito sem término comprovável
  fica `uncertain`, consultável, sem `resume` forçado ou replay. Resultado
  gravado será reutilizado, mesmo se a resposta da ferramenta se perdeu.
  Falha de leitura constitui evidência insuficiente e conserva a reserva.
  Reconciliar essa reserva pelo ID do vínculo, com prova de quiescência
  da filha e disposição da entrada, preservando o desfecho incerto e seu
  histórico quando o encerramento do efeito continuar indeterminado.
- [x] Definir retenção de recibos e saída limitada com referência estável para
  consultas e retries no período documentado. Arquivamento do pai preserva
  inspeção e cancelamento autorizados e recusa novas delegações. Exclusão
  deve reconciliar trabalho vivo antes de remover a sessão, conservando
  metadados mínimos de auditoria e de proteção contra replay. Auditar
  caminhos já expostos de prompt, resume, troca de agente/modelo, placement,
  interrupção e exclusão para filhas vinculadas. Aplicar as mesmas condições
  de autoridade quando puderem atuar sobre a filha.
- [x] Verificar parada controlada, limpeza e desativação da criação em
  segundo plano, preservando inspeção e cancelamento de vínculos existentes.
  Em dois processos sucessivos com a mesma HOME de fixture, interromper
  após a intenção, após a criação, após admissão, após promoção ou início
  de efeito, e depois de gravar o resultado antes de devolvê-lo. Usar
  contadores de chamadas ao provider, efeitos e entradas. Incluir
  cancelamento antes e durante a execução, pai interrompido e terceiro
  tentando cancelar.

**Concluída quando** a matriz de restart mostrar as mesmas identidades e
zero repetição de efeito possível, com operação incerta disponível para
reconciliação pelo operador.

## Etapa 6 — Integração com a agenda e o goal

- [x] Adaptar o caminho de filha da agenda ao vínculo comum e manter o recibo
  do run como autoridade da ocorrência. Preservar IDs já emitidos,
  fingerprint e seleção das definições existentes. Verificar juntos
  resolução, dispatcher e superfícies para determinar como o alvo V2 atual
  representa o pai. Se a distinção entre sessão existente e filha exigir novo
  contrato de destino, registrar e tratar no Plano 15 com retrocompatibilidade.
- [x] Revalidar revisão, pausa ou revogação da agenda, projeto e placement
  antes de admitir e promover e na autorização de ferramenta. Aplicar grants
  do run somente dentro do escopo delegável e da política atual. Preservar o
  dono e as transições do run. Correlacionar `promoted` com prova no inbox,
  e cancelamento do run com a filha por meio dos IDs gravados. Exercitar
  duas ocorrências distintas e reinício nas janelas de criação, recibo e
  admissão abertas no Plano 15, incluindo revogação e conflito de adoção
  por agente, modelo ou placement divergente.
  Registrar a evidência de integração no Plano 15 e referenciá-la aqui.
- [x] Adiar a revisão optante do goal do pai enquanto houver filha sob sua
  delegação aberta, inclusive na corrida entre revisão, nova delegação e
  promoção de uma continuação. Preservar precedência de entrada humana,
  origem da cadeia e contabilidade por sessão. A filha não herda o shard,
  o orçamento ou a autoridade do pai. O resultado fica consultável e a
  revisão pode ser reavaliada na próxima fronteira elegível do pai.
- [x] Verificar que um comando fixo do Plano 18 mantém seu job, slot,
  cancelamento, histórico e contagem zero de prompts e chamadas ao modelo.
  Verificar também que o shell de uma sessão comum conserva o contrato do
  Plano 17, inclusive ausência de wake na entrega e inspeção pelo dono.

**Concluída quando** a agenda recuperar a ocorrência original no vínculo
comum, a revisão do goal respeitar delegações pendentes e os caminhos de
shell conservarem seus contratos.

## Etapa 7 — Piloto pelo servidor, ADR e registro

- [ ] Exercitar o fluxo pela API V2 de prompt de um `opencode serve` real
  em fixture com HOME isolada e provider controlado. Fazer o provider do pai
  chamar a ferramenta registrada, usar o handle, ler ou aguardar o resultado
  e cancelar outra filha pela superfície selecionada. Registrar os IDs da
  intenção, pai, filha, entrada, resultado e os contadores de execução.
- [x] Documentar o contrato de vínculo, autorização, limites, ociosidade,
  desativação e recuperação em ADR da família de Session V2. Atualizar a
  documentação da capability conforme o contrato entregue. Registrar a
  procedência de qualquer adaptação upstream. Se o delta atingir fontes
  incorporadas, regenerar e verificar o catálogo.
- [x] Rodar as verificações pertinentes e registrar o alcance da evidência.
  Usar as regressões do modo de espera, a entrega sem wake e a recuperação
  por identidade como base para qualquer avaliação futura do padrão de
  retorno antecipado.
  Em eventual qualificação autorizada da instalação, identificar release,
  launcher, serviço e HOME e aplicar o procedimento do AGENTS.md.
  Qualificar a superfície que de fato usa o V2.

**Concluída quando** o produto executar o piloto pela composição real do
servidor e o registro ligar os resultados aos critérios das Etapas 1–6.

## Verificação

Executar com Bun 1.4.2 a partir dos pacotes afetados. Reusar evidências
quando artefato, entradas e ambiente forem equivalentes.

| Etapas | Verificação de partida |
| --- | --- |
| 1–3 | `packages/core` — `test/session-create.test.ts`, `test/session-projector.test.ts`, `test/session-prompt.test.ts`, `test/session-execution-admission.test.ts`, `test/session-run-coordinator.test.ts`, `test/permission.test.ts` e `test/session-runner-tool-registry.test.ts`. Acrescentar cobertura para a disputa de reserva e a autorização delegada. |
| 4–5 | `packages/core` — `test/session-runner.test.ts`, `test/session-runner-failure.test.ts`, `test/session-execution-origin.test.ts` e fixture de restart com marcos controláveis. Comparar contagens de filha, entrada, promoção, chamadas, efeitos e resultado, além da ausência de wake do pai. |
| 6 | `packages/opencode` — `test/server/httpapi-positronic-schedule.test.ts`, `test/positronic/goal-idle-boundary.test.ts` e `test/positronic/goal-review.test.ts`, incluindo recovery. `packages/positronic-schedule` — `test/dispatcher.test.ts` e `test/store.test.ts` se o contrato de run mudar. Reusar testes do supervisor quando seu artefato permanecer equivalente. |
| 7 | Fixture de `serve` pelo endpoint `/api/session/:sessionID/prompt`, com a ferramenta materializada no V2 e operações de observação e cancelamento. Rodar `bun typecheck` nos pacotes alterados e `check:arch` quando houver efeito sobre fontes incorporadas, catálogo ou fronteiras. |

Manter Schema, Core, Protocol, Server e Client nos sentidos de dependência
do monorepo. Se o contrato público de Protocol ou Server HttpApi mudar,
executar `bun run generate` em `packages/client`. A regeneração do SDK
legado segue `./packages/sdk/js/script/build.ts` quando a API legada mudar.
O prompt normal da TUI já usa `POST /api/session/:sessionID/prompt`. O
shell interativo, os comandos slash do servidor e a interrupção atual
usam rotas legadas. Qualificar a delegação pelo caminho do prompt normal.
Usar a operação do dono da delegação para cancelar uma filha vinculada
quando a interface estiver disponível para o cliente. [Protocol V2](../../../../../packages/protocol/src/groups/session.ts) · [Compositor da TUI](../../../../../packages/tui/src/component/prompt/index.tsx) · [Plano 23](23-POSITRONIC_TUI_ACTIVITY_PANEL_PLAN.md)

## Registro de execução

| Data       | Escopo                                                                                                               | Resultado                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ---------- | -------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 2026-12-26 | Etapa 7 no checkout. Piloto por `opencode serve`.                                                                    | `packages/opencode/test/cli/positronic-v2-delegation-serve.test.ts`, Bun 1.4.2, 1 teste, 14 asserções, cerca de 5 s. Um `serve` com HOME isolada e provider controlado admite o prompt V2 do pai. O provider chama `task`, o mesmo turno observa o handle com `task_wait`, e o resultado fica `success` com `res_<id>` e uma entrada na filha. Um segundo prompt abre outra filha em `background`. O cancelamento por `POST /experimental/positronic/session/:sessionID/delegation/:delegationID/cancel` encerra essa filha sem segunda entrada e sem entrada extra no pai. A release instalada não foi qualificada. A operação geral na TUI continua fora deste plano. |
| 2026-11-26 | Revisão documental sobre o checkout `39063d81b6827137028e05d30afdb5b645069d70`, Planos 15–18 e referências upstream. | Confirmados o vínculo de sessão já utilizado por agenda, a ausência de `task` no catálogo V2, o stub de espera e os limites da evidência de restart. Definidos o piloto por `serve`, consulta do resultado pelo pai, limites iniciais de profundidade e concorrência por pai e integração com o goal. As etapas de implementação e qualificação estão abertas.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| 2026-11-26 | Etapa 1 no checkout. Tabela `session_delegation`, serviço `SessionDelegation` e migração aditiva.                    | A reserva grava o hash do payload e os IDs previstos antes de `SessionV2.create`. Retries concorrentes devolvem a mesma filha. Conflito de pai, payload ou sessão divergente fica em `registered` e não admite entrada. Arquivamento ou mudança de placement entre reserva e vínculo recusa a criação. Replay de sessão não reconstrói o vínculo. `parent_id` antigo continua legível sem linha de delegação. Bun 1.4.2 em `packages/core`: `test/session-delegation.test.ts` 6/6, `test/database-migration.test.ts` 20/20, `bun typecheck` limpo. A Etapa 1 não qualifica a release instalada.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| 2026-11-26 | Etapa 2 no checkout. Teto de autoridade, slots e origem `delegation`.                                                | Profundidade 1, um slot por pai, dois slots no servidor e prazo absoluto de 30 minutos. Trabalho `uncertain` mantém o slot. A delegação geral exige cadeia humana e permissão `delegation` do agente. O teto intersecta pai, filha e política da Location; `deny` vence e `ask` fica bloqueado. Grants salvos e aprovações de operador não entram. A filha não recebe `bash`, `task`, `goal`, `delegation` nem `external_directory`. Origem interna `delegation` liga a entrada à intenção; agenda conserva `schedule`. Promoção e dispatch revalidam. Outro pai não inspeciona, espera nem cancela. Bun 1.4.2 em `packages/core`: `test/session-delegation.test.ts` 8/8, `test/session-prompt.test.ts` 27/27, `test/session-runner.test.ts` 110/110, `test/session-runner-tool-registry.test.ts` 18/18, `bun typecheck` limpo. A release instalada não foi qualificada.                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| 2026-11-26 | Etapa 6 no checkout. Agenda e goal no vínculo comum.                                                                 | A ocorrência `wake_session` abre `session_delegation` com os IDs já derivados de `run.id`. O recibo do run continua a autoridade da ocorrência. Grants do run entram só no teto delegável; `bash` e as ações bloqueadas não passam. `promoted` só é gravado com `promoted_seq` no inbox. Entrada promovida não recebe wake no recovery. Cancelar o run pela superfície da agenda cancela a filha pelo ID `del_<run>`. A revisão do goal não chama o modelo nem admite continuação enquanto `holdsSlot` for verdadeiro para o pai. A filha não lê o goal do pai. Comando fixo e shell de sessão não foram alterados. Bun 1.4.2: `packages/core` `test/session-delegation.test.ts` 12/12; `packages/opencode` `test/positronic/goal-review.test.ts` 24/24; `bun typecheck` limpo em core e opencode. O piloto HTTP da agenda e a suíte do supervisor não foram reexecutados. A release instalada não foi qualificada. Evidência referenciada no [Plano 15, Fase 6](15-POSITRONIC_SCHEDULE_V2_TARGETS_PLAN.md#execução-da-fase-6--2026-11-26).                                                                                                                                                                                                                                                                                      |
| 2026-11-26 | Etapa 5 no checkout. Cancelamento, restart e desativação da criação.                                                 | O cancelamento visível interrompe a filha, dispõe a entrada pendente e não grava `terminal` enquanto uma ferramenta segue aberta. Um término `stop` já conhecido permanece `success`. Prompt com `resume`, troca de agente ou modelo, placement e interrupção direta não atravessam uma filha vinculada sem o cancelamento da delegação. `recover` adota a intenção original, acorda só entrada pendente sem efeito e reutiliza `res_<id>`. Falha de leitura ou efeito já promovido não recebe wake. `reconcile` exige filha parada; sem efeito fecha `cancelled`, com efeito indeterminado fecha `uncertain` e conserva a linha. O recibo permanece pela vida do banco. Arquivar o pai recusa delegação nova e mantém inspeção e cancelamento. `retire` limpa o trabalho vivo antes da remoção da sessão e não apaga a linha. `deactivate` recusa criação nova. Dois processos na mesma HOME de fixture repetem a identidade e não criam segunda entrada nem mensagem. Bun 1.4.2 em `packages/core`: `test/session-delegation.test.ts` 11/11, `test/session-delegation-tool.test.ts` 3/3, `test/session-runner.test.ts` passou no mesmo lote, `bun typecheck` limpo em core e opencode. A release instalada não foi qualificada.                                                                                                |
| 2026-11-26 | Etapa 4 no checkout. Estado observado e resultado terminal.                                                          | A ociosidade não fecha a delegação. Fila pendente ou ferramenta aberta mantém a filha fora de `terminal`. O desfecho monotônico grava um único `res_<id>`, motivo, mensagem de origem e saída limitada a 2000 caracteres, atribuída à filha. `status` e `list` leem sem wake, sem prompt e sem runner. O pai vê o mesmo resultado no retorno síncrono e em `task_wait`. Reabrir o arquivo conserva o resultado. Conclusão não acorda o pai. Bun 1.4.2 em `packages/core`: `test/session-delegation.test.ts` 9/9, `test/session-delegation-tool.test.ts` 3/3, `test/database-migration.test.ts` 20/20, `test/session-runner.test.ts` 109/109, `bun typecheck` limpo. A release instalada não foi qualificada.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| 2026-11-26 | Etapa 3 no checkout. Ferramentas `task` e `task_wait`.                                                               | O modo síncrono espera até 60 s, no máximo 10 min. O vencimento ou a interrupção pede cancelamento e devolve o estado observado. `background: true` devolve o handle depois da admissão. `admitted` é a entrada gravada antes de o runner entrar; `started` é a entrada do runner, inclusive com wake ainda não processado até esse marco. `task_wait` só observa. A admissão usa o message ID reservado, `resume: false` e `SessionV2.prompt`, que toma `SessionAdmission` e o placement da filha. Um `wake` segue a admissão nova. O executor global continua resolvendo a Location da filha. O prazo absoluto de 30 min vale nos dois modos. Provider suspenso: o pai recebe o handle e segue enquanto a filha está no provider; a espera síncrona vê a filha avançar; os dois modos observam `started`/`done`; o retry não cria segunda entrada. Bun 1.4.2 em `packages/core`: `test/session-delegation-tool.test.ts` 3/3, `test/session-delegation.test.ts` 8/8, `test/session-runner-tool-registry.test.ts` 18/18, `test/session-runner.test.ts` 109/109, `bun typecheck` limpo. A release instalada não foi qualificada.                                                                                                                                                                                                  |
| 2026-11-26 | Etapa 7 no checkout. ADR 0059, guia operacional e tentativa de piloto HTTP V2.                                      | As regressões de `session-delegation-tool` exercitam provider controlado: handle antecipado, espera pelo mesmo recibo, resultado único e cancelamento por vencimento; o resultado terminal agora é entregue também no texto de ferramenta recebido pelo pai. IDs de intenção, pai, filha, entrada e resultado são preservados no recibo `session_delegation`; as contagens verificadas são uma admissão e um wake por filha, zero wakes do pai e uma chamada ao provider por turno. ADR 0059 e o guia registram vínculo, teto de autoridade, limites, ociosidade, desativação e recuperação. Não houve alteração de fonte incorporada, portanto catálogo não se aplica. Bun 1.4.2: `packages/core` `bun test test/session-delegation-tool.test.ts` passou e typecheck passou em Core e OpenCode. A suíte ampla `packages/opencode/test/server/httpapi-session.test.ts` teve 16/22 testes aprovados; as seis falhas retornam `UnknownError`/500 em caminhos V2 antes de alcançar o provider, inclusive no ensaio isolado de `opencode serve`. Logo, o fluxo de prompt não foi comprovado pela composição real do servidor e esta etapa continua aberta; a limitação deve ser resolvida antes de declarar o endpoint V2 operacional em uma release. |
| 2026-11-26 | Revisão integral do delta do Plano 19.                                                                                | Corrigida a repetição exata da ferramenta `task`: o recibo reaproveita o prazo absoluto originalmente reservado, em vez de recalculá-lo e produzir conflito após a passagem do tempo. Corrigido também o registry: a execução de ferramenta da filha agora fornece ao guard as permissões atuais da filha e de seu pai, preservando a revalidação contra revogação em vez de encaminhar regras vazias. Cobertura adicionada para retry após o relógio avançar e para revogação entre admissão e dispatch. Core: 15 testes de delegação e typecheck aprovados; OpenCode: typecheck e 24 testes de goal aprovados. A suíte HTTP continua 16/22, conforme limitação acima. |

Na revisão da TUI em `7eee6f1df709`, `bun test test/server/httpapi-session.test.ts --timeout 15000` em
`packages/opencode`, com Bun 1.4.2 e HOME temporário, voltou a registrar
16 aprovações e seis falhas. Incluem HTTP 500 em leituras e mutações de
sessão e uma divergência no formato do erro esperado. A revisão confirma
que a Etapa 7 segue aberta. O piloto de agenda tem resultado próprio no
[registro do Plano 15](15-POSITRONIC_SCHEDULE_V2_TARGETS_PLAN.md#integração-com-o-plano-19--2026-11-26).
