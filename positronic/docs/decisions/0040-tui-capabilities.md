# ADR 0040 — Capacidades e extensões TUI

- **Status:** Accepted
- **Date:** 2026-10-19
- **Phase:** F3.8 / RP0–RP4
- **Deciders:** operador (plano F3.8) + agente (auditoria e execução)
- **Companions:** ADR 0001 e auditoria F3.8

## Context

Navegadores, keybinds e editores próprios precisam compor a TUI upstream.

## Decision

Manter plugins próprios e a API pública @opencode-ai/plugin/tui; preservar funcionalidades e proteção de escopo.

O seletor de chat e a seleção automática usam o catálogo V2 da Location
efetiva e o mesmo critério de suporte de API do runner. A TUI atualiza esse
catálogo quando a integração ou o catálogo muda e valida novamente o modelo
na Location de destino antes de criar uma sessão. Os atalhos de recentes e
favoritos persistem a troca na sessão aberta.

Na hidratação de sessões, falha ou resposta inválida da projeção V2 impede
consolidar a leitura das projeções. O histórico confirmado permanece disponível
e uma nova tentativa consulta ambas novamente. A paginação da TUI e a
qualificação instalada permanecem registradas no plano de runtime nativo.

O diff mínimo e a distinção entre adições próprias e alterações upstream
ficam no [catálogo versionado](../../upstream/patches.json), família `tui-capabilities`.
O inventário [audit.json](../../upstream/audit.json) preserva a revisão original;
o catálogo de patches é regenerado da base por SHA e verificado por replay.

## Regression

- `packages/tui/test/config.test.tsx`
- `packages/tui/test/editor.test.ts`
- `packages/tui/test/feature-plugins/positronic/project-indicator-store.test.ts`
- `packages/tui/test/feature-plugins/positronic/project-indicator-wireframes.test.tsx`
- `packages/tui/test/feature-plugins/positronic/plugin-api-fixtures.test.ts`
- `packages/tui/test/feature-plugins/positronic/project-selection-regression.test.tsx`
- `packages/tui/test/util/session.test.ts`
- `packages/tui/test/cli/tui/prompt-submit-race.test.ts`
- `packages/tui/test/cli/cmd/tui/sync-undefined-messages.test.tsx`
- `packages/tui/test/cli/cmd/tui/sync.test.tsx`
- `packages/tui/test/cli/cmd/tui/sync-live-hydration.test.tsx`
- `packages/tui/test/cli/tui/data.test.tsx`
- `packages/tui/test/context/model-eligibility.test.tsx`

A verificação de integridade/replay cobre cada arquivo da família, incluindo
assets e suporte. Testes comportamentais exercitam o contrato em execução;
retirar o diff ou as adições próprias invalida o catálogo e/ou esses contratos.
Aceites e resultados são registrados no relatório F3.8, sem presumir sucesso.

## Elimination path

## Complemento — Agent Stats Projects (2026-11-22)

`/agent-stats` compõe a aba Projects pela API pública da TUI e pelo endpoint
tipado Positronic. A listagem usa somente a projeção leve do registry; a
varredura exige `Enter`, apresenta cobertura e mantém um resultado associado à
seleção atual. A rota não altera projeto, sessão nem envia prompt. Controles,
provas e limites de runtime estão registrados no [Plano 10](../plans/closed/10-POSITRONIC_AGENT_STATS_TUI_PLAN.md);
os arquivos incorporados e regressões permanecem na família
`tui-capabilities` do catálogo.

Adotar feature plugin paths e keybinds públicos quando disponíveis.

## Consequences and alternatives

Na revisão de uma release do Positronic, reavaliar os patches da família,
especialmente os mantidos por mais de seis meses. A alternativa de reescrever
o runtime é fora do escopo. A fachada não torna internals upstream estáveis;
mudanças de contrato exigem revalidação. Não muda autoridade de serve,
storage, política, defaults opt-in ou migração de HOME.

## Adendo — regressões das issues 0049 a 0052 (2026-12-14)

A [Fase 0 do Plano 30](../plans/closed/30-POSITRONIC_ISSUES_0049_0052_PLAN.md)
prepara as regressões que reproduzem o mecanismo de cada issue aberta. A
família `tui-capabilities` recebe
`packages/tui/test/fixture/tui-home.tsx` e
`packages/tui/test/routes/home-connect-0051.test.tsx`, que montam a Home com a
pilha de providers de produção e controlam o catálogo de dois destinos, com
atraso, falha e recuperação. O compositor real é montado e a regressão
captura o modal, o foco e o rascunho. Como `App` não é exportado, a fixture
replica o efeito automático de `packages/tui/src/app.tsx` e lê o fonte para
replicá-lo apenas enquanto a condição de catálogo vazio existir, de modo que a
regressão também quebra quando a Fase 4 remover o efeito.

## References

- [Plano F3.8](../plans/closed/POSITRONIC_F3_EXECUTION_PLAN.md#f38--reestruturação-para-independência-fork-patched)
- [Auditoria](../plans/closed/POSITRONIC_F3_FORK_PATCHED_AUDIT_PLAN.md)
# Adendo — issue 0017: mounts e diagnóstico

Setup explica que o host e o usuário da imagem precisam acessar os mounts.
Detalhes de runtime mostram a etapa/causa sanitizada e avisos de labels
Percival; containers legados não satisfazem `Ready` nem são adotados.

## Complemento — indicador de projeto (2026-10-22)

A [ADR 0049](./0049-tui-project-indicator.md) compõe os slots existentes com
ordem 50 e estado privado por ativação de PositronicRoutes. Preserva os
footers nativos como fallback. A cobertura adicional da família
`tui-capabilities` exercita concorrência, lifecycle e apresentação de Home/Chat.

## Complemento — fixtures de rotas e lifecycle (2026-10-22)

A [issue 0024](../issues/closed/0024-tui-route-tests-missing-plugin-lifecycle.md)
centraliza os defaults de registro em
`packages/tui/test/feature-plugins/positronic/plugin-api-fixtures.ts`.
Os sete arquivos de testes de rota usam uma instância própria, com
`lifecycle` tipado pelo contrato público, `AbortController`, callbacks de
descarte e resposta HTTP válida para a consulta inicial do indicador.
`await using` encerra cada instância mesmo quando uma asserção falha.

`plugin-api-fixtures.test.ts` verifica que o registro de PositronicRoutes
adiciona o callback de descarte do indicador e que invocá-lo cancela uma
requisição em andamento, independentemente do abort do lifecycle. Também
cobre isolamento entre instâncias, remoção de callbacks e cleanup assíncrono.
A mudança é de fixture; não altera o contrato obrigatório de `TuiPluginApi`
nem código de produção. Permanece na família `tui-capabilities`, sem novo patch.

## Adendo — Stage-2 (2026-11-02)

A [ADR 0053](./0053-trusted-vps-mcp-policy.md) registra as decisões aprovadas
para VPS dedicada, identidade/lock, hardening e chamadas MCP. A execução, os
checks e os limites de qualificação ficam no plano Stage-2 ativo.

## Adendo — E1–E4: identidade de criação, histórico e título (2026-11-19)

A Home mantém uma intenção de criação com IDs estáveis de sessão e mensagem,
estado de criação/admissão/incerteza e destino separado da sessão. `/new` e
`/clear` iniciam a ação centralizada sem importar a sessão anterior; o prompt
captura texto, partes, destino e intenção antes de awaits, e o timer de
navegação confere o token da intenção antes de publicar a rota. Um resultado
recusado não apaga o sinal de criação nem reconcilia criação/placement em
andamento.

A hidratação rejeita erro HTTP ou resposta inválida antes de consolidar a
sessão, preserva o histórico já confirmado e permite retry; a lista é limitada
a uma janela visível. A TUI consulta as projeções legada e V2, adapta
mensagens públicas de usuário/assistente, dá precedência à projeção V2 e
deduplica por ID. O evento `session.next.title.updated` é aplicado na lista
viva, e o diálogo de rename pré-preenche a sugestão local derivada do primeiro
input do usuário enquanto o título ainda é o padrão de criação — leitura
somente, sem escrita sem confirmação do operador e sem backfill mutante.

O Navigator separa seleção efetiva da rota, seleção global persistida do
operador e cursor de inspeção; Enter preserva a decisão global já registrada na
[ADR 0049](./0049-tui-project-indicator.md). As fontes incorporadas e as
regressões desta família estão no catálogo versionado e em `families.json`.

## Adendo — seleção durável de modelo V2 (2026-11-19)

A TUI recupera a seleção de modelo e variante da projeção V2 da sessão e usa
a Location dessa projeção para o catálogo. A seleção persistida continua
visível se o modelo deixar de estar disponível, e o operador pode escolher
outro modelo elegível. Sessões sem seleção durável mantêm a recuperação pelo
histórico. O plano da issue 0041 registra a cobertura e os limites da prova.

## Adendo — bootstrap e hidratação sob demanda (2026-11-21)

A lista de sessões usa `projection: "light"` e mantém filtros e escopo por
workspace; somente `--continue` espera essa lista durante o bootstrap. A
reconciliação preserva eventos concorrentes e detalhes já hidratados. A
inserção de uma sessão hidratada por ID registra uma revisão no store. Uma
lista capturada antes dessa revisão preserva a sessão mesmo quando ainda
não chegou um evento de título. A Home
normal não inicia listagem ou inventários secundários em segundo plano.
Comandos, recursos MCP, LSP, status de sessão, formatadores, autenticação,
Console, VCS e demais catálogos são carregados por seus consumidores, com
deduplicação por workspace/Location e descarte de respostas obsoletas.

A hidratação inicial mescla projeções legada e V2 numa janela de 30 mensagens,
preservando streaming e deduplicação por ID. Diff é adiado até montar o slot
visível de arquivos. A seleção V2 fresca prevalece sobre cache anterior; uma
troca de modelo concorrente à consulta prevalece sobre sua resposta, e
histórico legado permanece fallback para sessões sem seleção V2. Esses
comportamentos estão cobertos pelos testes de regressão listados acima.

A implementação não qualifica paginação de histórico legado/misto nem ganho
de memória ou latência; a verificação única de navegação e medição continua
no [Plano 08, Fase 5](../plans/closed/08-POSITRONIC_NATIVE_MEMORY_REFACTOR_PLAN.md).

## Adendo — detalhe do diff carregado sob demanda (2026-11-21)

O visualizador de diff da TUI recebe a prévia do turno (com contexto finito)
e carrega o diff completo do arquivo selecionado sob demanda, um arquivo por
vez, pela rota de diff com o parâmetro `file`. A troca de arquivo troca o
patch exibido; a prévia dos demais arquivos permanece a que foi servida.

A mudança é do caminho de leitura da apresentação: o diff do arquivo
selecionado é pedido quando ele é selecionado, em vez de vir materializado
com a prévia de todos os arquivos.

## Adendo — painel `/agent-stats` na TUI (2026-11-22)

A rota `/agent-stats` abre um painel de leitura com as abas `1 Agent`,
`2 MCP` e `3 Projects`. A aba Agent mostra consumo atual, perímetro e fonte,
minigráfico de `memory.current`, pico do cgroup, máximo observado, composição,
swap, pressão e eventos. A aba MCP lista instâncias visíveis da Location
atual. A aba Projects lista o registry e mede só o projeto escolhido com
`Enter`. Comando, teclas, fontes, a diferença entre pico do kernel e máximo
amostrado, escopos que não se somam, falha de atribuição MCP e cobertura
parcial estão no README da feature. O veredito de custo e os hashes da
fixture estão no [Plano 10](../plans/closed/10-POSITRONIC_AGENT_STATS_TUI_PLAN.md):
apresentação e ciclo de vida aprovados; o pico pareado ficou inconclusivo e
não é custo aprovado. A release operacional permanece não instalada.

O painel nasce fechado: a Home e o primeiro turno não consultam métricas nem
iniciam coletores. A amostragem começa no montaje da rota, com uma requisição
pendente por painel e o próximo tique agendado só depois da amostra anterior,
sem fila de ticks atrasados. A cadência é de 2 s, o recuo em falha chega a
30 s, e a série retém 150 amostras com expiração por tempo. Uma troca de
geração limpa a série, o máximo e as referências de evento; erro sem troca
mantém a última leitura marcada como antiga. O relógio monotônico do cliente
mede os intervalos, e uma resposta que chega depois da saída da rota é
descartada. O RSS da TUI local aparece em linha própria e nunca é somado ao
grupo do agente.

Nenhuma ação do painel envia prompt, troca o projeto da sessão ou escreve no
cgroup. A rota preserva a origem: reabri-la não empilha rotas.

## Adendo — colagem e histórico de streaming (2026-11-25)

O submit expande uma parte de texto colado somente enquanto seu marcador ainda
existe no compositor. Apagar ou editar o marcador remove o conteúdo do prompt.
Mensagens históricas sem `time.completed` são renderizadas como Markdown quando
o status da sessão é `idle`; estado desconhecido ou ocupado preserva a proteção
de streaming em texto simples.

## Adendo — rascunho e navegação do histórico

O JSONL de histórico continua compartilhado; cada compositor mantém sua
própria posição e captura texto, partes, cursor e modo ao entrar no histórico.
Voltar à posição mais recente restaura a captura, mesmo quando seu texto é
idêntico ao de uma entrada. Edições de uma entrada recuperada não alteram o
histórico nem substituem o rascunho capturado ao navegar novamente. Envio,
limpeza e troca de sessão ou Location reiniciam a navegação. O Plano 21 registra
as verificações e seus limites.

## Adendo — colagem, undo e seleção

O compositor mantém as partes removidas junto aos IDs dos extmarks para que
undo e redo recuperem a parte associada, sem enviar marcadores ausentes ou
alterados. Cópia expande apenas marcadores inteiros na seleção. Na volta do
editor externo, índices de texto são convertidos em células do OpenTUI;
tabulações ocupam duas células. O envio usa um snapshot das partes capturado
antes das operações assíncronas. A evidência e os limites constam no Plano 21.

## Adendo — admissão idempotente do compositor

Antes da admissão normal, o compositor associa o snapshot do rascunho a uma
tentativa pendente com sessão, message ID e payload imutáveis. Uma resposta
perdida repete a mesma tentativa. Se o rascunho foi editado, a TUI primeiro
reconcilia a tentativa pendente e então admite a edição com um novo message ID;
a limpeza só ocorre quando o snapshot confirmado ainda é o rascunho atual.
Shell e comandos legados preservam seus fluxos próprios. O Plano 21 registra a
simulação e os limites da verificação.

## Adendo — rolagem no envio

`tui.session.submit_scroll` aceita `"bottom"` (default compatível) e
`"keep"`. O callback de submit do compositor normal e o callback exposto ao
slot `session_prompt` compartilham a mesma decisão: o default solicita o salto
ao fim; `keep` não o solicita. O `stickyScroll` do transcript continua sendo a
autoridade para acompanhar conteúdo novo quando já está no fim e conservar a
âncora quando a leitura está acima dele. Paginação anterior, troca de sessão e
os comandos explícitos de primeiro/último não usam essa preferência. A prova e
os limites estão no Plano 21.

## Adendo — permissões de sessões filhas

A rota de uma filha exibe seus próprios pedidos de permissão; a raiz agrega
somente ela e as filhas diretas conhecidas. Na abertura ou reconexão, a TUI
consulta a lista legada pendente e a lista V2 por sessão relevante. A leitura
guarda a geração observada por sessão e não substitui estado alterado por um
evento posterior, portanto uma resposta recebida de outra TUI não é
ressuscitada por uma resposta HTTP atrasada. Eventos preservam o escopo de
diretório/workspace para a resposta legada. Perguntas continuam abaixo das
permissões e o rodapé da filha permanece montado após a resolução. A evidência
e os limites estão no Plano 21.

## Adendo — abertura por ID de sessão

O seletor mantém `roots: true` e os filtros de título, fixados e destino para
a listagem ordinária. Quando o texto é um ID completo `ses_*`, consulta a
sessão diretamente no diretório do destino vigente; a resposta só entra como
opção se confirmar o mesmo ID. Isso permite abrir filhas (inclusive IDs
determinísticos da agenda) e sessões arquivadas por referência explícita, sem
listá-las na navegação normal. Uma geração local invalida a busca quando o
texto, destino ou workspace mudam; eventos de remoção também ocultam o
resultado. A navegação continua usando a rota normal. A evidência e os limites
estão no Plano 21.

## Adendo — referências em mensagens

O menu de ações de mensagens oferece uma ação explícita para cada ID `ses_*`
distinto presente nas partes de texto e usa o mesmo resolvedor de ID do
seletor: só navega se a leitura direta retornar aquele exato ID. O OpenTUI
0.9.9 oferece `inlineHook` e `targetAt` para spans de Markdown, mas esta
entrega não instala clique em spans. O clique no conteúdo apenas abre o menu
quando não há seleção; portanto o Markdown, a cópia, a seleção e o texto de
código continuam sem semântica extra de clique. A evidência e os limites estão
no Plano 21.

## Adendo — diálogos e seletor de modelos

`DialogPrompt` expõe uma ação `Submit` visível e clicável que compartilha o
mesmo callback do atalho configurável; enquanto ocupado, o editor fica
suspenso e a ação não é renderizada. `DialogSelect` mantém o rodapé fora da
área rolável e permite marcar ações destrutivas com a cor de erro.

O seletor de modelos usa o catálogo V2 elegível da Location como autoridade,
filtrando API incompatível, modelos desativados e deprecated. Favoritos,
recentes, agrupamento e a ação de provider são derivados desse catálogo, não
do indicador legado de conexão. A distinção entre catálogo carregando, vazio e
elegível permanece explícita no texto e nas ações do diálogo. A evidência e os
limites estão no Plano 21.

## Adendo — agrupamento do histórico da sessão (2026-11-27)

O histórico agrupado da TUI é uma preferência optante: a chave `grouped_history`
do KV, com o padrão `false`, mantém o histórico detalhado como configuração
inicial. O operador liga o piloto pelo comando `session.toggle.grouped` ou
pela tecla que associar ao keybind `session_toggle_grouped`.

A identidade do grupo é a sessão, a mensagem e a parte que o inicia, e o estado
de expansão é guardado por essa identidade. O grupo fechado nomeia a falha de
uma ferramenta e a chamada que espera permissão, casada pelo `callID` com todos
os pedidos pendentes da sessão; o pedido continua sendo atendido pelo painel
de permissões. O grupo aberto renderiza as mesmas partes e os mesmos
renderizadores do histórico detalhado, de modo que diffs, saídas, seleção,
cópia, navegação por mensagem e exportação mantêm o mesmo significado. A
última parte da mensagem é marcada em um único lugar para as duas visões, e
portanto a política de renderização das mensagens históricas sem
`time.completed` não muda com o agrupamento. A evidência e os limites estão no
Plano 22.

## Adendo — chamadas com trabalho em segundo plano (2026-11-27)

O histórico da TUI distingue a chamada do estado da operação que ela iniciou.
A chamada tem o estado que a projeção entrega; a operação tem estado próprio e
pode continuar viva depois de a chamada ter concluído. O grupo fechado nomeia
a operação viva com o handle que a alcança, como já nomeia a falha e o
pedido de ação, e o histórico detalhado mostra a mesma linha sob a chamada.

O handle vem da saída estruturada que a chamada reportou: o id do job do
shell em segundo plano e o id da delegação, com a sessão da filha; o
subagente em segundo plano do legado traz o id da sessão filha no metadata
da chamada. A projeção V2 carrega essa operação junto da parte, e a TUI a
observa ao vivo quando pode, pelo status da sessão filha do subagente legado.
O estado do shell e da delegação é o observado no retorno da chamada: o
desfecho vivo depende da interface do servidor do Plano 23. Goals e agendas
continuam usando suas identidades de origem e seus workshops. A evidência e
os limites estão no Plano 22.

## Adendo — verificação e recuperação do agrupamento (2026-11-27)

O piloto do histórico agrupado foi verificado contra a janela reconciliada e
comparado com o mesmo roteiro, histórico e ambiente, com o agrupamento
desligado e ligado. A comparação mediu as duas visões separadamente: o lado
da TUI (janela, requisições, bytes servidos, estado retido, linhas
renderizadas e altura rolável) e o lado do servidor (requisições, bytes e
memória residente do processo real).

O resultado é que o agrupamento é uma decisão de leitura do lado do TUI: as
requisições, os bytes servidos, o estado retido e o lugar de leitura são os
mesmos nas duas visões, e o que muda é o número de linhas na tela. No
servidor do checkout, a memória residente cresce com as repetições da janela e
volta ao repouso quando o servidor fica ocioso, de modo que a vista não pesa
no servidor.

O grupo fechado se lê igual em terminal estreito e largo, e a cópia e a
exportação da mesma janela não mudam com a vista: ambas leem as mesmas partes
da mensagem. A preferência continua sendo a volta ao histórico detalhado, e o
piloto continua optante enquanto a decisão de default estiver pendente. A
evidência e os limites estão no Plano 22.

## Adendo — painel de atividades da sessão (2026-11-27)

O painel de atividades abre pelo rodapé da sessão e por `ctrl+shift+v` e
mostra, sob um escopo nomeado, as fontes que já têm consumidor: as
ocorrências da agenda ligadas à sessão e o goal da sessão dona. A rota
`/activity-panel` é um plugin próprio da família `tui-capabilities` e
registra a entrada no slot `session_prompt_right` do compositor da sessão.

O painel só lê. A agenda é filtrada pela sessão antes de qualquer
histórico, e cada leitura de histórico leva `limit` explícito e a
`directory` da sessão; o goal é lido pela sessão dona. A lista de origem
é derivada do que o servidor respondeu: lista vazia, fonte indisponível e
estado desatualizado com a última leitura datada e a falha visível. A
correlação do pai é o alvo V2 e, no legado, o `sessionID` da agenda.

Enquanto o servidor não oferecer uma consulta de runs por sessão, o atalho
para o Schedule Workshop e o Goal Workshop substitui o link direto e o
painel declara a fonte que não tem leitura própria. O escopo de projeto, as
demais fontes e as ações entram quando a operação do servidor for
qualificada; a evidência e os limites estão no Plano 23.

## Adendo — correlação das fontes do painel de atividades (2026-11-27)

O painel de atividades deixou de listar as fontes lado a lado e passou a
listar **um trabalho por linha**. A ocorrência da agenda, a entrada que
ela admitiu e a filha que ela abriu descrevem o mesmo trabalho de ângulos
diferentes; contá-los como três trabalhos levava o operador a errar a
contabilidade da sessão. A dobra é por identidade de origem — `scheduleID`
e `runID` — e o que não casa por essa identidade fica na sua própria linha,
com a evidência que existe e nada além.

Os estados deixaram de ser um veredito único. O detalhe mostra o ciclo de
vida (admissão, promoção, execução e desfecho), cada fase com a evidência
da fonte que a relata e a marcação de ausência quando nenhuma a relata, e
mostra o estado do run, da entrada, da filha e do processo em linhas
próprias. A divergência entre esses estados é exibida, não resolvida: um
run terminado com a filha ativa, um cancelamento pedido com o trabalho
seguindo e um processo em dúvida ao lado de um run completo são estados
reais do sistema.

A fila da sessão deixou de ser reconstruída pelo histórico de eventos. O
histórico se lê para frente a partir de um cursor, então uma entrada
admitida há muito e ainda pendente fica atrás das páginas mais novas. A
reconstrução passou a ser uma consulta de estado limitada e com totais, e o
servidor ganhou `GET /experimental/positronic/session/:sessionID/activity`
para a leitura de entrada, delegação e processo da sessão dona. As
delegações são lidas pelo vínculo do pai e pela Location da sessão, e os
processos de shell pelo recibo, com dono e Location conferidos. A leitura
não promove, não dispõe, não acorda e não gera nada.

A navegação para a filha abre a sessão filha, que vive na mesma Location
da sessão lida, e a leitura da filha fica no escopo autorizado do painel.
A evidência e os limites estão no Plano 23.

## Adendo — ações por fonte e confirmação de desfecho (2026-11-27)

O painel deixou de ser apenas uma leitura. `x` cancela o trabalho
selecionado, e a ação pertence à fonte que dona da evidência: a agenda
cancela a ocorrência e a filha que ela abriu, a sessão cancela a delegação
que ela abriu e para o processo de shell que ela possui. Um trabalho sem
dono próprio, como uma entrada pendente de um humano, não tem ação e o
painel diz isso.

A resposta da operação não é o desfecho. Depois da ação o painel relê as
fontes e relata o estado da **identidade original** — o run, a delegação
ou o job. Um cancelamento que o dono não honrou é relatado como pedido,
nunca como feito, e uma resposta perdida continua mostrando o estado
confirmado, com a falha nomeada. O texto do desfecho é contrato: é ele
que o operador lê.

O contrato do produtor mudou. A rota de cancelamento da agenda devolvia
`delegation cancelled` mesmo depois de ignorar uma falha de
`SessionDelegation.cancel`; agora ela cancela a delegação e **relê o
estado pela identidade original**, e só afirma o cancelamento quando a
delegação está terminal e diz `cancelled`. Uma falha que não é "não
encontrado" vira erro interno, e uma delegação ausente vira 404. O mesmo
vale para as novas rotas `POST
/experimental/positronic/session/:sessionID/delegation/:delegationID/cancel`
e `POST /experimental/positronic/session/:sessionID/process/:jobID/cancel`,
que autorizam pelo vínculo do pai e pela Location da sessão e devolvem o
estado lido de volta.

Para que o cancelamento do shell de sessão alcance o processo, o
supervisor de shell passou a ser um serviço do processo: o registro dos
processos vivos é do servidor inteiro, e não de uma instância de grafo.
Assim a ferramenta que lança o processo e a operação que o para alcançam
o mesmo processo, mesmo em grafos de serviço diferentes. O shell fixo da
agenda conserva a regra do Plano 18: o slot só fecha depois que o
supervisor confirma o estado terminal.

A evidência e os limites estão no Plano 23.

## Adendo — verificação e recuperação do painel de atividades (2026-11-27)

A verificação do painel encontrou duas falhas de honestidade e as corrigiu
antes de fechar a fase.

A primeira é a resposta atrasada. Cada leitura pertence ao escopo que a
pediu: o painel guarda a identidade do escopo das entradas na tela, descarta
a resposta de uma leitura superada e relê o escopo novo quando a sessão ou o
projeto muda. As entradas do escopo antigo saem da tela com ele, e nunca
aparecem sob o cabeçalho de outra sessão.

A segunda é o corte do teto. A leitura do histórico da agenda é limitada, e o
produtor passou a dizer quantas ocorrências a agenda tem. O painel declara o
que o limite deixou de fora pela regra única `omittedByBound`; um servidor
que não envie o total deixa o corte desconhecido, e o painel não afirma
nenhum. A contagem vem do store da agenda e o total é obrigatório na
resposta do servidor.

As duas regras são contrato de leitura: o painel não mostra o trabalho de
outro escopo, não mostra um histórico truncado como inteiro e não mostra um
estado que o produtor não confirmou. A evidência e os limites estão no
[Plano 23](../plans/closed/23-POSITRONIC_TUI_ACTIVITY_PANEL_PLAN.md).

## Adendo — reconciliação de permissões canceladas (2026-12-14)

A TUI remove apenas o par sessão/pedido ao receber `permission.v2.canceled` e
invalida as leituras iniciadas antes do evento, de modo que um snapshot anterior
não recria a pendência. A confirmação passou a consumir o resultado da rota V2
do destino da sessão: um `404 PermissionNotFoundError` inicia uma leitura
autoritativa que não reutiliza o snapshot anterior à confirmação, e uma falha de
rede mantém o próprio feedback sem repetir a autorização. Se a leitura falhar,
nova reconciliação continua possível, inclusive ao reconectar. A confirmação
fecha somente quando o pedido removido é o que ela exibia; outros pedidos, e as
perguntas válidas, permanecem, e a visibilidade do compositor é recalculada.

A evidência e os limites estão na [Fase 2 do plano 30](../plans/closed/30-POSITRONIC_ISSUES_0049_0052_PLAN.md).
