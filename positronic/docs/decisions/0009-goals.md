# ADR 0009 — Goals (`@positronic/goal`)

- **Status:** Accepted (F1) — emendada em 2026-11-26 pelo plano
  [`16-POSITRONIC_V2_GOAL_CONTINUATION_PLAN.md`](../plans/closed/16-POSITRONIC_V2_GOAL_CONTINUATION_PLAN.md).
  A emenda acrescenta geração, opt-in, origem `goal`, contabilidade por
  operação e a política de retomada. A evidência de execução fica no plano.
- **Date:** 2026-09-18
- **Phase:** F1.3
- **Deciders:** operador + agente
- **Companions:** ADR 0005 (project organization), ADR 0006 (permissive default), ADR 0007 (projects), ADR 0008 (journal)

## Context

O agente precisa manter um objetivo focado entre turnos e compaction sem
permitir que uma simples declaração textual marque trabalho como concluído.
O plano F1.3 exige lifecycle explícito, evidence-gated completion, limites de
segurança, shards por sessão e auto-injeção no system context.

Foram reutilizados conceitualmente dois projetos MIT: o formato de estado,
prompt hygiene e controle de concorrência do
[`prevalentWare/opencode-goal-plugin`](https://github.com/prevalentWare/opencode-goal-plugin),
e a validação de completion claims do
[`william-ricchiuti/OpenCode-goal-plugin`](https://github.com/william-ricchiuti/OpenCode-goal-plugin).
Nenhum código é importado diretamente.

## Decision

### Package and persistence

`@positronic/goal` vive em `source/opencode/packages/positronic-goal/`. Há no
máximo um goal não-terminal por `sessionID`; cada um é persistido em:

```text
$POSITRONIC_HOME/goals/<sessionID>.json
```

O shard contém project key/path, objetivo, lifecycle, limites, consumo e
evidence. Escritas são serializadas por sessão e atômicas (`temp` + `rename`),
com diretório `0700` e arquivo `0600`. Isto segue o requisito de shards do
plano F1.3 e evita uma migração prematura no `state.sqlite` compartilhado.
O storage definitivo consolidado em SQLite será avaliado quando F1.5 introduzir
policy/audit e o server expuser as rotas de goals.

### Lifecycle

```text
active -> paused | blocked | budget_limited | complete
paused | blocked | budget_limited -> active
complete -> terminal
```

`edit` é permitido para todos os estados não-terminais. `pause` somente sai de
`active`; `block` exige bloqueador não-vazio; `resume` só aceita os três estados
interrompidos. `clear` remove o shard e é a única exclusão física de F1.3.

### Completion evidence

`complete` aceita somente estado `active` e requer `GoalEvidence` estruturado:

- summary não vazio
- ao menos um par `criterion` + `evidence`
- checks com status `passed | not-run`
- lista de changed files

Uma chamada sem evidence é rejeitada com `GoalError: evidence-required` e a
mensagem canônica `[goal:complete] requires [goal:evidence]`. Completion não é
inferido de output textual do modelo.

### Limits and context

Defaults: 75 turns, 1800 segundos e 1.000.000 tokens. O fluxo
`/goal <objective>` exige orçamento informado pelo humano para tokens e
turnos; esses defaults atendem outros
invocadores do service. `recordUsage` move um goal ativo para
`budget_limited` ao exceder turnos, duração ou tokens. A F1.3
persiste e expõe esses limites, mas não agenda uma continuação automática: o
runtime V2 não tem um ponto de dispatch seguro para acordar uma sessão sem
interferir com entrada humana. Esse loop será uma decisão explícita posterior.

`Goal.Service.context(sessionID)` produz contexto somente para goals `active`,
com objetivo limitado a 2000 caracteres dentro de
`<positronic_active_goal>`. O conteúdo é rotulado como dados não confiáveis,
não como instrução privilegiada. A injeção desse texto no system context V2 e o
encaminhamento de usage pelo processor ainda são pendências de F1.8.

### Interfaces

- CLI: `opencode goal create [project] --session <id> --objective <text>
  --max-tokens-m <M> --max-turns <turns>` e `edit` com os mesmos flags,
  sem positional de projeto. `status`, `pause`, `resume` e `clear` usam
  `--session <id>`. `edit` grava objetivo e orçamento juntos, preservando
  o progresso e os demais limites.
- Slash: `/goal <objective>` pergunta ao humano os orçamentos de tokens
  (em milhões) e turnos antes de criar ou substituir a goal da sessão ativa
  (sem objetivo: instrui o operador a abrir `/goal-workshop`); o workshop
  `/goal-workshop` é registrado exclusivamente pelo keymap/plugin da TUI,
  lê a goal via HTTP e executa `pause|resume|clear`. `/goal <objective>`
  não reconhece mais `status`, `pause`, `resume` ou `clear` como
  subcomandos narrativos — eles foram removidos para eliminar a colisão
  entre o comando conversacional e a TUI.
- TUI: `/goal-workshop` (palette `Open Goal Workshop`, keybind
  `Ctrl+Shift+G` por padrão) usa as capabilities HTTP
  `experimental.positronic.goal.{read,pause,resume,clear}` contra a
  Instance HTTP API. O workshop representa zero ou uma goal da sessão
  atual; não há filtro, multi-sessão ou histórico no v1.
- HTTP: `GET /experimental/positronic/goal/:sessionID`,
  `POST /experimental/positronic/goal/:sessionID/create`,
  `POST /experimental/positronic/goal/:sessionID/edit`,
  `POST /experimental/positronic/goal/:sessionID/pause`,
  `POST /experimental/positronic/goal/:sessionID/resume`,
  `DELETE /experimental/positronic/goal/:sessionID`.
  `create` aceita `{ projectKeyOrName: string, objective: string }` e
  retorna 409 quando já existe goal não-terminal
  (`active-goal-exists`). `edit` aceita `{ objective: string }` e
  retorna 404 quando não há shard (`missing`) ou 409 quando o goal é
  terminal (`invalid-transition`). `pause` aceita `{ reason?: string }`
  opcional; `resume` e `clear` não aceitam payload. Mapeamento
  canônico de `GoalError` para HTTP:
  `invalid-input → 400`, `missing → 404`,
  `invalid-transition|active-goal-exists → 409`,
  `corrupt-state|io|evidence-required → 500`.
- Service: `Goal.Service` expõe `create/read/edit/pause/resume/clear/complete/block/recordUsage/context`.
  `complete` e `block` continuam agent-only e não estão expostos à TUI
  nem ao CLI `goal` (o agente os dispara via capability).

## Consequences

- Objetivos sobrevivem restart/compaction sem entrar no prompt quando estão
  pausados, bloqueados, limitados ou completos.
- O operador mantém controle sobre mudança de objetivo e lifecycle básico;
  completion/block são APIs separadas para a capacidade do agente.
- As capabilities são documentadas neste commit. O enforcement centralizado de
  policy e audit fica para F1.5, conforme ADR 0006.

## Amendment 1 — 2026-09-24 — `create`/`edit` endpoints + slash wiring

Antes desta amendment, `Goal.Service` declarava `create` e `edit` apenas
via JSDoc `@capability`, sem HTTP endpoint nem tool invocável. O template
do slash `/goal` instruía o agente a chamar `experimental.positronic.goal.create`
/`.edit` diretamente, mas o agente não tinha mecanismo para isso — o
goal nunca era persistido, e `/goal-workshop` mostrava "0 goals".

Esta amendment:

1. Expõe `POST /experimental/positronic/goal/:sessionID/create` e
   `POST /experimental/positronic/goal/:sessionID/edit` na Instance HTTP
   API, com identifiers `experimental.positronic.goal.create` e `.edit`.
   Schemas `PositronicGoalCreateRequest` e `PositronicGoalEditRequest`.
2. Adiciona handlers `createGoal`/`editGoal` com mappers
   `asGoalCreateError` (400/409/500, sem 404 porque `create` não pode
   falhar com `missing`) e `asGoalMutationError` (já cobria os 4 status
   canônicos).
3. Inclui `Active session ID: <sid>` no bloco `<env>` do system prompt
   para que o agente saiba qual `--session` passar ao invocar o CLI.
4. Reescreve o template `goal.txt` para que o agente use o tool `bash`
   com `opencode goal status --session <sid> --format json` (read) e
   `opencode goal {create,edit} --session <sid> --objective "..."`
   (write). O CLI delega para os novos endpoints HTTP.

Não há mudança em `Goal.Service`, `GoalStore` ou `Goal.Schema`. A
canonical `GoalError.reason → HTTP status` permanece a mesma.

## Amendment 2 — 2026-09-24 — Active project fallback + imperative slash

A primeira tentativa (Amendment 1) ainda falhava em sessões sem
projeto aberto: o template pedia `opencode goal create <project> ...`,
mas o agente não sabia qual `<project>` usar (a `<env>` block só
expedia `Active session ID`, não o projeto ativo). Resultado: o agente
escrevia a interpretação em prosa, sem invocar o `bash` tool, e o goal
nunca era persistido.

Esta amendment fecha a lacuna:

1. `Goal.Service.create` agora aceita `projectKeyOrName?: string`
   opcional. Quando ausente, faz fallback para o único projeto aberto
   (`Projects.Service.opened().length === 1`). Com 0 ou >1 projetos
   abertos, devolve `GoalError{reason:'invalid-input', message:'...'}`
   com mensagem útil para o operador desambiguar.
2. `Groups.PositronicPaths.goalCreate` aceita `projectKeyOrName`
   opcional no payload `PositronicGoalCreateRequest`; o handler HTTP
   propaga a omissão para o service.
3. CLI `opencode goal create [project]`: o positional `[project]`
   agora é opcional, espelhando o service. Quando omitido, o CLI
   passa `{}` e o service aplica o fallback.
4. `SystemPrompt.environment` ganha `Active project: <name> (<key>)`
   no bloco `<env>`, com mensagens claras para os casos 0, 1 e >1
   projetos abertos (com fallback gracioso quando `Projects.Service`
   está indisponível).
5. Template `goal.txt` reescrito como instrução **sucinta e
   imperativa**: o agente é instruído a chamar `bash` **imediatamente**
   com o comando certo (read status → edit ou create), a não executar
   o objetivo como tarefa, e a omitir o positional `<project>` para que
   o fallback resolva. Aspas simples são usadas para quoting.

Novos testes em `packages/positronic-goal/test/service.test.ts`
cobrem o fallback: 1 projeto aberto (sucesso), 0 projetos (erro com
mensagem útil), >1 projetos (erro), `projectKeyOrName` explícito
(bypass). 42 testes goal-related passam no total.

## Amendment 3 — 2026-09-25 — Orçamento humano por task

Cada invocação de `/goal <objective>` pergunta ao operador dois valores
antes de alterar a goal: orçamento em milhões de tokens (M) e orçamento
em turnos. Resposta ausente ou inválida impede a execução. As respostas
são passadas à CLI como `--max-tokens-m` e `--max-turns`; ambos os flags
são obrigatórios em `goal create` e `goal edit`. O valor em M aceita até
seis casas decimais e é convertido em tokens inteiros sem arredondamento.

`create` persiste os limites junto com a nova goal. `edit` persiste
objetivo e limites de forma atômica, preservando o progresso existente.
O Goal Workshop lê esses limites do registro da goal e os mostra em M
tokens e turnos. A API de service mantém orçamento opcional para outros
invocadores; a obrigação de perguntar vale para o fluxo `/goal`.

## Amendment 4 — 2026-09-27 — Remoção da parada por output curto

Uma sessão real foi interrompida após duas chamadas `read` concluídas, cujos
passos do modelo emitiram 38 e 42 output tokens. O critério antigo tratava
comprimento da resposta como progresso da tarefa, embora chamadas de
ferramenta curtas possam avançar o trabalho. O operador havia aprovado
100 turnos e 15 milhões de tokens; apenas 4 turnos e 68.161 tokens tinham
sido consumidos.

`recordUsage` agora limita a goal somente pelos tetos de turnos, tokens e
duração. A duração conta desde o início da execução ativa; `resume` abre
uma nova janela sem alterar `createdAt`. O novo campo opcional
`runStartedAt` preserva a leitura dos shards v1 antigos. A contagem de
output tokens foi removida do input de uso para impedir que seja reutilizada
como sinal de progresso. Os campos
`maxNoProgressTurns`, `minProgressTokens` e `noProgressTurns` continuam no
schema v1 para ler shards existentes, mas não controlam a execução e não
aparecem no Goal Workshop. A contagem legada é zerada ao registrar uso ou
retomar uma goal. Goals antigas com reason `no progress threshold reached`
podem ser retomadas sem elevar os tetos de turnos ou tokens, desde que
estes não tenham sido atingidos. Retomar altera o estado; a sessão precisa
de um novo prompt para voltar a executar.

## Amendment 5 — 2026-11-26 — Geração, opt-in e continuação V2

O shard guarda `revision` (criação em 1) e `continuation` (`off` por
omissão). Shards v1 sem esses campos leem revisão 1 e continuação
desligada. `edit`, `updateLimits`, `pause`, `resume`, `block`, `complete`
e a troca efetiva do opt-in incrementam a revisão. `recordUsage` não
incrementa. `resume` não liga o opt-in.

`recordUsage` com `operationID` grava a chave `kind:operationID`
(`execution` ou `review`). A mesma chave soma uma vez. Chamadas sem
`operationID` continuam aditivas. O contexto ativo entra no turno V2 pelo
produtor `positronic/active-goal`. Uma sessão V2 conhecida não recebe o
mesmo bloco por `SystemPrompt.goal`.

A origem interna `goal` carrega `goalID`, `decisionID` e `revision`. A
API pública de prompt recusa essa origem. Ela não tem `scheduleID` nem
grants. A primeira ferramenta do turno e o turno humano seguinte usam a
política da sessão.

O revisor roda no adapter de `SessionIdleBoundary`, uma vez por fronteira,
com um `llm.stream` sem ferramentas. Antes da chamada valem `maxTurns`,
`maxTokens` e `maxDurationSeconds`; saldo esgotado vai a `budget_limited`
e não admite. `continue` admite uma `queue` com a identidade da decisão.
`pause`, `wait` e `propose_complete` não admitem. Evidência inválida não
completa. Cadeia `schedule` ou ambígua grava `waiting-human` e não chama
o modelo. Entrada humana durante a revisão descarta a decisão. Estagnação
compara status, evidência e arquivos observados; ao atingir
`maxNoProgressTurns`, a goal pausa com `no-progress`.

Após queda, `started` fica `uncertain` e não repete a chamada. Uso já
contado na chave da revisão não soma de novo. `decided` ainda válida
readmite a mesma identidade. `admitted` pendente pede `wake` uma vez.
`promoted`, ou um turno que já pode ter efeito de ferramenta, fica
`uncertain` e não é repetido. Interrupção e revogação do opt-in cancelam
a decisão. Desligar o opt-in preserva objetivo, saldo e recibos. A
retomada manual da sessão permanece disponível.

`create` e `edit` aceitam `continuation` sem ligá-lo por omissão. A CLI
`goal continuation`, o HTTP de leitura e o `/goal-workshop` mostram o
opt-in e o estado visível. Abrir o workshop não dispara revisão.
