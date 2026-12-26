# Plano 21 — Correções de uso diário da TUI

**Encerrado no checkout em 2026-12-26.** Corrigir rascunho, colagem, rolagem, permissões, navegação e diálogos da TUI de tela cheia. Usar o OpenCode v2.4.1 em `6f0514052a3c859894ad01bb14cc14dda1e44b96` como referência de comportamento. [Avaliação comparativa](../../reports/POSITRONIC_OPENCODE_FEATURE_EVALUATION_2026-11-25.md#avaliação-comparativa-da-tui)

## Dependências e contrato

- Iniciar este plano após a paridade no checkout e a qualificação da candidata na [Fase 5 do Plano 20 — OpenTUI 0.9.9](20-POSITRONIC_OPENTUI_UPGRADE_PLAN.md#fase-5--qualificação-da-candidata-e-recuperação). Partir da revisão qualificada e reusar os resultados aplicáveis à base.
- Usar `opencode serve` como autoridade para sessão, Location e permissões. O compositor normal já envia a `POST /api/session/:sessionID/prompt` com `resume: true`. O shell interativo, os comandos slash do servidor e a interrupção atual passam pela API legada. Preservar esses caminhos e a reconciliação das mensagens durante as correções de interface. [Compositor](../../../../packages/tui/src/component/prompt/index.tsx) · [Rota de sessão](../../../../packages/tui/src/routes/session/index.tsx)
- Preservar configuração, tema, atalhos, slots de plugins, indicador de projeto e navegação de volta das rotas próprias. Usar defaults compatíveis com configurações existentes.
- Tratar texto, anexos e menções como partes do rascunho. Reter os dados necessários para rascunho e undo. A colagem cujo marcador foi removido ou alterado fica fora do próximo envio.

[ADR 0001 — Incorporação seletiva](../../decisions/0001-fork-strategy.md) · [ADR 0040 — Extensões da TUI](../../decisions/0040-tui-capabilities.md) · [ADR 0049 — Indicador de projeto](../../decisions/0049-tui-project-indicator.md)

## Implementação por fases

Executar as fases 1 a 9 em ordem, uma por vez. Primeiro estabilizar o rascunho e o histórico. Em seguida, verificar colagem e partes, reconciliar o envio e então ajustar a rolagem sobre esse fluxo. Depois, tratar permissões e busca por ID. A fase 7 é opcional e depende do resolvedor concluído na fase 6. Prosseguir para diálogos e modelos quando a fase 7 estiver concluída ou adiada. Verificar cada fase antes de avançar e usar a fase 9 para os cenários de integração restantes.

### Fase 1 — Rascunho e histórico

- [x] A posição de navegação hoje é compartilhada no provider de histórico, a volta ao índice zero devolve um prompt vazio e `move` pode recusar texto fora do histórico. Dar ao compositor a posição e a captura do rascunho, mantendo o repositório JSONL compartilhado. No primeiro passo aceito a partir do rascunho, capturar texto, partes, cursor e modo normal ou shell. Restaurar a captura ao voltar à posição mais recente. Definir o retorno após editar uma entrada recuperada e reiniciar a navegação em envio bem-sucedido, limpeza explícita ou troca da identidade do compositor. Usar as regras de borda do editor e verificar também um rascunho não vazio que coincida com uma entrada do histórico.

**Critérios de conclusão**

- [x] Verificar a ida ao histórico e a volta ao rascunho em modo normal e shell, inclusive quando o texto coincide com uma entrada anterior.

Execução no checkout sobre `b2022acfc28f`, com Bun 1.4.2: navegação isolada
por compositor, JSONL compartilhado e regras de borda existentes. Ao navegar
após editar uma entrada, a edição é descartada e o rascunho inicial é
restaurado ao retornar. Testes de histórico cobrem os dois modos, texto igual,
anexo, cursor, limites, edição e isolamento; `bun test test/prompt` passou
(26 testes) e `bun typecheck` passou em `packages/tui`. A verificação cobre a
lógica de navegação e sua ligação inspecionada no compositor; não houve smoke
interativo ou instalação da release. Undo, colagem e admissão permanecem nas
fases seguintes. O catálogo da família `tui-capabilities` foi regenerado;
`positronic-fork.py verify` e `bun run check:arch` passaram no checkout.

### Fase 2 — Colagem, undo e menções

- [x] Separar o manejo de undo e cópia do caminho de envio. Recuperar o conteúdo colado quando o undo recuperar seu marcador rastreado. A cópia expande somente os marcadores contidos na seleção. Conferir se deslocamentos recebidos na restauração de menções estão em índices de texto ou células do terminal e converter na fronteira do editor. Exercitar tabulações, caracteres largos, emoji e menções repetidas. Preservar o tratamento de anexos e o snapshot do prompt capturado antes de operações assíncronas.

**Critérios de conclusão**

- [x] Verificar remoção, edição e restauração de marcadores, cópia parcial e payload efetivamente enviado com anexos e menções.

Execução no checkout sobre `21c1ea89e`, Bun 1.4.2 e OpenTUI 0.9.9:
undo/redo de extmark exercitado em textarea real; testes cobrem remoção,
edição, cópia parcial, marcadores iguais, anexos, menções repetidas,
tabulação, caracteres largos e emoji. `bun test test/prompt` (30 testes),
`bun typecheck`, verificação do catálogo e `bun run check:arch` passaram.

A requisição efetiva foi observada em 2026-12-26 sobre o checkout atual, com
Bun 1.4.2. A fixture monta o compositor da Home e lê o `POST
/api/session/:id/prompt`. Com o marcador intacto, o corpo leva `resume: true`,
o texto expandido `ask @agent alpha\nbeta`, o arquivo `a.png` e a menção
`agent`. Com o marcador editado, o texto enviado permanece `ask @agent
[edited]` e o arquivo e a menção continuam no mesmo corpo. `bun test
test/routes/prompt-payload.test.tsx` passou (1 teste, 6 expectativas, ~133 ms).
Não houve instalação ou teste interativo da release.

[Histórico local](../../../../packages/tui/src/prompt/history.tsx) · [Compositor](../../../../packages/tui/src/component/prompt/index.tsx) · [Plano 13 — Colagem](13-POSITRONIC_ISSUES_0029_0048_REGISTRY_AND_PASTE_PLAN.md#registro-de-execução) · [Restauração upstream](https://github.com/anomalyco/opencode/blob/6f0514052a3c859894ad01bb14cc14dda1e44b96/packages/tui/test/prompt/history-composer.test.tsx) · [PR #63989](https://github.com/anomalyco/opencode/pull/63989) · [PR #61460](https://github.com/anomalyco/opencode/pull/61460)

### Fase 3 — Admissão e recuperação do envio

- [x] No fluxo de envio normal, associar o rascunho submetido ao message ID antes da chamada. Hoje, o fluxo da home pode reaproveitar seu ID reservado, mas um novo envio na sessão aberta gera outro ID mesmo após mostrar a mensagem de retry do mesmo prompt. Em caso de resposta perdida, reconciliar a mesma tentativa com o mesmo ID e payload antes de limpar o rascunho ou mudar a rolagem. Uma edição do payload inicia outra intenção depois de reconciliar a anterior. Reusar a proteção atual contra envios simultâneos.

**Critérios de conclusão**

- [x] Simular admissão com resposta perdida e conferir que o retry preserva ID e payload e resulta em uma única entrada.

Execução no checkout sobre `f66538161`, com Bun 1.4.2: o compositor mantém
uma tentativa pendente normal antes da requisição, inclusive o snapshot para o
histórico. A simulação perde a primeira resposta, confirma que o retry usa o
mesmo message ID e payload e deixa uma única admissão; outra simulação reconcilia
a tentativa anterior antes de gerar uma identidade para o rascunho editado.
Uma edição durante a requisição confirmada não é limpa. `bun test test/prompt`
(32 testes) e `bun typecheck` passaram em `packages/tui`. A prova usa o
adaptador de admissão e a ligação inspecionada no compositor; não reproduz uma
perda de transporte contra `opencode serve` instalado. A pendência de fixture
integrada da Fase 2 permanece separada.

### Fase 4 — Rolagem no envio e no streaming

- [x] Adicionar preferência de rolagem ao enviar na sessão aberta. Manter o salto ao fim como padrão. Com `keep`, conservar a âncora durante o envio e o streaming quando a leitura estiver acima do fim e seguir o fluxo quando já estiver no fim. Cobrir o `on_submit` do slot `session_prompt` e o `onSubmit` do compositor padrão. Conferir a interação com `stickyScroll`, carregamento de páginas anteriores, troca de sessão e salto explícito para o fim.

**Critérios de conclusão**

- [x] Comparar o comportamento padrão e `keep` acima do fim e no fim do histórico, com o compositor padrão e com o slot.

Execução no checkout sobre `791d7e5ef0`, com Bun 1.4.2: a nova preferência
`tui.session.submit_scroll` aceita `bottom` (default) e `keep`. Os callbacks
do compositor normal e do slot `session_prompt` usam o mesmo handler. A
fixture de scrollbox compara ambos os caminhos: o default salta e permanece no
fim durante conteúdo novo; `keep` conserva uma âncora acima do fim durante o
streaming e continua seguindo o conteúdo quando já está no fim. Inspeção do
fluxo confirma que `stickyScroll` preserva essa distinção, enquanto paginação
anterior, troca de sessão e o comando explícito de último continuam com seus
saltos próprios, independentes da preferência. `bun test
test/routes/session-submit-scroll.test.tsx test/config.test.tsx` (13 testes),
`bun typecheck`, verificação do catálogo e `bun run check:arch` passaram em
`packages/tui`. Não houve instalação nem smoke contra `opencode serve`; a
fixture integrada de payload da Fase 2 permanece pendente e não bloqueia esta
fase.

[Chat](../../../../packages/tui/src/routes/session/index.tsx) · [Sync e permissões](../../../../packages/tui/src/context/sync.tsx) · [Seletor de sessões](../../../../packages/tui/src/component/dialog-session-list.tsx) · [PR #64343](https://github.com/anomalyco/opencode/pull/64343) · [PR #62262](https://github.com/anomalyco/opencode/pull/62262)

### Fase 5 — Permissões de sessões filhas

- [x] A rota hoje agrega pedidos da raiz e das filhas diretas presentes no sync e devolve uma lista vazia em uma filha. Exibir o pedido da filha em foco acima de seu rodapé e preservar o agregado na raiz. Resolver os vínculos e reconciliar pedidos pendentes com as operações de leitura legada e V2 já existentes, inclusive ao abrir depois do evento ou reconectar. Identificar cada pedido por geração, sessão dona, request ID e escopo de origem. Reutilizar a resposta correspondente, tratar um pedido resolvido em outra TUI e restaurar foco segundo a pilha de diálogos. Preservar a precedência sobre perguntas e o rodapé de navegação das filhas. Exercitar permissões reais fora do piloto delegado do Plano 19 quando necessário. A política dessa delegação bloqueia `ask` no teto de autoridade.

**Critérios de conclusão**

- [x] Validar descoberta inicial, reconexão e resolução concorrente de pedidos, incluindo o retorno do foco à sessão certa.

Execução no checkout sobre `89095b702`, com Bun 1.4.2: a sessão raiz agrega
somente seus pedidos e os das filhas diretas; uma filha exibe o pedido do seu
próprio ID acima do rodapé. Quando a rota conhece esses IDs, consulta as listas
pendentes legada e V2; o estado é indexado por sessão e request ID, e uma
geração por sessão impede que uma resposta de leitura anterior restaure um
pedido resolvido por outra TUI. Eventos guardam o diretório/workspace de origem
para a resposta legada. A fixture cobre agregação raiz/filha, descoberta V2
depois da abertura e a corrida asked → replied → leitura atrasada. A hierarquia
de montagem mantém permissões antes de perguntas e do rodapé; ao resolver, o
`Show` desmonta somente o prompt e devolve o foco normal à rota da sessão
atual. `bun test test/routes/session-permissions.test.ts
test/cli/cmd/tui/sync-v2-live.test.tsx` (11 testes), `bun typecheck`,
verificação do catálogo e `bun run check:arch` passaram em `packages/tui`.
Não houve uma permissão real contra `opencode serve`: a política de delegação
do Plano 19 continua bloqueando `ask` no teto e não foi alterada.

### Fase 6 — Busca por ID e navegação

- [x] No seletor, manter busca por título, fixados e escopo de projeto. Reconhecer IDs completos aceitos pelo servidor, inclusive os IDs determinísticos de filhas da agenda. Conferir o escopo escaneado pelo seletor no momento da consulta usando projeto, Location e workspace autoritativos antes de exibir ou navegar. Um `session.get` por ID pode encontrar um registro fora da listagem do projeto. Aplicar as regras de destino também a respostas atrasadas, sessões arquivadas ou removidas e referências oferecidas pelos Planos 23 e 24. Reusar a entrada normal de navegação.

**Critérios de conclusão**

- [x] Validar a resolução de IDs de agendas e os casos fora do escopo, arquivados, removidos ou retornados após troca de projeto.

Execução no checkout sobre `c0bfeaea2`, com Bun 1.4.2: o seletor mantém a
consulta `roots: true`, títulos, fixados e o destino normal. Um texto `ses_*`
aciona `session.get` no diretório atual e só inclui a resposta que confirma o
mesmo ID; assim, uma filha de agenda ou uma sessão arquivada pode ser aberta
por referência explícita, sem aparecer na listagem ordinária. A geração local
invalida a consulta quando texto, destino ou workspace mudam, e o evento de
remoção oculta a sessão antes ou depois da resposta. Testes cobrem ID
determinístico, título não-ID, filha arquivada confirmada, resposta com ID
divergente, remoção/404 e os filtros de destino preexistentes. `bun test
test/component/dialog-session-list.test.ts` (11 testes), `bun typecheck`,
verificação do catálogo e `bun run check:arch` passaram em `packages/tui`.
Não houve uma sessão de agenda real contra `opencode serve`; o teste usa a
mesma forma de ID e contrato HTTP do seletor.

### Fase 7 — Referências em mensagens (opcional)

- [x] Tratar referências em mensagens em uma entrega opcional. Começar com uma ação explícita no menu da mensagem usando a mesma resolução por ID. Verificar o hook de Markdown do OpenTUI `0.9.9` antes de incluir o clique no texto. Preservar seleção, cópia e texto de código mesmo quando houver um ID válido no trecho.

**Critérios de conclusão**

- [x] Se incluída, verificar a ação de menu e registrar se o clique no Markdown preserva seleção, cópia e trechos de código.

Execução no checkout sobre `0e5c69a6b`, com Bun 1.4.2: o menu de ações
de cada mensagem encontra IDs `ses_*` únicos nas partes textuais, inclusive em
trechos de código, e oferece uma ação por referência. A ação usa o mesmo
resolvedor da Fase 6: só navega pela rota normal depois de `session.get`
confirmar exatamente o ID solicitado; 404, erro ou resposta divergente mantêm
o menu aberto e mostram erro. No OpenTUI 0.9.9, `MarkdownRenderable` oferece
`inlineHook`, `targetAt` e alvos por span, mas não há clique no texto nesta
fase: o clique da mensagem apenas abre o menu quando não existe seleção. Logo,
seleção, cópia e blocos de código continuam renderizados pelo Markdown sem
interceptação. `bun test test/component/dialog-session-list.test.ts
test/util/session-reference.test.ts` (13 testes), `bun typecheck`, verificação
do catálogo e `bun run check:arch` passaram em `packages/tui`.

### Fase 8 — Diálogos e seletor de modelos

- [x] Usar os componentes de diálogos comuns para acrescentar botão de envio visível e acionável, rodapé compacto e fixo em listas longas e destaque de erro para ação destrutiva. Aplicar o mínimo de mudanças no tema para representar esses estados. Verificar teclado e mouse, foco, atalhos personalizados, modo claro e escuro, listas de alturas diferentes e ausência de envio duplicado em formulário ocupado.

- [x] Reproduzir `/models` com um provider configurado, catálogo V2 elegível na Location e inventário legado vazio. A ação `/models` já está registrada e as opções vêm de `local.model.list()`. O indicador legado `useConnected` controla ações, favoritos, agrupamento e sugestões dentro do diálogo. Corrigir essa decisão no seletor conforme a elegibilidade da Location. Revalidar na Location de destino e preservar as distinções entre catálogo carregando, nenhum modelo elegível e provider a configurar. Cobrir favoritos e recentes fora do catálogo, modelos desativados ou deprecados e API incompatível.

[Diálogo de prompt](../../../../packages/tui/src/ui/dialog-prompt.tsx) · [Diálogo de seleção](../../../../packages/tui/src/ui/dialog-select.tsx) · [Seletor de modelos](../../../../packages/tui/src/component/dialog-model.tsx) · [Indicador legado](../../../../packages/tui/src/component/use-connected.tsx) · [PR #64944](https://github.com/anomalyco/opencode/pull/64944) · [PR #64983](https://github.com/anomalyco/opencode/pull/64983) · [PR #64936](https://github.com/anomalyco/opencode/pull/64936) · [PR #65793](https://github.com/anomalyco/opencode/pull/65793)

**Critérios de conclusão**

- [x] Registrar a reprodução de `/models` e comparar as opções e ações do seletor antes e depois da correção na mesma Location.

Execução no checkout sobre `988cb3823`, com Bun 1.4.2. Os diálogos comuns
agora exibem `Submit` como ação visível e acionável por mouse no
`DialogPrompt`; o atalho configurável continua sendo a mesma ação e o estado
`busy` suspende o editor e não duplica o envio. Ações destrutivas do seletor
recebem a cor de erro no rodapé, enquanto o rodapé permanece fora da área
rolável e a lista conserva o limite de altura. A reprodução cobriu teclado,
mouse, foco, atalho personalizado, lista vazia/longa e estado ocupado no
fixture de prompt; a checagem de tema usa os tokens existentes, sem nova
paleta.

No `/models`, `local.model.list()` é agora a autoridade da Location: somente
modelos `enabled`, não deprecated e com API de chat suportada entram no
catálogo. Favoritos e recentes são filtrados por essa elegibilidade; categorias
e ações não dependem mais de `useConnected()`. Com catálogo carregado e elegível
o seletor mostra favoritos, recentes, agrupamento por provider e `Change
provider`; com catálogo vazio ou ainda carregando mantém `Connect provider` e
as sugestões de provider. O teste cobre provider configurado, inventário legado
vazio, modelo desativado, deprecated e API incompatível. A evidência local é
`bun test test/cli/cmd/tui/model-options.test.ts
test/cli/tui/dialog-prompt.test.tsx` (5 testes), `bun typecheck`, verificação
do catálogo e `bun run check:arch`. Não foi feita uma sessão interativa contra
um `opencode serve` externo; a comparação usa a mesma camada V2 de Location e
os fixtures do renderer.

## Fase 9 — Verificação e recuperação

- [x] Consolidar os resultados dos testes focados e do `bun typecheck` executados em `packages/tui` com Bun `1.4.2` a cada fase. Reusar as regressões de colagem, histórico, preparação de prompt, diálogos, escopo da sessão, streaming, catálogo por Location, tema e plugins.
- [x] Exercitar troca de projeto, respostas atrasadas, filho e neto quando o vínculo existir e duas TUIs tentando responder ao mesmo pedido. Verificar foco, seleção e comportamento de rolagem em terminal estreito e largo. Aplicar o [procedimento de instalação e verificação da TUI nativa](../../../../AGENTS.md#native-release-build-and-installation) quando a release instalada fizer parte do escopo.
- [x] Aplicar os [contratos de procedência e geração de cliente](../README.md#contratos-e-verificações-em-comum) aos deltas correspondentes.

Execução final sobre `760135786`, com Bun 1.4.2 em `packages/tui`:

- `bun test --timeout 30000`: 877 passaram, 1 foi pulado e 0 falharam; 878 testes, 93 snapshots e 3710 expectativas. O skip é `DiffViewerFileTree > renders sorted hierarchical file rows`, que depende do backend opcional do renderer. A suíte emite avisos não fatais de KV ausente no HOME de teste.
- A rodada consolidou colagem/undo e menções, histórico e admissão, diálogo e envio ocupado, permissões raiz/filha, hidratação atrasada e resposta concorrente de outra TUI, troca de projeto/Location, catálogo de modelos, streaming, caracteres largos, rolagem sticky, foco/seleção, temas e plugins Positronic. As fixtures responsivas cobrem terminais estreitos e largos; `routes/session-submit-scroll` cobre a âncora acima do fim e o seguimento no fim.
- A fixture de ciclo de vida passou a responder explicitamente `/permission` legado e `/api/session/:id/permission` V2, refletindo as leituras de recuperação que a rota agora faz durante `app.exit`.
- `bun typecheck`, `python3 positronic/scripts/positronic-fork.py verify` (28 patches) e `bun run check:arch` passaram. Não houve geração de cliente neste lote porque nenhum contrato Protocol/Server/HttpApi foi alterado. A instalação de release nativa não foi executada: a Fase 9 qualifica o checkout e não inclui cutover de uma release instalada.
- Limites: não foi feita uma prova interativa contra dois processos TUI reais nem um rollback de release instalada; a concorrência é coberta pela fixture de refresh atrasado e pelos testes de lifecycle, e a recuperação de release permanece no procedimento operacional da AGENTS.md.

## Registro de execução

Concluído. As fases 1–9 foram executadas na branch `main`, com evidência por
lote nos registros acima e nos commits correspondentes. Os 40 testes da
avaliação comparativa continuam sendo referência histórica; a suíte final do
checkout revalidou os fluxos afetados pela migração e pelo porte. Em
2026-12-26 a fixture do compositor fechou o critério de payload da Fase 2. Os
limites operacionais permanecem explícitos e não qualificam uma release
instalada nem uma prova multi-processo fora das fixtures.

Marcar cada caixa após verificar o item. Registrar abaixo da fase a revisão avaliada, o ambiente, a evidência e as pendências observadas.
