# ADR 0033 — Prompt e ciclo da sessão

> **Adendo E1, em implementação (2026-11-17):** a criação V2 admite uma
> verificação explícita `exact`: reutilização de ID compara os atributos com o
> evento original e rejeita conflito. Sem essa opção, preserva-se a adoção da
> sessão existente. A integração da TUI e a qualificação constam no Plano 1.
>
> **Adendo E4 (2026-11-19):** o runner V2 publica o evento durável
> `session.next.title.updated` na promoção do primeiro input elegível. O título
> é derivado localmente do texto do prompt — nunca raciocínio, output de tools
> ou secrets — com normalização e limite de 100 caracteres. O projetor só
> aplica o título enquanto ele ainda é o padrão de criação; rename manual
> prevalece em qualquer ordem e replay é idempotente. Filhos (`parentID`) não
> são titled. Falha de título é registrada e não bloqueia admissão nem o turno.
> `SessionInput.promoteSteers`/`promoteNextQueued` passam a devolver os inputs
> promovidos para que a derivação use exatamente o input promovido.

- **Status:** Accepted
- **Date:** 2026-10-19
- **Phase:** F3.8 / RP0–RP4
- **Deciders:** operador (plano F3.8) + agente (auditoria e execução)
- **Companions:** ADR 0001 e auditoria F3.8

## Context

Identidade, projeto ativo, recall e sinais de atividade precisam alcançar cada turno sem perder o contrato de admissão V2.

## Decision

Preservar os patches de prompt, system e processor e os contratos de sessão; a fachada concentra imports dos produtores próprios.

O diff mínimo e a distinção entre adições próprias e alterações upstream
ficam no [catálogo versionado](../../upstream/patches.json), família `session-context`.
O inventário [audit.json](../../upstream/audit.json) preserva a revisão original;
o catálogo de patches é regenerado da base por SHA e verificado por replay.

## Regression

- `packages/opencode/test/session/system.test.ts`
- `packages/opencode/test/session/prompt.test.ts`
- `packages/core/test/session-runner.test.ts`
- `packages/core/test/session-create.test.ts`
- `packages/core/test/session-projector.test.ts`
- `packages/core/test/session-title.test.ts`

A verificação de integridade/replay cobre cada arquivo da família, incluindo
assets e suporte. Testes comportamentais exercitam o contrato em execução;
retirar o diff ou as adições próprias invalida o catálogo e/ou esses contratos.
Aceites e resultados são registrados no relatório F3.8, sem presumir sucesso.

## Elimination path

Extrair a composição por turno para uma extensão pública upstream após provar equivalência.

## Consequences and alternatives

Na revisão de uma release do Positronic, reavaliar os patches da família,
especialmente os mantidos por mais de seis meses. A alternativa de reescrever
o runtime é fora do escopo. A fachada não torna internals upstream estáveis;
mudanças de contrato exigem revalidação. Não muda autoridade de serve,
storage, política, defaults opt-in ou migração de HOME.

## Adendo — regressões das issues 0049 a 0052 (2026-12-14)

A [Fase 0 do Plano 30](../plans/closed/30-POSITRONIC_ISSUES_0049_0052_PLAN.md)
prepara as regressões que reproduzem o mecanismo de cada issue aberta. A
família `session-context` recebe
`packages/core/test/session-runner-permission-0050.test.ts`, que liga o
serviço de permissões real — a suite vizinha do runner usa mock — e bloqueia de
verdade em `PermissionV2.assert` com uma leitura fora do projeto, avançando o
relógio de teste até o teto de liquidação e registrando a ordem entre o terminal
da ferramenta, o terminal do pedido e o retorno a idle, e
`packages/core/test/session-compaction-budget-0052.test.ts`, que controla
catálogo, rota e respostas do provedor com o par de limites 500k/500k do
catálogo do Grok, um histórico resumível acima de 50 mil tokens estimados e uma
amostra acima do limiar esperado. As duas regressões marcam com `test.failing`
o comportamento desejado e por isso passam enquanto o defeito existe; cada uma
vem acompanhada de um controle que passa hoje.

## References

- [Plano F3.8](../plans/closed/POSITRONIC_F3_EXECUTION_PLAN.md#f38--reestruturação-para-independência-fork-patched)
- [Auditoria](../plans/closed/POSITRONIC_F3_FORK_PATCHED_AUDIT_PLAN.md)

## Adendo — Stage-2 (2026-11-02)

A [ADR 0053](./0053-trusted-vps-mcp-policy.md) registra as decisões aprovadas
para VPS dedicada, identidade/lock, hardening e chamadas MCP. A execução, os
checks e os limites de qualificação ficam no plano Stage-2 ativo.

## Adendo — A-007 / E1 (2026-11-04)

O [contrato Stage-2 §29](../plans/closed/2026-10-27-stage-2-remediation-plan.md#29-a-007-e1--contrato-e-composição-da-integração-v2-2026-11-04)
preserva admissão, coordenador process-local e um `llm.stream` por turno.
Resultados MCP, inclusive `isError`, devem atravessar settlement, publicação e
replay sem perder conteúdo estruturado ou anexos suportados. O schema durável
já admite conteúdo e estrutura no estado de erro; a publicação e a projeção
atuais ainda precisam preservá-los. Não há novo loop de execução, retry de
efeito incerto ou autorização pelo registro. Implementação e provas são E2–E4.


## Adendo — A-007 / E2 (2026-11-04)

Implementação entregue conforme E1: extensão canônica Location-scoped,
composição com o gestor compartilhado da aplicação, chamada protegida e
preservação de erros no histórico durável. A evidência focal usa MCP stdio real
e provedor simulado; a matriz E3 e a prova com LLM real E4 permanecem pendentes.
Contrato aplicado, arquivos e limites no [Stage-2 §30](../plans/closed/2026-10-27-stage-2-remediation-plan.md#30-a-007-e2--descoberta-e-execução-mcp-no-v2-2026-11-04).

## Adendo — issue 0035 (2026-11-13)

O roteamento de comandos de sessão rejeita argumentos não vazios em
`/projects-list` antes de construir ou enviar o prompt. A integração
autoritativa e a distinção de origem para abertura continuam pendentes no
[plano 0035](../plans/deprecated/POSITRONIC_ISSUE_0035_PROJECT_SLASH_REGISTRY_PLAN.md).

## Adendo — placement transacional de sessão (2026-11-14)

O core passa a possuir a operação genérica `SessionPlacement.transition`.
Ela recebe uma seleção opaca já resolvida pelo adapter, localização, `projectID`,
subpath, `requestID` estável e revisão esperada; não importa `Projects`, não
aceita IDs upstream fornecidos como prova pelo cliente e não conhece policy de
capsule. O adapter Positronic resolve e valida capsule/worktree com
`ProjectV2` antes da chamada e a revalida sob a exclusão imediatamente antes
do commit.

A implementação persistirá um evento versionado `PlacementChanged` e
projeções aditivas de vínculo, revisão e recibo. Uma transação atualiza a
localização, `projectID`, vínculo, revisão e reset de epoch; o recibo é
indexado por `(sessionID, requestID)` e armazena hash do payload canônico.
Retry com o mesmo hash devolve o mesmo resultado antes da comparação de
revisão; mesmo request ID com outro payload ou revisão obsoleta conflita.
Ausência de projeção significa sessão legada, não migração automática.

`SessionPlacementGuard` será process-global e por sessionID. Sob uma ordem
única `SessionAdmission` → guard, ele reserva admissão/início e término de
drain e serializa o commit da transição. A troca recusa sessão ativa, inbox
pendente e revert staged; não mantém o lock durante execução de modelo. Após
uma troca, snapshots de arquivos e forks não podem restaurar a localização
anterior sem validação de compatibilidade. O Journal é posterior ao commit:
falha nele retorna aviso parcial e nunca desfaz placement confirmado. O recibo
é um `JournalEntry:SessionPlacement` criado exclusivamente pelo servidor após o
commit: sua delegação runtime é limitada a sessão, request ID, revisão e target,
e o bundle aceita somente esse tipo canônico. Ele exige os grants vigentes de
leitura, proveniência e append; ausência deles resulta em `not-configured` e
falha posterior em `journal-failure-after-open`, sem alterar a seleção.

As fontes incorporadas previstas pertencem às famílias já auditadas:
`packages/core/src/session/{placement-guard,projector,sql,store,execution/*}`
e `packages/schema/src/session-event.ts` em `session-context`; os adapters
`packages/opencode/src/positronic/project-context.ts`, routes/handlers e
testes HTTP em `http-sdk`. Ao alterar qualquer fonte incorporada, P2 deve
regenerar `positronic/upstream/patches.json` e patches com
`python3 positronic/scripts/positronic-fork.py catalog`, e verificar com o
mesmo script; este adendo, por ser somente decisão, não altera o catálogo.

## Adendo — OAuth ChatGPT no runner V2

As conexões OpenAI criadas pelos métodos OAuth ChatGPT usam a rota Responses
do Codex, com o token e o identificador de conta no cabeçalho e sem aceitar
um endpoint de catálogo alternativo. O corpo usa instruções separadas,
`store: false` e o modelo selecionado. Chaves API e outros providers mantêm
suas rotas existentes. O plano 7 registra a qualificação e seus limites.

## Adendo — falha de preparação do turno V2

Antes de iniciar um step, a falha de preparação publica o evento durável
`session.next.preparation.failed` com os IDs dos inputs admitidos envolvidos,
código e mensagem sanitizada. A projeção disponibiliza o resultado para leitura
e replay sem enviá-lo como contexto ao modelo. A admissão, promoção e o retry
exato mantêm seus contratos; a apresentação pela TUI é qualificada em E7 no
plano da issue 0041.

## Adendo — projeção leve da listagem de sessões (2026-11-20)

A listagem de sessões passa a projetar no SQL apenas as colunas que a lista
consome. A linha completa deixa de ser lida e decodificada para ter o payload
removido depois: `summary_diffs` (os patches do resumo) e o payload de `revert`
(o diff guardado de uma sessão com revert pendente) ficam com o caminho de
detalhe e com as rotas que os exigem. A projeção preserva as contagens do
resumo (`additions`, `deletions`, `files`), a ordenação por `time_updated` e
`id`, os filtros, o escopo por workspace e a paginação.

A listagem V2 (`SessionV2.list`) deixa de ler as colunas que a info projetada
nunca consome (`summary_*`, `metadata`, `permission`, `share_url`, `slug`,
`version`, `placement_*`). A info projetada é a mesma, portanto o contrato
público V2 não muda. O `revert` continua na listagem V2 porque integra o
schema `SessionV2.Info`; o recorte do payload de `revert` para essa listagem
permanece pendente e não é decidido aqui.

O caminho de detalhe (`Session.get`) e a resposta legada da listagem continuam
disponíveis: no V1 a projeção leve é opt-in e a listagem padrão não muda. Os
testes do pacote opencode cobrem a igualdade de IDs, ordem e paginação entre as
projeções, a ausência do payload pesado na projeção leve e a presença do
payload original no detalhe.

## Adendo — filtro de tipos na origem do fluxo de eventos da sessão (2026-11-21)

A visão pública de eventos da sessão (`session.events`) passa a pedir ao
serviço de eventos apenas os tipos duráveis do manifesto da sessão, e a
leitura aplica o filtro no SQL em vez de descartar eventos depois de
materializá-los. A visão fica alinhada à consulta já paginada
`session.history`, que usa o mesmo manifesto.

A retomada passa a acompanhar o progresso real da consulta: com filtro na
origem, as sequências não são contíguas e o cursor do consumidor é a última
sequência entregue, nunca um número assumido. A ordem, o opt-in e a revisão
pública permanecem os mesmos; a mudança é do caminho de leitura.

Detalhes e medição estão no [plano de memória](../plans/closed/08-POSITRONIC_NATIVE_MEMORY_REFACTOR_PLAN.md).

## Adendo — leitura V1 do contexto encerrada na fronteira de compactação (2026-11-21)

A construção do contexto de uma sessão no V1 deixa de ler o histórico
inteiro. `MessageV2.readCompacted` percorre as páginas da mensagem mais
recente à mais antiga, com a ordenação e o cursor da consulta V1, e interrompe
na fronteira de compactação: depois do resumo concluído e da cauda retida
exigida, as páginas anteriores não são lidas e suas partes não são
hidratadas. O estado do filtro atravessa as páginas; uma solicitação de
compactação sem resumo concluído não é fronteira e a sessão continua sendo
lida por inteiro.

O contexto entregue ao modelo não muda: mesmos IDs, mesma ordem cronológica,
mesmo conteúdo e o mesmo fallback quando não há compactação válida. A mudança
é do caminho de leitura e vale para o consumo de contexto; os leitores que
pedem o histórico completo (`MessageV2.stream`, `Session.messages`,
`MessageV2.page`) continuam lendo a sessão inteira. O SQLite histórico, o
esquema do banco e o fluxo de execução V2 não mudam.

A regressão está em `packages/opencode/test/session/messages-pagination.test.ts`
(bloco `MessageV2.readCompacted`); a medição e os limites estão no
[plano de memória](../plans/closed/08-POSITRONIC_NATIVE_MEMORY_REFACTOR_PLAN.md).

## Adendo — contexto V2 preparado sem cópias integrais (2026-11-21)

A preparação do contexto de um turno V2 deixa de materializar a sessão inteira
três vezes. `SessionHistory.openReader` abre um leitor sobre a janela projetada
da sessão e fixa, ao abrir, a fronteira de compactação e a sequência superior;
`SessionHistory.forEachEntryPage` percorre essa janela por sequência, em
páginas, e `SessionRunnerContext.build` transforma cada página em mensagens de
provider e a libera antes da página seguinte. O histórico bruto, o histórico
decodificado e a representação do provider deixam de coexistir: só as
mensagens de provider acumulam, porque o request final precisa delas.

A seleção visível é a mesma da leitura única que a fase substitui: a
fronteira de compactação e a época do contexto continuam decidindo o que
entra, inclusive as atualizações de contexto que a época exige antes da
fronteira. A sequência superior fixada na abertura do leitor faz a janela
consistente enquanto o turno corre: mensagens escritas durante o turno não
entram no contexto.

O request é dimensionado antes de ser montado
(`SessionCompaction.estimateRequest`): o valor é o mesmo de
`Token.estimate(JSON.stringify({system, messages, tools}))`, mas um elemento por
vez, sem serializar o request inteiro como uma segunda cópia do contexto. O
request que seria compactado não é montado: a compactação lê a mesma janela
pelo mesmo leitor, e o turno recomeça com o contexto compactado. A releitura da
projeção a cada continuação, a sequência de tools, a semântica de steering e a
chamada única a `llm.stream(request)` por turno de provider permanecem.

A regressão está em `packages/core/test/session-runner-context.test.ts` e no
caso `compacts and continues after a tool with the same context selection and
request order` de `packages/core/test/session-runner.test.ts`; a medição e os
limites estão no
[plano de memória](../plans/closed/08-POSITRONIC_NATIVE_MEMORY_REFACTOR_PLAN.md).

## Adendo — resumo do turno lido pelas mensagens do turno (2026-11-21)

A geração do resumo V1 não hidrata mais a sessão inteira. `MessageV2.get`
lê a mensagem do turno e `MessageV2.children` lê os filhos pelo `parentID` com
consulta no SQL, de modo que as partes das demais mensagens da sessão não são
decodificadas. O par de snapshots que delimita a mudança vem dessas
mensagens, e não de uma varredura da sessão.

`SessionSummary.summarize` e `SessionSummary.diff` passam a usar essa
leitura. `SessionSummary.diff` aceita o campo opcional `file`: sem ele
devolve a prévia guardada no resumo da mensagem; com ele recalcula o diff
detalhado de um arquivo a partir do par de snapshots do turno, sem
materializar os demais arquivos da mudança.

A ordem, as contagens e o par de snapshots são os mesmos. A regressão está
em `packages/opencode/test/session/summary-turn.test.ts`; a medição e os
limites estão no
[plano de memória](../plans/closed/08-POSITRONIC_NATIVE_MEMORY_REFACTOR_PLAN.md).

## Adendo — teto de settlement da ferramenta local (2026-11-24)

Uma chamada de ferramenta local que nunca retorna precisa falhar de forma
durável, com `finish` `error` e `time.completed`, para o drain liberar a
admissão do prompt seguinte. O teto é de 2 minutos, o mesmo da ferramenta de
shell, e essa é a invariável de produção.

O fixture nativo precisa da mesma falha em segundos para reproduzir a
condição inicial da issue 0043. `toolSettlementTimeout()`, em
`packages/core/src/session/runner/llm.ts`, resolve o teto no momento do uso e
lê `POSITRONIC_FIXTURE_TOOL_SETTLEMENT_TIMEOUT_MS`. O valor só encurta o
teto; qualquer valor fora do intervalo de 1 ms a menos de 120.000 ms mantém
os 2 minutos. A invariável vale em qualquer ambiente e a variável não é um
ajuste de runtime suportado: produção não a define e ela não consta do
contrato de variáveis de ambiente.

A regressão está em `packages/core/test/session-runner.test.ts`, nos casos
`keeps the settlement ceiling when the fixture override is out of range` e
`fails a read that never returns at the fixture settlement ceiling`. A
fonte incorporada mudou, então `positronic/upstream/patches.json` e os
patches foram regenerados com
`python3 positronic/scripts/positronic-fork.py catalog` e verificados com o
mesmo script. A execução e os limites estão no
[plano 11](../plans/closed/11-POSITRONIC_ISSUE_0043_TOOL_TURN_AND_SESSION_LIST_PLAN.md).

## Adendo — admissão durante execução (2026-11-25)

O drain mantém ownership process-local da sessão, mas segura o guard de
placement apenas enquanto lê a Location. Admissão e mudança de placement
continuam serializadas pelo mesmo guard; o coordenador ativo e o inbox pendente
impedem a mudança de placement. A seleção de inputs para preparação e promoção
usa um único corte. A distinção de origem e a elegibilidade de agendas ainda
dependem do trabalho registrado na [Fase 2 do plano 15](../plans/closed/15-POSITRONIC_SCHEDULE_V2_TARGETS_PLAN.md).

## Adendo — verificação da janela antes do resumidor (2026-12-14)

A compactação legada passou a verificar a janela imediatamente antes da chamada
ao provedor, depois da seleção e da transformação por hooks. Se a evidência
durável da projeção V2 aparecer nesse momento, ou se a conversa serializada
ficar sem material resumível e não houver resumo anterior, prompt de plugin ou
contexto injetado, a operação recusa: não chama o modelo, não publica resumo e
remove o marcador temporário para que ele não componha uma fronteira concluída.
A última compactação válida permanece a fronteira da sessão. A decisão e os
limites estão na [Fase 1 do plano 30](../plans/closed/30-POSITRONIC_ISSUES_0049_0052_PLAN.md).

## Adendo — desfecho terminal das permissões canceladas (2026-12-14)

Um pedido de permissão cuja execução aguardante é interrompida — pelo teto de
liquidação das ferramentas, por interrupção manual ou pelo encerramento do
escopo — agora publica o evento V2 `permission.v2.canceled` com `sessionID` e
`requestID`. O cancelamento é distinto da rejeição pelo usuário: não há
decisão, o pedido sai da lista autoritativa e nenhuma regra é persistida.

Resposta e cancelamento reivindicam o mesmo pedido antes de publicar, resolver o
aguardante ou gravar uma regra. A reivindicação é a remoção síncrona da lista,
então apenas o primeiro desfecho produz efeitos; a mesma garantia vale para os
pedidos resolvidos em cascata por `reject` e por `always`. Um pedido que
ainda não foi anunciado não publica cancelamento, porque não há cliente para
reconciliar. Quando a publicação de um evento terminal falha, o pedido continua
removido da lista autoritativa e o cliente reconcilia por leitura, sem
ressuscitar a pendência.

A evidência e os limites estão na [Fase 2 do plano 30](../plans/closed/30-POSITRONIC_ISSUES_0049_0052_PLAN.md).

## Adendo — validação da saída do resumidor manual (2026-12-15)

O caminho manual da compactação V2 passou a validar a resposta do provedor
antes de publicar a fronteira. O validador novo, em
`packages/core/src/session/summary.ts`, lê o próprio `SUMMARY_TEMPLATE` para
exigir as seções e recusar os placeholders, e decide o término do turno: `stop`
e `unknown` publicam; `length`, `content-filter`, `tool-calls`, `error` e a
ausência do evento terminal recusam. A recusa tem motivo próprio, `invalid`,
distinto de `failed`, `canceled`, `empty` e `unavailable`, e a fronteira, o
resumo anterior e a época permanecem quando a tentativa falha.

O `SUMMARY_TEMPLATE` deixa de ter cópia no resumidor e passa a ter uma fonte
única: o texto entregue ao provedor é byte a byte igual ao anterior. O caminho
automático e a recuperação por estouro seguem sem validação, por decisão de
escopo, porque uma recusa nesses caminhos deixaria a sessão sem fronteira e
estouraria o contexto no turno seguinte.

As fontes incorporadas da família mudaram:
`packages/core/src/session/summary.ts`,
`packages/core/src/session/compaction.ts`, `packages/core/src/session.ts`,
`packages/core/test/session-summary-validation.test.ts`,
`packages/core/test/session-compaction-validation-0032.test.ts`,
`packages/core/test/session-compaction-budget-0052.test.ts`,
`packages/server/src/handlers/session.ts` e
`packages/tui/test/routes/session-compaction-0032.test.tsx`. Por isso
`positronic/upstream/patches.json` e os patches foram regenerados com
`python3 positronic/scripts/positronic-fork.py catalog` e verificados com o
mesmo script. A regeneração também recolhe as duas regressões da Fase 0 do
plano 32, que o catálogo anterior ainda não descrevia. A decisão, as regressões
e os limites estão na
[Fase 1 do plano 32](../plans/closed/32-POSITRONIC_V2_MANUAL_COMPACTION_UX_PLAN.md).

## Adendo — registro da operação de compactação (2026-12-15)

A compactação manual ganhou uma identidade durável de intenção e um recibo
consultável, gravados na tabela nova `session_operation`. A decisão de
armazenamento é esta: o recibo é uma linha da base da sessão, com chave
estrangeira e cascata, e não uma linha da fronteira. A fronteira continua
sendo a mensagem de compactação projetada do evento `Compaction.Ended`, e o
recibo fica ao lado dela, sem entrar na transcrição.

A identidade é reservada antes da exclusão da sessão e antes da posse do
coordenador: a reserva é um `INSERT` que só o primeiro pedido vence. Um
pedido repetido com a mesma identidade e os mesmos parâmetros consulta o
resultado original, inclusive uma recusa registrada; outra sessão ou outros
parâmetros devolvem conflito; uma operação em andamento devolve um conflito
tipado como operação em curso. A transição para `completed` e a publicação
da única mensagem de fronteira são cometidas na mesma transação, porque o
projetor do evento `Compaction.Ended` escreve as duas coisas.

As três identidades da sessão seguem separadas: a identidade durável da
intenção, que o cliente guarda; o token de posse do coordenador, que pertence
ao dreno do processo; e o ID da mensagem de fronteira, que identifica a
mensagem publicada. O recibo guarda o escopo da sessão e da autoridade, os
carimbos de tempo, a causa tipada sem o texto bruto do provedor e a referência
à mensagem concluída.

A recuperação marca como interrompidos os registros `running` que não são a
operação admitida, sem nova chamada ao provedor. O caminho do cancelamento
explicito é registrado pelo pedido, que sobrevive à interrupção do dono. O
fechamento do transporte leva o pedido junto com o dono: nenhuma das duas
fibras escreve o recibo terminal, e a recuperação da próxima admissão marca a
tentativa abandonada.

As fontes incorporadas da família mudaram:
`packages/schema/src/session-operation.ts`,
`packages/schema/src/session-event.ts`,
`packages/core/src/session/operation.ts`,
`packages/core/src/session/compaction.ts`, `packages/core/src/session.ts`,
`packages/core/src/session/projector.ts`,
`packages/core/src/session/message-updater.ts`,
`packages/core/src/session/runner/index.ts`,
`packages/core/src/session/runner/llm.ts`,
`packages/core/src/session/sql.ts`,
`packages/core/src/database/migration/20261215202845_session_operation.ts`,
`packages/core/test/session-operation-0032.test.ts`,
`packages/protocol/src/groups/session.ts`, `packages/protocol/src/errors.ts`,
`packages/server/src/handlers/session.ts` e
`packages/tui/src/routes/session/operation.ts`. Por isso
`positronic/upstream/patches.json` e os patches foram regenerados com
`python3 positronic/scripts/positronic-fork.py catalog` e verificados com o
mesmo script. A decisão, as regressões e os limites estão na
[Fase 2 do plano 32](../plans/closed/32-POSITRONIC_V2_MANUAL_COMPACTION_UX_PLAN.md).

## Adendo — a linha da compactação na TUI (2026-12-15)

A Fase 3 do plano 32 mostra a operação de compactação na tela em uso. A
decisão é que a compactação é uma linha do transcript, e não um turno da
conversa: a linha nunca vira mensagem de usuário nem de assistente, e uma
recusa não deixa linha de compactação na transcrição.

A linha carrega a identidade da intenção do operador quando a operação tem
uma, e a identidade da mensagem de fronteira quando a compactação é
automática. Essa identidade é a chave estável da linha, do envio ao
desfecho, e é ela que liga a linha à sessão e à intenção que a originou.

A linha chega por duas fontes, que produzem a mesma linha. A fonte ativa
trata `session.next.compaction.started`, `.delta`, `.ended`, `.failed` e
`.cancelled`. A fonte paginada adapta a mensagem de compactação da lista V2,
com a parte de compactação que a rota V1 já produz, para que o histórico
paginado mostre as fronteiras concluídas.

Os estados da linha são `intent`, `running`, `completed`, `failed`,
`cancelled` e `pending`. O estado terminal não conserva o texto parcial: o
desfecho substitui o rascunho.

A perda de transporte deixa a linha pendente. A inferência que comparava a
página de mensagens antes e depois do pedido saiu: ela perdia uma fronteira
fora da primeira página, atribuía a publicação de outra origem a este
pedido e aceitava qualquer fronteira quando a primeira leitura falhava. A
reconciliação conclusiva, que consulta o recibo da operação pela identidade
guardada, é o escopo da Fase 4 do plano.

O conflito de posse e o de delegação devolviam a mesma resposta. O servidor
agora nomeia a causa no campo `kind` do erro de conflito, que já existia no
contrato, o que torna a mensagem da recusa acionável sem mudar o protocolo.

As fontes incorporadas da família mudaram:
`packages/tui/src/util/compaction.ts`,
`packages/tui/src/routes/session/compaction-line.tsx`,
`packages/tui/src/routes/session/index.tsx`,
`packages/tui/src/context/sync.tsx`, `packages/tui/src/plugin/adapters.tsx`,
`packages/tui/src/util/transcript.ts`,
`packages/tui/test/routes/session-compaction-line-0032.test.tsx`,
`packages/tui/test/routes/session-compaction-0032.test.tsx`,
`packages/tui/test/cli/cmd/tui/sync-v2-live.test.tsx`,
`packages/server/src/handlers/session.ts` e
`positronic/tests/plan32_phase0.py`. Por isso
`positronic/upstream/patches.json` e os patches foram regenerados com
`python3 positronic/scripts/positronic-fork.py catalog` e verificados com o
mesmo script. A decisão, as regressões e os limites estão na
[Fase 3 do plano 32](../plans/closed/32-POSITRONIC_V2_MANUAL_COMPACTION_UX_PLAN.md).

## Adendo — a reconciliação pelo recibo da operação (2026-12-16)

A Fase 4 do plano 32 reconcilia a resposta perdida, os eventos e o snapshot
pela mesma identidade. A decisão é que o recibo da operação original, lido
na mesma autoridade pela identidade que o cliente guardou antes de o pedido
sair, é a autoridade do desfecho. A inferência por diferença de páginas não
volta.

Enquanto a leitura do recibo não responde, a linha da compactação mostra
estado desconhecido e o cliente não reenvia o pedido. Uma leitura que falha
não diz nada sobre a operação, e afirmar o contrário seria inventar um
desfecho. O reenvio é explícito: a autoridade que confirma que nunca admitiu
a intenção deixa a mesma identidade retentável, e a reserva da autoridade
impede a dupla admissão mesmo se a primeira requisição ainda chegar depois.
Uma tentativa que chegou a um desfecho gasta a identidade, e a próxima
execução exige nova ação explícita e nova identidade.

O progresso do provedor é transitivo e nunca é gravado em disco. A
autoridade o publica em atualizações limitadas por frequência e por
tamanho, e cada atualização carrega a revisão da operação e o número de
caracteres publicados. O cliente ignora uma duplicata, reconhece uma lacuna e
reconstrói o texto a partir do recibo, que serve o progresso vivo enquanto a
execução está viva. O texto publicado fica na memória do processo que executa
a compactação.

A linha terminal prevalece sobre um início ou um progresso atrasado, e o
evento terminal substitui o rascunho pelo resumo completo ou pela falha. A
mensagem histórica da fronteira e o recibo da mesma conclusão renderizam uma
única linha, e a reconciliação conclui a linha com o resumo aceito em uma
única mudança, para não mostrar uma conclusão sem o texto que a concluiu. A
rota legada do resumo só é usada depois de confirmar que a sessão é V1, e a
falha da consulta da operação deixa a operação sujeita às regras de
reconciliação do V2.

As fontes incorporadas da família mudaram:
`packages/schema/src/session-operation.ts`,
`packages/schema/src/session-event.ts`,
`packages/core/src/session/operation.ts`,
`packages/core/src/session/compaction.ts`, `packages/core/src/session.ts`,
`packages/core/test/session-operation-0032.test.ts`,
`packages/tui/src/util/compaction.ts`,
`packages/tui/src/util/compaction-reconcile.ts`,
`packages/tui/src/context/sync.tsx`,
`packages/tui/src/routes/session/index.tsx`,
`packages/tui/src/routes/session/operation.ts`,
`packages/tui/src/routes/session/compaction-line.tsx`,
`packages/tui/test/routes/session-compaction-reconcile-0032.test.tsx`,
`packages/client/src/generated/types.ts`,
`packages/sdk/js/src/v2/gen/types.gen.ts`,
`positronic/tests/plan32_phase0.py` e
`positronic/tests/tui-harmonization-baseline.py`. Por isso
`positronic/upstream/patches.json` e os patches foram regenerados com
`python3 positronic/scripts/positronic-fork.py catalog` e verificados com o
mesmo script. A decisão, as regressões e os limites estão na
[Fase 4 do plano 32](../plans/closed/32-POSITRONIC_V2_MANUAL_COMPACTION_UX_PLAN.md).

### Fase 5 — Prova do fluxo integrado e a rota legada de uma sessão V1

A Fase 5 exercitou o fluxo completo no harness do Plano 30, sobre o
checkout, com o servidor, a TUI, o banco e o provedor de fixture sob Bun
1.4.2. O harness existente foi estendido: o provedor passou a servir uma
fila de cenários, para que duas compactações em paralelo tenham uma
resposta cada; o proxy ganhou a falha `detach`, que entrega o pedido à
autoridade e fecha a conexão do cliente sem responder, o adiamento de
eventos, que entrega o evento terminal antes dos eventos que o precedem, e
o reinício da autoridade, que mata o processo e o sobe de novo na mesma
porta e no mesmo banco.

A prova encontrou um defeito no alcance da rota legada. A rota V2 recusa
com 400 e `kind` `empty` a sessão cuja história vive na projeção legada,
e o cliente só consultava a rota legada depois de um 404, que a rota V2
nunca devolve para uma sessão que existe. O pedido de uma sessão V1
confirmada terminava sem chamada ao provedor, sem resumo e sem fronteira.
A decisão é que o cliente consulte a rota legada quando a rota V2 recusa
com `empty` ou com 404: a rota legada é a autoridade do resumo de uma
sessão V1 e recusa a sessão que roda na projeção V2, e o cliente conserva a
recusa da rota V2 quando a rota legada também recusa. A decisão ficou em
`compactionNeedsLegacy`, com regressão própria, e a referência pública de
`/compact` foi atualizada.

As fontes incorporadas da família mudaram:
`packages/core/test/session-operation-0032.test.ts`,
`packages/tui/src/util/compaction.ts`,
`packages/tui/src/routes/session/index.tsx`,
`packages/tui/test/util/compaction-legacy-0032.test.ts`,
`packages/tui/test/routes/session-compaction-surface-0032.test.tsx`,
`positronic/tests/native-tui-chat-fixture.py`,
`positronic/tests/plan32_phase0.py` e
`positronic/tests/tui-harmonization-baseline.py`. Por isso
`positronic/upstream/patches.json` e os patches foram regenerados com
`python3 positronic/scripts/positronic-fork.py catalog` e verificados com o
mesmo script. A decisão, as regressões e os limites estão na
[Fase 5 do plano 32](../plans/closed/32-POSITRONIC_V2_MANUAL_COMPACTION_UX_PLAN.md).

### Revisão do código das fases 0 a 5

A revisão de todo o código criado ou modificado pelas fases 0 a 5 corrigiu
seis defeitos do produto, e dois deles mexem no contrato do recibo. O recibo
de uma operação que o processo não consegue executar agora termina como
`failed` com a causa `unavailable`, em vez de ficar `running` até a
próxima admissão da sessão: o recibo é a autoridade do desfecho, e um
desfecho que a autoridade já conhece não pode ficar pendente. O comando da
compactação passou a fechar o seu diálogo em toda saída, e um delta de uma
execução que começou antes do cliente pedir o texto inteiro à autoridade,
em vez de mostrar um rascunho que começa no meio.

O texto da recuperação passou a descrever o contrato real, e a leitura do
token de posse do dreno, que não tinha uso, saiu.

As fontes incorporadas da família mudaram de novo:
`packages/core/src/session.ts`,
`packages/core/src/session/operation.ts`,
`packages/core/src/session/summary.ts`,
`packages/core/test/session-compaction-validation-0032.test.ts`,
`packages/core/test/session-operation-0032.test.ts`,
`packages/core/test/session-summary-validation.test.ts`,
`packages/tui/src/context/sync.tsx`,
`packages/tui/src/routes/session/index.tsx`,
`packages/tui/src/util/compaction.ts`,
`packages/tui/test/routes/session-compaction-line-0032.test.tsx` e
`packages/tui/test/routes/session-compaction-reconcile-0032.test.tsx`.
Por isso `positronic/upstream/patches.json` e os patches foram regenerados
com `python3 positronic/scripts/positronic-fork.py catalog` e verificados
com o mesmo script. A revisão está registrada na
[Fase 5 do plano 32](../plans/closed/32-POSITRONIC_V2_MANUAL_COMPACTION_UX_PLAN.md).

## Adendo — orçamento da compactação manual V2 (2027-01-02)

A compactação manual pede até 8.192 tokens de saída, limitada pela saída efetiva
calculada pelo runner e pela folga na janela do modelo. A estimativa usa o
prompt completo que vai para o provedor. A operação recusa o envio quando
desconhece a janela ou quando a folga é menor que a saída efetiva com teto de
4.096. Esse mesmo teto de 4.096 continua valendo no automático e na recuperação
por estouro. A política usa a seleção de histórico e a retenção já definidas.

O orçamento manual controla os campos de saída no corpo HTTP. Na adaptação
OAuth do ChatGPT, o orçamento serve de reserva local e o corpo HTTP omite
`max_output_tokens`. O transporte aplica `HttpOptions.bodyOverlayOmit` após
mesclar as opções da rota, do modelo e da requisição. O catálogo registra
essas mudanças do LLM na família 0044. Os resultados da verificação constam na
[Etapa 1 do Plano 34](../plans/34-POSITRONIC_V2_COMPACTION_REFACTOR_PLAN.md#evidência-da-etapa-1-em-2027-01-02).


## Adendo — conclusão e recusa da compactação manual V2 (2027-01-02)

A compactação manual publica texto útil quando o protocolo confirma a conclusão.
A orientação sugere seções e admite outros formatos. O resumo publicado preserva
a redação, com remoção de espaços externos e da cerca Markdown externa. A
publicação continua condicionada à posse da sessão. O próximo resumo lê o texto
publicado como resumo anterior.

`session.next.compaction.failed` e o recibo de compactação podem carregar um
`detail` tipado. O campo `cause` preserva os valores do contrato anterior.
A projeção de operações persiste o detalhe em `session_operation.detail`,
coluna anulável para recibos históricos. O POST devolve o detalhe em `kind`
e o repete ao reconciliar a mesma identidade e os mesmos parâmetros. A TUI
lê o diagnóstico no HTTP, no evento e no recibo. O contrato e os controles
estão na [Etapa 2 do Plano 34](../plans/34-POSITRONIC_V2_COMPACTION_REFACTOR_PLAN.md#evidência-da-etapa-2-em-2027-01-02).

O recibo de falha por truncamento pode incluir `draft`, distinto do progresso
de uma operação em execução. O texto é mantido apenas na memória do processo
por 15 minutos a partir da falha, com teto de 256 KiB por rascunho e 4 MiB no
total; sob pressão são descartados primeiro os expirados e depois os mais
antigos. O campo `excerpt` indica corte em fronteira UTF-8. A exclusão da sessão
invalida a preparação em andamento. Cancelamento, perda de posse e falha de
publicação não conservam a cópia preparada. O recibo e sua causa continuam
duráveis após expiração ou reinício, sem o texto. A TUI guarda somente a
identidade da operação por sessão e autoridade e consulta novamente o recibo
antes de exibir ou copiar o rascunho.
