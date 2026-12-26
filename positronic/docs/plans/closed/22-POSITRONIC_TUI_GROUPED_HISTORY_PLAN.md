# Plano 22 — Histórico agrupado da TUI

**Planejado.** Pilotar uma visualização optante que resume sequências de ferramentas e raciocínio e permite expandi-las no histórico de sessão. Usar o [Plano 21](20-POSITRONIC_OPENTUI_UPGRADE_PLAN.md) como base. O piloto usa a projeção de mensagens e partes que a TUI já reconcilia entre legado e V2. [Agrupamento upstream](https://github.com/anomalyco/opencode/pull/63207) · [ADR 0040](../../decisions/0040-tui-capabilities.md)

## Implementação por fases

Executar sobre a base do Plano 20. Integrar a âncora do Plano 21 antes de qualificar o piloto.

### Fase 1 — Baseline da janela reconciliada

- [x] Medir a base sobre OpenTUI `0.9.9` com histórico misto longo, paginação, streaming e troca de sessão. O sync hidrata uma janela inicial de até 30 mensagens e mantém cursores separados para legado e V2. A página anterior substitui a janela corrente. Consumir a projeção reconciliada da janela exibida e reusar as fixtures do Plano 12 e a metodologia aplicável da Fase 15 do Plano 8. [Sync](../../../../packages/tui/src/context/sync.tsx) · [Rota de sessão](../../../../packages/tui/src/routes/session/index.tsx)

**Critérios de conclusão**

- [x] Registrar histórico, roteiro e ambiente da comparação, incluindo troca de sessão e paginação de uma janela mista.

**Registro — 2026-11-27.** Revisão avaliada `46f65c160e89ae216f88a8b1dc4cb54294a8dba7`
(`main`), Bun `1.4.2`, OpenTUI `0.9.9` em `@opentui/core`, `@opentui/keymap` e
`@opentui/solid`, Solid `1.9.16` com o patch local, Linux x86_64 (Omarchy,
kernel `7.2.15-1-omarchy`). A âncora do Plano 21 já está integrada: a
preferência `tui.session.submit_scroll` e a preservação da âncora de rolagem
existem nesta revisão e foram mantidas na medição.

Histórico da janela reconciliada: `4b5e218155` (bootstrap adiado, primeiro
limite de hidratação), `b1d6cafcc5` (paginação mista, um cursor por fonte) e
`ea9dcac015` (janela de 30 mensagens e diff diferido). O comportamento medido
nesta fase é o dessas três mudanças, sem alteração de código de runtime.

Roteiro, fixo e repetível:

- Fixture versionada
  [plan22-window-baseline.test.tsx](../../../../packages/tui/test/fixture/plan22-window-baseline.test.tsx),
  executada com `bun test` em `packages/tui`. Quatro cenários sobre um
  histórico misto de 64 mensagens (32 legadas e 32 V2, alternadas no tempo),
  consumindo a mesma projeção reconciliada da janela exibida que a rota de
  sessão usa (`sync.data.message` mais `sync.data.part`).
- Sonda viva em
  `~/.local/state/positronic-eval/runs/p22-phase1-20261127T135418Z/fixture/`
  (`seed-mixed-history.ts` e `server-window-probe.ts`), conforme a metodologia
  da Fase 15 do Plano 8: perímetro isolado, evidência persistente fora de
  `/tmp`, relógio e métricas da TUI e do servidor separados.

Ambiente da comparação: servidor do checkout com `HOME`, `XDG_*` e `TMPDIR`
próprios, provider determinístico local em `127.0.0.1:14742`, servidor em
`127.0.0.1:14751`, projeto isolado e histórico misto semeado no banco do
perímetro (32 linhas em `message`/`part` e 32 em `session_message`). Sem MCP,
sem chamada externa e sem estado operacional tocado. Controle adicional com
servidor do checkout, `HOME` limpo, sem configuração Positronic, sem stub e
sem dados semeados, em `127.0.0.1:14761`.

Resultados do baseline (fixture):

| operação | requisições | janela | partes | observação |
|---|---|---|---|---|
| abertura | 4 (sessão, legado, V2, todo) | 30 mensagens | 30 | 15 legadas e 15 V2, tempo 1034–1063 |
| página anterior | 2 (uma por fonte, `limit=15`) | 30 mensagens substituídas | 30 | tempo 1004–1033; as 30 recentes saem da retenção |
| streaming | 0 | 30 após o corte | 30 | a mensagem viva entra e a mais antiga sai com suas partes |
| troca de sessão | 4 na nova, 0 na volta | 2 janelas | 60 | a janela visitada permanece retida no estado |

Tempos no fixture: 1–3 ms por operação, em renderer de teste e transporte
simulado.

Servidor vivo, mesma sessão mista semeada: a hidratação usa as mesmas 4
requisições (3–9 ms cada); `GET /session/:sessionID/message?limit=15` devolve
15 mensagens com `x-next-cursor` (base64url de `{id,time}`) e cabeçalho `link`
com `rel="next"`; `GET /session/:sessionID/message?limit=15&before=<cursor>`
devolve as 15 mensagens mais antigas. A fonte V2 respondeu 500, conforme a
pendência abaixo.

Pendência observada, que bloqueia as fases seguintes: `GET
/api/session/:sessionID/message` responde 500 em toda sessão existente, com
`Unbound layer node: @opencode/v2/SessionExecution` no log do servidor. A
reprodução independe da fixture: o controle sem configuração Positronic, sem
stub e sem dados semeados falha igual, e a leitura legada responde 200 nos
dois casos. Como `sync.session.sync` espera as duas janelas com
`throwOnError: true`
([sync.tsx](../../../../packages/tui/src/context/sync.tsx#L1340)), a hidratação da
sessão falha contra esta revisão e a TUI fica com a janela vazia (medido no
contexto de sync da TUI montado contra o servidor vivo: 0 mensagens e 0
partes). Pelo mesmo defeito o servidor do checkout não executa turno, no
caminho legado e no V2, e a página mista viva ficou medida apenas na fonte
legada. A correção pertence ao core da sessão V2 e não está no escopo desta
fase; a evidência está em `reports/v2-read-defect.md`, na pasta da rodada.

Limites: a fixture é renderer com transporte simulado e mede janela, volume de
requisições e retenção no estado da TUI, não memória de processo real nem
latência de terminal real; a retenção foi medida em tamanho de estado
(mensagens e partes por sessão), não em RSS ou heap; a página mista viva
cobriu só a fonte legada; nenhuma release nativa foi instalada e o servidor
foi o do checkout em perímetro isolado.

Verificação: `bun test test/fixture/plan22-window-baseline.test.tsx
test/fixture/plan12-qualification.test.tsx test/cli/cmd/tui/sync.test.tsx
test/cli/cmd/tui/sync-undefined-messages.test.tsx
test/cli/cmd/tui/sync-v2-live.test.tsx` em `packages/tui`, 36 testes e 0
falhas, com a fixture do Plano 12 reusada como regressão; `bun typecheck` em
`packages/tui`; `python3 positronic/scripts/positronic-fork.py verify` e `bun
run check:arch`, 28 patches verificados, com o catálogo da família
`tui-capabilities` regenerado para incluir a nova fixture.

### Fase 2 — Agrupamento e identidade de expansão

- [x] Agrupar sequências contíguas de ferramentas e raciocínio que já são visíveis na mesma mensagem de assistente. Respeitar os limites de texto, compactação e revert e as preferências de detalhes e raciocínio. Identificar a expansão pela sessão, mensagem e parte que inicia o grupo. Preservar expansão e âncora enquanto o item estiver na janela, com um destino previsível quando a página mudar. Reusar os renderizadores de detalhes e o contrato de âncora do Plano 21.

**Critérios de conclusão**

- [x] Verificar que limites de mensagem, texto, compactação e revert encerram o grupo e que as preferências de visibilidade continuam valendo.
- [x] Verificar expansão e âncora após atualização da janela e destino previsível ao paginar.

**Registro — 2026-11-27.** Revisão avaliada `3c7c8f240` (`main`), Bun `1.4.2`,
OpenTUI `0.9.9`, Solid `1.9.16` com o patch local, Linux x86_64 (Omarchy,
kernel `7.2.15-1-omarchy`).

O agrupamento é uma capacidade da TUI, com três módulos novos e uma mudança
na rota de sessão:

- [grouping.ts](../../../../packages/tui/src/routes/session/grouping.ts) — a
  lógica pura: os limites que encerram um grupo, a identidade do grupo e o
  resumo do grupo fechado.
- [group-state.ts](../../../../packages/tui/src/routes/session/group-state.ts) — o
  estado de expansão, guardado pela identidade do grupo.
- [group.tsx](../../../../packages/tui/src/routes/session/group.tsx) — o grupo
  fechado e aberto, com a âncora da leitura.
- [index.tsx](../../../../packages/tui/src/routes/session/index.tsx) — a rota
  consome a projeção reconciliada da janela exibida e monta os grupos; as
  partes do grupo aberto usam os mesmos renderizadores de detalhes do
  histórico detalhado.

Limites que encerram um grupo, todos dentro da mesma mensagem de assistente:

| limite | efeito |
|---|---|
| mensagem | o agrupamento nunca atravessa mensagens |
| texto | uma parte de texto encerra o grupo e é renderizada como parte |
| compactação | uma mensagem com divisória de compactação, ou que resume uma compactação, não é agrupada |
| revert | a parte apontada por `session.revert.partID` encerra o grupo; as partes seguintes dessa mensagem não são agrupadas |
| tipo de parte | qualquer outra parte (`file`, `step-start`, `snapshot`, `patch`, `agent`, `retry`) encerra o grupo |
| tipo de conteúdo | a mudança entre ferramentas e raciocínio encerra o grupo |
| tamanho | uma sequência de uma parte só não é grupo |

Identidade e expansão: a identidade do grupo é a sessão, a mensagem e a parte
que o inicia (`sessionID/messageID/firstPartID`). O estado de expansão é
guardado por essa identidade, então a expansão sobrevive à atualização da
janela que empurra mensagens para fora e é retida quando a página muda; a
mensagem volta expandida quando a janela a exibe de novo. As identidades da
página nova não colidem com as da página anterior.

Preferências de visibilidade: as ferramentas só são agrupadas quando os
detalhes das ferramentas estão visíveis e o raciocínio só é agrupado quando o
raciocínio está exibido. Com `tool_details_visibility` desligado ou
`thinking_mode` em `hide`, as partes são renderizadas como hoje e a
preferência mantém o significado.

Âncora: a abertura e o fechamento do grupo usam a âncora do OpenTUI `0.9.9`
(`ScrollBoxRenderable.anchor`) sobre a primeira linha que o leitor está
vendo, liberada depois do layout da mudança. O `stickyScroll` do Plano 21
continua sendo a autoridade no fim da transcrição e a paginação continua
tendo como destino o topo da página nova (`scroll.scrollTo(0)`).

Chave de estado: `grouped_history` no KV, com padrão `false`. O padrão
mantém o histórico detalhado; a Fase 3 expõe essa chave como preferência do
operador.

Verificação — fixture
[plan22-group-identity.test.tsx](../../../../packages/tui/test/fixture/plan22-group-identity.test.tsx),
11 casos: identidade e limites do agrupamento, preferências de visibilidade,
expansão e identidade durante a atualização da janela, retenção da expansão
quando a página muda, âncora da posição de leitura e abertura do grupo pelo
clique no cabeçalho. O caso da âncora falha sem a âncora e passa com ela
(conferido por execução), e o mesmo caso mede a leitura acima do fim da
transcrição, onde o `stickyScroll` não age sozinho.

`bun test` em `packages/tui`: a fixture nova, a fixture do Plano 12, a
fixture da Fase 1 e as regressões de sync, 47 testes e 0 falhas; a suíte
completa do pacote, 892 testes, 1 pulado e 0 falhas; `bun typecheck` em
`packages/tui`; `python3 positronic/scripts/positronic-fork.py verify` e
`bun run check:arch`, 28 patches verificados, com o catálogo da família
`tui-capabilities` regenerado; `bun run docs:capabilities:check`.

Limites: o agrupamento e a âncora foram medidos em renderer de teste com
transporte simulado, não em terminal real; a âncora nativa compensa a
mudança de altura do conteúdo acima da linha lida, e o crescimento do próprio grupo
abaixo da linha lida move o conteúdo seguinte, como esperado; o grupo
fechado ainda não mostra falha nem pedido de ação, o que a Fase 3 deve
resolver antes de o piloto ser exposto ao operador; a expansão é estado de
memória da rota e não sobrevive a reinício; o defeito de leitura V2
registrado na Fase 1 segue bloqueando a medição viva da fonte V2.

Pendência para as fases seguintes: o grupo fechado esconde, por enquanto, a
falha de uma ferramenta e o pedido de ação associado. A Fase 3 precisa
mostrar ambos no grupo fechado antes de a preferência ser exposta ao
operador.

### Fase 3 — Preferência e acesso aos detalhes

- [x] Expor uma preferência optante com a visualização detalhada como padrão. Mostrar falha e pedido de ação no grupo fechado. Preservar acesso a diffs, saídas disponíveis, seleção, cópia, navegação por mensagem e o conteúdo que a exportação já extrai do histórico. Uma mensagem incompleta histórica segue a política de renderização vigente, com a regressão do Plano 13 coberta.

**Critérios de conclusão**

- [x] Conferir que a configuração inicial abre o histórico detalhado e que o piloto conserva as ações e saídas da mesma mensagem.

**Registro — 2026-11-27.** Revisão avaliada `94ac5ca2fb` (`main`), Bun `1.4.2`,
OpenTUI `0.9.9`, Solid `1.9.16` com o patch local, Linux x86_64 (Omarchy,
kernel `7.2.15-1-omarchy`).

Preferência: a chave `grouped_history` do KV é a única chave do agrupamento e
continua com o padrão `false`, de modo que a configuração inicial abre o
histórico detalhado. O operador liga o piloto pelo comando de paleta
`session.toggle.grouped` (`/grouped-history`, com os apelidos `/grouped` e
`/toggle-grouped`) ou pela tecla que ele associar ao keybind
`session_toggle_grouped`, cujo padrão é `none`. O comando alterna a chave do KV
e a troca é imediata na janela já aberta, sem recarregar a sessão.

Falha e pedido de ação no grupo fechado: o grupo fechado nomeia a falha de uma
ferramenta e a chamada que espera permissão, sem exigir a abertura. O cabeçalho
passa a exibir a contagem de falhas e o pedido de ação, e uma linha abaixo traz
a ferramenta e a primeira linha do erro reportado; a chamada que espera
permissão aparece com a ferramenta que a espera. A permissão é casada pelo
`callID` da chamada com os pedidos pendentes da sessão, todos eles, e não só
com o primeiro pedido em exibição. A mensagem de erro usa o mesmo
formatador de erro do restante da TUI, que tolera o erro estruturado da
projeção V2.

Acesso preservado:

| item | como se preserva |
|---|---|
| diffs e saídas | o grupo aberto renderiza as mesmas partes da mensagem, com os mesmos renderizadores do histórico detalhado; a fixture confere que o grupo guarda as próprias partes da mensagem |
| seleção | o clique no cabeçalho só alterna o grupo quando não há seleção na transcrição, como o resto da TUI |
| cópia | a cópia da última mensagem e a cópia da transcrição leem as partes da sessão, não a tela |
| navegação por mensagem | a navegação procura as caixas com o id da mensagem; o grupo só acrescenta o id prefixado `group_`, que não pode sombrear uma mensagem |
| exportação | a exportação lê as partes da sessão; a fixture confere que a transcrição da janela mantém entrada, saída e erro das ferramentas |

Mensagem incompleta histórica: a marcação da última parte da mensagem passou a
ser calculada em um único lugar, para as duas visões. É essa marcação que
decide se a mensagem ainda está aberta, e portanto a política do Plano 13 não
muda com o agrupamento: uma mensagem sem `time.completed` continua pintada
como Markdown em sessão ociosa e como texto simples em sessão ocupada, nas duas
visões.

Verificação — fixture
[plan22-group-preference.test.tsx](../../../../packages/tui/test/fixture/plan22-group-preference.test.tsx),
10 casos: padrão detalhado da configuração inicial e a chave que o liga, a
preferência exposta como comando ligável, o grupo fechado com a falha e com o
pedido de ação, as saídas que só aparecem com o grupo aberto, a seleção que
mantém o grupo fechado, a exportação da mesma janela, a navegação por mensagem
e a política do Plano 13 nas duas visões.

`bun test` em `packages/tui`: a suíte completa do pacote, 902 testes, 1 pulado
e 0 falhas em três execuções consecutivas, incluindo a fixture do Plano 13
(`test/component/streaming-part.test.tsx`) como regressão; `bun typecheck` em
`packages/tui`; `python3 positronic/scripts/positronic-fork.py verify` e
`bun run check:arch`, 28 patches verificados, com o catálogo da família
`tui-capabilities` regenerado; `bun run docs:capabilities:check`.

Limites: a preferência, a falha, o pedido de ação, a seleção e a exportação
foram medidas em renderer de teste com transporte simulado, não em terminal
real; o grupo fechado nomeia a ferramenta e a primeira linha do erro, e não o
erro inteiro; a mensagem do pedido de ação não é repetida no grupo, porque o
pedido continua sendo atendido pelo painel de permissões da sessão; a
exposição da preferência foi conferida pelo comando registrado e pelo keybind,
sem execução do palette em terminal real; a expansão continua sendo estado de
memória da rota e não sobrevive a reinício; o defeito de leitura V2 registrado
na Fase 1 segue bloqueando a medição viva da fonte V2; uma execução da suíte
completa teve uma falha transitória em teste fora desta fase, que não se
reproduziu nas execuções seguintes e não foi isolada.

Pendência resolvida: o grupo fechado não esconde mais a falha de uma
ferramenta nem o pedido de ação associado, e a preferência passa a ser
exposta ao operador.

### Fase 4 — Chamadas com trabalho em segundo plano

- [x] Distinguir o estado da chamada exibida no histórico do estado da operação que ela iniciou. Um retorno de handle de `bash` ou `task` pode concluir a chamada enquanto o processo ou a filha continuam ativos. Exibir o estado observado da chamada e manter acesso ao handle. O painel do Plano 23 consulta o desfecho vivo quando houver interface do servidor. Goals e agendas continuam usando suas identidades de origem e seus workshops. [Shell](17-POSITRONIC_V2_BACKGROUND_SHELL_PLAN.md#registro-de-execução) · [Delegação](19-POSITRONIC_V2_BACKGROUND_SUBAGENTS_PLAN.md#registro-de-execução) · [Painel](23-POSITRONIC_TUI_ACTIVITY_PANEL_PLAN.md)

**Critérios de conclusão**

- [x] Exercitar uma chamada concluída com handle e operação ainda ativa, conferindo a exibição do estado da chamada e o acesso ao handle.

**Registro — 2026-11-27.** Revisão avaliada `1f3c0963ac` (`main`), Bun `1.4.2`,
OpenTUI `0.9.9`, Solid `1.9.16` com o patch local, Linux x86_64 (Omarchy,
kernel `7.2.15-1-omarchy`).

O histórico passou a distinguir duas coisas: a chamada e a operação que ela
iniciou. A chamada tem o estado que a projeção entrega (`pending`, `running`,
`completed`, `error`); a operação tem estado próprio e pode continuar viva
depois de a chamada ter concluído. As duas aparecem juntas, e a operação leva
o handle que a alcança.

Implementação:

- [operation.ts](../../../../packages/tui/src/util/operation.ts) (novo) — a
  operação: handle, tipo (`shell`, `delegation`, `subagent`), estado
  observado e, quando a TUI consegue observar, o estado vivo. As funções
  `operationFromStructured`, `operationOf`, `operationActive`,
  `operationStates` e `operationNote` são puras.
- [sync.tsx](../../../../packages/tui/src/context/sync.tsx) — o adaptador da
  projeção V2 descartava a saída estruturada da chamada, onde vive o handle,
  e escrevia `metadata: {}`. Agora a chamada carrega a operação que reportou,
  em `state.metadata.operation`; `adaptV2Message` passou a ser exportado para
  a fixture.
- [grouping.ts](../../../../packages/tui/src/routes/session/grouping.ts) —
  `groupOperations` devolve as ferramentas do grupo cuja chamada terminou e
  cuja operação seguia viva.
- [group.tsx](../../../../packages/tui/src/routes/session/group.tsx) — o
  cabeçalho do grupo fechado ganha `· N still running` e uma linha que
  nomeia a ferramenta, o estado da chamada e o handle.
- [operation-note.tsx](../../../../packages/tui/src/routes/session/operation-note.tsx)
  (novo) — a linha sob a chamada no histórico detalhado.
- [index.tsx](../../../../packages/tui/src/routes/session/index.tsx) — a rota
  calcula as operações da mensagem e as entrega ao grupo; a nota sai nas duas
  visões.

De onde vem cada handle:

| origem | handle | estado observado | liveness |
|---|---|---|---|
| `bash` em segundo plano (V2) | id do job (`state.structured.id`), com o prazo | `running` | não observável pela TUI: o desfecho vivo depende da interface do servidor do Plano 23 |
| delegação (V2) | id da delegação, com a sessão da filha | `registered`, `linked`, `admitted`, `started`, `terminal` | idem |
| subagente em segundo plano (legado) | `jobId`, que é a sessão da filha | `running` | observado ao vivo pelo status da sessão filha, pela mesma regra que o renderizador `task` já usava |

Exibição: a chamada e a operação aparecem como `call completed · job <handle>
still running`. O grupo fechado mostra a contagem e a linha; o histórico
detalhado mostra a linha sob a chamada. O handle fica visível nas duas
visões.

Goals e agendas não foram tocadas: a workshop da meta continua lendo a meta
da sessão dona pela capability `experimental.positronic.goal.read` e a
workshop da agenda continua lendo os runs pela agenda e pelo id do run. A
mudança só acrescenta a chave `operation` no metadata das partes da projeção
V2 e linhas de exibição, de modo que as identidades de origem seguem como
estavam.

Verificação — fixture
[plan22-background-operation.test.tsx](../../../../packages/tui/test/fixture/plan22-background-operation.test.tsx),
7 casos: a projeção V2 carregando o handle da chamada, o grupo fechado com o
estado da chamada e o handle, o histórico detalhado com o mesmo, a delegação
nomeando a filha, a operação terminada não sendo reportada como viva, o
subagente legado observado pelo status da sessão filha, e as duas vistas com
a mesma operação.

`bun test` em `packages/tui`: a suíte completa do pacote, 909 testes, 1 pulado
e 0 falhas; `bun typecheck` em `packages/tui`; `python3 positronic/scripts/positronic-fork.py verify` e `bun run check:arch`, 28 patches verificados, com o catálogo da família
`tui-capabilities` regenerado; `bun run docs:capabilities:check`; oxlint sem
aviso novo nos arquivos novos e sem aumento nos arquivos alterados.

Limites: a medição é em renderer de teste, com a projeção V2 adaptada; a
fonte V2 não pode ser observada viva, porque `GET
/api/session/:sessionID/message` responde 500 com `Unbound layer node:
@opencode/v2/SessionExecution`, a pendência da Fase 1. O estado do shell e da
delegação é o observado no retorno da chamada: sem interface do servidor, a
TUI não consulta o desfecho vivo, que é o trabalho do Plano 23, e uma linha
de shell pode continuar dizendo `still running` depois de o processo ter
terminado. O acesso ao handle é a leitura do identificador no histórico; a
navegação para a sessão filha já existia no subagente legado e continua, e
para a filha da delegação V2 ela depende da interface do servidor, e por isso
não foi habilitada. A expansão continua sendo estado de memória da rota. A
Fase 5, com a comparação entre as duas visões e a medição de memória, segue
pendente.

Pendência resolvida: o grupo fechado não esconde mais o trabalho que
sobreviveu à chamada.

## Fase 5 — Verificação e recuperação

- [x] Rodar testes focados e `bun typecheck` em `packages/tui` com Bun `1.4.2`. Exercitar terminal estreito e largo, falhas, permissão pendente, revert, paginação, eventos atrasados, retorno de handle com trabalho ativo e a limitação de mensagens históricas sem `time.completed`. Comparar cópia e exportação para a mesma janela nas duas visualizações. Verificar o retorno ao histórico detalhado pela preferência.
- [x] Comparar o mesmo roteiro, histórico e ambiente com o agrupamento ligado e desligado. Medir abertura, rolagem, troca de sessão, volume de requisições, pico e retenção de memória da TUI e do servidor separadamente. Registrar o efeito sobre a leitura e manter o piloto optante enquanto a decisão de default estiver pendente. [Fixtures da TUI](../../../../packages/tui/test/fixture/plan12-qualification.test.tsx) · [Plano 8](08-POSITRONIC_NATIVE_MEMORY_REFACTOR_PLAN.md#fase-15--qualificação-integrada-da-tui-e-perfil-de-retenção) · [Plano 13](13-POSITRONIC_ISSUES_0029_0048_REGISTRY_AND_PASTE_PLAN.md#registro-de-execução)

**Registro — 2026-11-27.** Revisão avaliada `ae8bc85336` (`main`), Bun `1.4.2`,
OpenTUI `0.9.9`, Solid `1.9.16` com o patch local, Linux x86_64 (Omarchy,
kernel `7.2.15-1-omarchy`).

A fase verificou o piloto contra a janela reconciliada e comparou as duas
visões com o mesmo roteiro, o mesmo histórico e o mesmo ambiente. O
agrupamento é uma decisão de leitura do lado do TUI: o servidor nunca sabe
dele, e a comparação mostra que a decisão não muda o trabalho do servidor nem
o estado que a TUI guarda.

Verificação da leitura — fixture
[plan22-verification.test.tsx](../../../../packages/tui/test/fixture/plan22-verification.test.tsx),
10 casos:

- o grupo fechado se lê igual num terminal estreito (64 colunas) e num largo
  (140): com a moldura embrulhada em uma linha, as duas mostram a contagem, a
  falha nomeada, o pedido de ação e o handle da operação viva;
- a falha, o pedido de ação e o trabalho em voo aparecem juntos no grupo
  fechado;
- a região revertida não é agrupada: a parte do revert e as seguintes
  renderizam como partes;
- o grupo expandido conserva o estado pela identidade quando a janela muda;
- a página anterior substitui a janela e as partes seguem a janela;
- um evento tardio muda o estado da operação: o status da sessão filha chega
  depois de a chamada ter concluído, e a operação passa de viva a terminada;
- uma chamada que devolveu handle mantém o trabalho visível nas duas visões;
- a mensagem histórica sem `time.completed` mantém a política do Plano 13 nas
  duas visões;
- a cópia e a exportação da mesma janela não mudam com a vista: o mesmo
  transcript;
- a preferência devolve o histórico detalhado: ligado, o grupo some;
  desligado, as partes voltam.

Comparação — fixture
[plan22-comparison.test.tsx](../../../../packages/tui/test/fixture/plan22-comparison.test.tsx),
4 casos, o mesmo roteiro (abrir, paginar, trocar de sessão, voltar, rolar), o
mesmo histórico e o mesmo ambiente, com o agrupamento desligado e ligado:

| medida | detalhado | agrupado |
|---|---|---|
| requisições de abertura | 4 | 4 |
| requisições da página anterior | 2 | 2 |
| requisições da troca de sessão | 4 | 4 |
| requisições do retorno | 0 | 0 |
| bytes servidos | 9.266 | 9.266 |
| bytes retidos no estado da TUI | 5.515 | 5.515 |
| linhas renderizadas | 16 | 12 |
| altura do conteúdo rolável | 16 | 15 |
| custo de um quadro | 0,06 ms | 0,06 ms |
| hidratação da janela | 0,46 ms | 0,49 ms |

Efeito sobre a leitura: o agrupamento muda o que está na tela — 16 linhas
contra 12 para a mesma janela — e nada mais. As requisições, os bytes
servidos, o estado retido e o lugar de leitura são os mesmos nas duas visões.
A retenção do lado da TUI foi medida como tamanho do estado guardado
(mensagens e partes) e o pico como linhas renderizadas e altura rolável.

Sonda viva em perímetro isolado, em
`~/.local/state/positronic-eval/runs/p22-phase5-20261127T172011Z/`: servidor do
checkout com `HOME`, `XDG_*` e `TMPDIR` próprios, porta `14781`, histórico
misto semeado (34 mensagens legadas, 49 partes e 32 mensagens V2).

- cada passagem do conjunto de requisições da TUI: 5 requisições, 18.664
  bytes e os mesmos status nas duas passagens (`sameWork` verdadeiro), o que
  confirma que o servidor não distingue as visões;
- memória residente do servidor: 423.124 kB antes da primeira passagem,
  425.132 kB depois dela e 427.384 kB depois da segunda; dez passagens do
  conjunto legado chegaram a 450.308 kB (cerca de 1,8 MB por repetição) e
  voltaram a 421.196 kB com o servidor ocioso por 60 s, sem requisições: o
  crescimento é lixo ainda não coletado, não retenção da janela, e não
  depende da vista;
- a fonte V2 respondeu 500 (`Unbound layer node: @opencode/v2/SessionExecution`),
  a pendência da Fase 1: a janela viva foi servida só pela fonte legada.

Limites: a medição do lado da TUI é em renderer de teste, com a projeção
reconciliada; a retenção foi medida como tamanho do estado e o pico como linhas
e altura rolável, e não como RSS do processo da TUI — a TUI viva não consegue
hidratar a janela contra o servidor do checkout por causa do defeito de
leitura V2, de modo que a memória de processo da TUI real não foi medida. A
medição do servidor é o RSS do processo real do checkout. Os tempos de quadro
e de hidratação são de renderer com transporte simulado. A comparação de cópia
e exportação é a função de transcript que a rota usa nas duas, e o comando não
foi exercitado num terminal real.

O piloto continua optante: a chave `grouped_history` segue com o padrão
`false`, e a decisão de default permanece pendente. A falta de interface do
servidor para o desfecho vivo da shell e da delegação continua sendo o
trabalho do Plano 23, e o defeito de leitura V2 continua pertencendo ao core
da sessão V2 e pedindo decisão de escopo.

Verificação: `bun test` em `packages/tui`, conjunto focado (Fases 5, 4, 3, 2 e
1, Plano 12, streaming-part e três regressões de sync) com 84 testes e 0
falhas; suíte completa do pacote com 923 testes, 1 pulado e 0 falhas; `bun
typecheck` em `packages/tui`; `python3 positronic/scripts/positronic-fork.py
verify` e `bun run check:arch`, 28 patches verificados, com o catálogo da
família `tui-capabilities` regenerado; `bun run docs:capabilities:check`;
oxlint sem aviso nos arquivos novos.

Pendência resolvida: a leitura do piloto se sustenta na janela inteira, e a
comparação mostra que a decisão de leitura não pesa no servidor nem no estado
da TUI.

## Registro de execução

Fase 1 concluída em 2026-11-27: baseline da janela reconciliada medido na
revisão `46f65c160e`, com fixture versionada e sonda viva em perímetro
isolado. O registro completo está na própria fase.

Fase 2 concluída em 2026-11-27: agrupamento e identidade de expansão
implementados sobre a revisão `3c7c8f240`, com a identidade do grupo presa à
sessão, à mensagem e à parte que o inicia, a âncora da posição de leitura e o
estado de expansão preservado pela identidade. O agrupamento nasce desligado
(`grouped_history`), de modo que o histórico detalhado continua sendo o
padrão. O registro completo está na própria fase.

Pendência aberta para as fases seguintes: `GET /api/session/:sessionID/message`
responde 500 nesta revisão, porque o nó `@opencode/v2/SessionExecution` não está
vinculado no grafo do servidor. A hidratação da sessão falha contra o servidor
do checkout e a página mista viva ficou medida apenas na fonte legada. A
correção pertence ao core da sessão V2 e precisa de decisão de escopo.

Fase 3 concluída em 2026-11-27: preferência e acesso aos detalhes
implementados sobre a revisão `94ac5ca2fb`. A preferência `grouped_history` é
optante e o padrão continua sendo o histórico detalhado; o grupo fechado
nomeia a falha de uma ferramenta e a chamada que espera permissão; e as ações
e saídas da mesma mensagem, a seleção, a cópia, a navegação por mensagem e o
conteúdo da exportação seguem com o mesmo significado. O registro completo
está na própria fase.

Fase 4 concluída em 2026-11-27: chamadas com trabalho em segundo plano
implementadas sobre a revisão `1f3c0963ac`. O histórico distingue a chamada da
operação que ela iniciou: a chamada concluída e o trabalho que continuou
aparece com o handle que o alcança, no grupo fechado e no histórico
detalhado. O estado do shell e da delegação é o observado no retorno da
chamada; o desfecho vivo depende da interface do servidor do Plano 23. O
registro completo está na própria fase.

Fase 5 concluída em 2026-11-27: verificação e recuperação executadas sobre a
revisão `ae8bc85336`. A leitura do piloto se sustenta na janela inteira —
terminal estreito e largo, falha, permissão pendente, revert, paginação,
evento atrasado, handle com trabalho vivo, mensagem histórica sem
`time.completed`, cópia e exportação, e o retorno ao histórico detalhado pela
preferência. A comparação com o agrupamento desligado mostra que a decisão de
leitura muda o que está na tela (16 linhas contra 12) e não muda as requisições,
os bytes servidos, o estado retido nem o lugar de leitura; no servidor do
checkout, o RSS cresce com as repetições e volta ao repouso quando o servidor
fica ocioso, o que confirma que a vista não pesa no servidor. O piloto segue
optante e a decisão de default continua pendente. O registro completo está na
própria fase.

Marcar cada caixa após verificar o item. Registrar abaixo da fase a revisão avaliada, o ambiente, a evidência e as pendências observadas.
