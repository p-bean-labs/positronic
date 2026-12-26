# Plano 20 — Migração para OpenTUI 0.9.9

**Planejado.** Atualizar o renderer do Positronic de OpenTUI `0.4.5` para `0.9.9` e verificar a TUI existente com Bun `1.4.2`. A série `0.9` muda o parser de entrada e o renderer Markdown. A `0.9.9` corrige uma falha em listas Markdown durante o streaming presente na `0.9.4` usada pelo OpenCode avaliado. [OpenTUI 0.9.0](https://opentui.com/docs/releases/0.9.0/) · [OpenTUI 0.9.9](https://opentui.com/docs/releases/0.9.9/) · [Avaliação comparativa](../../reports/POSITRONIC_OPENCODE_FEATURE_EVALUATION_2026-11-25.md#avaliação-comparativa-da-tui)

## Dependências e escopo

A migração pode começar independentemente da qualificação pendente dos Planos 15–19. Este é o primeiro plano na [ordem de execução da TUI](../README.md#ordem-de-execução-e-integração). A base qualificada sustenta todas as fases do Plano 21 e a integração visual dos pilotos 22–24. Fixar a comparação entre `0.4.5` e `0.9.9` no mesmo checkout e no mesmo servidor de fixture. Os resultados de agenda, goal, delegação e shell nos planos produtores continuam sendo a referência para as operações do servidor. Preservar a base OpenCode, a identidade Effect, Bun 1.4.2 e os contratos de sessão e dados do operador. [Ordem e dependências](../README.md#ordem-de-execução-e-integração)

## Implementação por fases

Executar as fases 1 a 5 em ordem. Registrar a baseline antes de alterar as dependências, verificar a resolução antes de adaptar a TUI e confirmar a paridade no checkout antes de compilar a candidata. Usar a mesma fixture na comparação. Iniciar o [Plano 20, Fase 1](../21-POSITRONIC_TUI_IMPROVEMENTS_PLAN.md#fase-1--rascunho-e-histórico) após concluir a Fase 5.

### Fase 1 — Baseline e compatibilidade do Solid

- [x] Em checkout isolado, confirmar Bun `1.4.2` e conferir os peers publicados para `0.9.9`. O catálogo fixa Solid em `1.9.10` com patch local. Se o peer da versão exigir `^1.9.12`, preparar o alinhamento do pin para a Fase 2. Exercitar na baseline os dois comportamentos do patch separadamente, a primeira computação durante transição e o descarte reentrante de owners e cleanups. Verificar os consumidores do Solid no catálogo compartilhado. [Catálogo](../../../../package.json) · [Patch local do Solid](../../../../patches/solid-js@1.9.10.patch) · [Requisitos documentados](https://opentui.com/docs/getting-started/runtime-support/#package-requirements)

**Critérios de conclusão**

- [x] Registrar a revisão, o cenário de fixture e os resultados na base 0.4.5 antes de comparar com a candidata.
- [x] Registrar os resultados dos dois cenários do patch e os consumidores que precisam ser verificados na candidata.

**Registro — 2026-11-26.** Baseline executada no worktree descartável
`/tmp/positronic-opentui-baseline-20693cb`, na revisão
`20693cb868ca16b6d0064dc1c02901e8b07dd479`, com Bun `1.4.2`. O catálogo
resolve `@opentui/core`, `@opentui/keymap` e `@opentui/solid` em `0.4.5`, e
`solid-js` em `1.9.10` pelo patch local. A metadata publicada de
`@opentui/solid@0.9.9` declara o peer `solid-js ^1.9.12`; portanto a Fase 2
deve elevar o pin de catálogo para uma versão que satisfaça esse intervalo e
reavaliar a necessidade do patch `1.9.10`, antes de atualizar o lockfile.

A fixture `packages/app/test-browser/solid-runtime.test.ts` executou separadamente a
primeira computação de um memo dentro de `startTransition` e o descarte
reentrante de owner e cleanup; ambas passaram na baseline. A fixture de TUI
`test/fixture/plan12-qualification.test.tsx` também passou (abertura/limpeza
de projeto e streaming Markdown simulado). Na candidata, repetir essas duas
fixtures com a mesma árvore e verificar os consumidores do catálogo:
`packages/app`, `cli`, `console/app`, `console/mail`, `console/support`,
`desktop`, `enterprise`, `opencode`, `session-ui`, `stats/app`, `storybook`,
`tui`, `ui` e `web`; `packages/ui` também declara `solid-js ^1.9.0` em
devDependencies. O manifest de fornecedor permanece apenas como referência
de procedência, não como consumidor de runtime do produto.

### Fase 2 — Dependências e lockfile

- [x] Rodar `bun run upgrade-opentui 0.9.9` para alinhar `@opentui/core`, `@opentui/keymap` e `@opentui/solid`. O script chama `bun install` e ajusta referências antigas do spinner no lockfile. Comparar os cenários do patch na versão candidata de Solid antes de fechar o lockfile e registrar a decisão sobre o patch e o efeito sobre os consumidores. Conferir a resolução única, compatibilidade real de `opentui-spinner`, os peers de `@opencode-ai/plugin` e a instalação congelada numa árvore limpa. [Script de atualização](../../../../script/upgrade-opentui.ts) · [Manifest do plugin](../../../../packages/plugin/package.json)

**Critérios de conclusão**

- [x] Conferir o diff de manifesto e lockfile e registrar os resultados da instalação congelada, da resolução dos peers e do teste do spinner.

**Registro — 2026-11-26.** `bun run upgrade-opentui 0.9.9` atualizou o
catálogo e os peers opcionais de `@opencode-ai/plugin` para `0.9.9`, e gerou
um lockfile sem referências a OpenTUI `0.4.5`. A resolução é única para
`@opentui/core`, `keymap` e `solid` em `0.9.9`; Solid foi elevado para
`1.9.16`, que satisfaz `^1.9.12`. A primeira computação durante uma transição
passa sem patch, mas os seis bundles ainda falham no descarte reentrante sem
ele. O patch local foi, portanto, rebaseado como
`patches/solid-js@1.9.16.patch` e cobre apenas a limpeza de owners e
cleanups; a suíte `solid-runtime.test.ts` passou com os sete cenários.

`bun install --frozen-lockfile` não alterou a árvore. `opentui-spinner@0.0.7`
continua com peers declarados para OpenTUI `^0.3.4`, mas é o release publicado
mais recente e seu carregamento efetivo com `@opentui/solid@0.9.9` confirmou
`extend`, `getComponentCatalogue` e `opentui-spinner/solid`. O peer permanece
uma incompatibilidade declarada a reavaliar na Fase 3, junto da adaptação do
registro do spinner; não houve duplicação de OpenTUI nem de Solid.

### Fase 3 — Adaptação da TUI e dos plugins

- [x] Adaptar as chamadas afetadas do renderer, editor, keymap, ScrollBox e plugins. Remover `internalBlockMode` do streaming e do Agent Harness. Portar `renderNode` para `renderBlock` no Journal e no Agent Harness, verificando blocos nativos, seleção e estilo de links. Conferir `RenderContext`, slots e carregamento de plugins do Positronic. [Mudanças no Markdown](https://opentui.com/docs/releases/0.9.0/#breaking-changes) · [Streaming](../../../../packages/tui/src/routes/session/streaming-part.tsx) · [Journal](../../../../packages/tui/src/feature-plugins/positronic/journal/reading.tsx) · [Agent Harness](../../../../packages/tui/src/feature-plugins/positronic/agent-harness/tabs.tsx) · [ADR 0040](../../decisions/0040-tui-capabilities.md)

**Critérios de conclusão**

- [x] Verificar listas Markdown durante streaming, seleção e links também no Journal e Agent Harness, com os slots e plugins ativos.

**Registro — 2026-11-26.** A adaptação removeu `internalBlockMode`, trocou
`renderNode` por `renderBlock` e adicionou `inlineHook` ao Journal para manter
links inertes também nas células de tabelas nativas. O streaming mostra texto
simples enquanto cresce e Markdown final após o encerramento; a expectativa
não depende mais do `CodeRenderable` intermediário removido pelo renderer
novo. Agent Harness preserva blocos, seleção e estilo de links, e Journal
preserva seleção com links inertes. Os estilos de sintaxe agora pertencem ao
`nativeScene`; as prévias dos plugins criam e descartam estilos nesse owner.
O editor passou a pedir renderização diretamente, pois a API de layout não
expõe mais `markDirty`.

`bun typecheck` passou em `packages/tui` e `packages/plugin`. Passaram as
fixtures de streaming, wireframes do Agent Harness, UX e rota do Journal, e
slots/runtime de plugins; os snapshots foram atualizados para a largura e a
rolagem do OpenTUI `0.9.9`. A fixture `app-lifecycle.test.tsx` ainda expõe um
timeout no despacho de `app.exit` com o renderer de teste `0.9.9`; os cenários
de SIGHUP e falha de bootstrap passam. Reavaliar esse limite na Fase 4 junto
da paridade geral da TUI.

## Fase 4 — Paridade no checkout

- [x] Rodar testes e `bun typecheck` nos packages afetados a partir de seus diretórios. Reusar fixtures de colagem, histórico, carregamento e streaming V2, permissões, tema e plugins. Conferir as leituras do Schedule Workshop e do Goal Workshop com os contratos já entregues e exercitar teclado, mouse, seleção, caracteres largos, rolagem, listas em streaming, Journal e Agent Harness. Comparar falhas de servidor com a mesma fixture na base anterior para atribuir regressões ao delta correto. [Workshop de agenda](../../../../packages/tui/test/feature-plugins/positronic/schedule-workshop.test.tsx) · [Workshop de goal](../../../../packages/tui/test/feature-plugins/positronic/goals-render.test.tsx)

**Execução parcial — 2026-11-27.** No checkout `fcb3646558` com as correções
locais, Bun `1.4.2`, a suíte TUI passou com 854 testes, um ignorado e 93
snapshots. Inclui colagem, histórico, sincronização V2, permissões, tema,
plugins, agenda, goal, Journal, Agent Harness, teclado, mouse, seleção,
rolagem, caracteres largos e listas em streaming. `app.exit` passou. A mesma
fixture `plan12-qualification` passou na baseline `20693cb868` e na candidata;
as 23 verificações de agenda e goal também passaram na baseline. São fixtures
de renderer e transporte simulado, não uma qualificação de terminal real ou
servidor instalado. Avisos de inicialização de syntax highlighting ocorreram
nos testes, com fallback para texto; assets compilados são objeto da Fase 5.

As duas falhas anteriores de `plugin-api-fixtures` reproduziram na baseline:
o teste atribuía ao plugin de rotas o indicador que pertence à aplicação.
A fixture foi corrigida; o teste existente do store cobre abort e descarte.
O typecheck de opencode passou após corrigir uma asserção no fixture de tema;
24 testes de tema e scrollback passaram. Typechecks passaram em TUI, plugin,
app, cli, desktop, enterprise, session-ui, ui e stats/app. Console/app e
console/support falharam ambos em `resource.node.ts:38` por resposta nullable
do Cloudflare; o mesmo erro ocorre nos dois na baseline. Storybook, web e
console/mail não têm script de typecheck. A fixture Solid passou nos sete
cenários, inclusive os seis bundles de descarte reentrante.

O smoke do checkout da candidata abriu a TUI sob `--pure`, com HOME e projetos
isolados em `/tmp`, inicializou o servidor local na porta explícita e encerrou
limpamente por `ctrl+c`; a tela Home e o prompt foram renderizados. A tentativa
equivalente na baseline não chegou a desenhar antes de `ctrl+c`, mesmo depois de
preparar `node-pty`, e não produziu um diagnóstico de servidor. A comparação
de servidor permaneceu, portanto, nas fixtures de SDK/renderer: `plan12`,
agenda e goal passaram nas duas revisões e não houve falha de servidor a
atribuir ao delta. A abertura de binário empacotado, seus assets e uma sessão
contra servidor instalado ficam deliberadamente para a Fase 5.

## Fase 5 — Qualificação da candidata e recuperação

- [x] Compilar uma candidata nativa de fontes limpas com o script do produto em diretório novo e abrir o executável gerado com HOME e servidor isolados, fora da árvore de dependências. Confirmar resolução de `libopentui.so`, worker e assets de Tree-sitter no executável, inclusive com o diretório temporário do launcher.
- [x] Executar a [reconciliação do catálogo e qualificação OCI](#reconciliação-do-catálogo-e-qualificação-oci) abaixo.
- [x] Verificar o caminho de empacotamento OCI para o executável e assets compartilhados com a imagem.
- [x] Registrar revisão, lockfile, artefato, ambiente e resultados. Tratar incompatibilidades de contrato nas ADRs aplicáveis. [Build do executável](../../../../packages/opencode/script/build.ts) · [Build nativa](../../../scripts/positronic-native-build.py) · [Dockerfile](../../../Dockerfile)
- [x] Aplicar com sucesso as verificações de [procedência e arquitetura](../README.md#contratos-e-verificações-em-comum) ao delta. Quando uma instalação estiver no escopo, verificar a TUI reaberta e a recuperação pela release anterior segundo o [procedimento nativo](../../../../AGENTS.md#native-release-build-and-installation).

### Reconciliação do catálogo e qualificação OCI

Objetivo: alinhar o registro auditado às fontes efetivas e produzir uma candidata
OCI identificável a partir de uma revisão limpa. O ensaio em `fcb3646558`
encontrou diferenças em 17 arquivos gerados; esse número é diagnóstico inicial,
pois a revisão e os arquivos locais podem mudar antes da execução.

1. [x] Fixar a revisão e inventariar o estado do checkout, inclusive alterações
   locais já existentes. Em cópia isolada, executar `python3
   positronic/scripts/positronic-fork.py catalog` sobre a árvore que se pretende
   incorporar e comparar o resultado com o catálogo versionado. Relacionar
   arquivos adicionados, alterados e removidos aos commits, planos e famílias
   aplicáveis; investigar divergências sem origem ou cobertura identificada.
2. [x] Revisar o delta por família, incluindo os patches de contexto, sessão,
   despacho, CLI, HTTP/SDK, TUI, MCP/skills, build e documentação identificados
   no ensaio. Conferir a base upstream fixada, modos e hashes, classificação
   owned/upstream, ADR e testes de regressão correspondentes. Atualizar as ADRs
   das famílias quando necessário e corrigir inconsistências identificadas;
   regenerar o catálogo a partir das fontes finais e incorporar o resultado
   revisado. Registrar decisões e evidências neste plano, com referências aos
   planos produtores, sem tratar a geração automática como revisão.
3. [x] Executar `python3 positronic/scripts/positronic-fork.py verify` e
   `bun run check:arch` com Bun `1.4.2`; executar testes ou typechecks focados
   quando correções ou evidência ausente os exigirem, a partir dos packages.
   Reusar resultados válidos para fontes e ambientes equivalentes. Resolver
   falhas pertinentes e registrar falhas preexistentes e seus limites.
4. [x] Preparar uma revisão comprometida e limpa contendo os resultados
   revisados; registrar o SHA e confirmar a identidade do Engine e builder
   pretendidos. Usar `python3 positronic/scripts/positronic-docker-build.py
   --output <diretório-novo>` sem `--allow-dirty`, em diretório vazio fora do
   checkout. Conferir `release.json`, `build-record.json`, commit, árvore,
   lockfile, versão e image ID; verificar o executável e os assets da TUI na
   imagem com HOME, servidor e recursos isolados. Registrar comandos, resultados
   e limites. Nenhuma publicação, instalação ou alteração da implantação decorre
   deste build; operação de release segue autorização e procedimento próprios.

Concluir este item apenas quando o catálogo revisado estiver incorporado, as
verificações passarem e o build OCI limpo e sua verificação forem registrados.
O pedido de execução integral da tarefa autoriza a revisão limpa necessária ao
build; publicação e instalação continuam fora deste escopo.

**Reconciliação parcial — 2026-11-27.** Sobre `fcb3646558` e os dois ajustes
locais de testes da Fase 4, o catálogo foi regenerado no checkout: 136 entradas
alteradas em nove famílias, sem remoções nem mudança de família/kind nas
entradas anteriores. A base `3dd1b3053979971d8eb03ef37b29de07b892d95c` e o
fork arquivado `7e18126ee8e6410dd79b7e32f459fd49b9c55e28` permanecem iguais.
O inventário de histórico relaciona o delta aos trabalhos de agenda, goal,
shell e delegação dos Planos 15–19 e ao OpenTUI do Plano 20. A geração inclui
os dois ajustes locais de testes. A revisão por família associou contexto e
sessão aos Planos 16, 17 e 19; despacho, CLI e HTTP aos Planos 15, 16 e 18;
TUI e build ao Plano 20; MCP/skills aos ajustes de teste e peer; documentação
ao README de agenda. Os planos produtores registram contratos e testes, e as
ADRs de família continuam a apontar para o catálogo e os contratos específicos.
Os dois arquivos de teste locais são as correções de fixture da Fase 4. Não
houve alteração de contrato por esta regeneração.

`positronic-fork.py verify` e `bun run check:arch` passaram com Bun 1.4.2.
O `replay` em `/tmp/positronic-f5-catalog-replay-20261127` reaplicou os 28
patches e verificou as fontes, sem conflitos ou ajustes manuais. Isso comprova
reprodução e consistência dos hashes.

**Qualificação OCI — 2026-11-27.** O script de produto construiu a partir da
revisão limpa `fde039de7d23302e106ee07b4f7e39530e3147ec`, Bun 1.4.2,
Engine `3ff6ad9a-7b61-4001-847a-8bffd1742cc7`, builder `default`, plataforma
linux/amd64. `release.json` e `build-record.json` em
`/tmp/positronic-opentui-f5-oci-fde039de7` vinculam a árvore
`0dd20b8d01d7b70acd45f048195ec708f38a11707c3975c05263c90cdf2c8823`, versão
`0.1.0-dev.fde039de7d23` e imagem
`sha256:fc33cadcf49a504d8e659d3f7d7f5673d0f02d1c2d20342be6cd485baf944625`.
O lockfile na imagem tem SHA-256
`f19218e641776d1ba8b78d19626c4955a25a89493a73e643ee7d47b830da443a`;
o executável, `654e0a4b9604e489fce3a81d13e4e8165a21f6ae4a00e27a9246cb5d97f32b3a`.
O metafile incluído na imagem relaciona biblioteca Linux OpenTUI, worker,
runtime WASM e gramáticas Markdown. Em container efêmero, usuário 10001, rede
desativada, root somente leitura e HOME/TMP em tmpfs, o executável iniciou
servidor local e desenhou Home e prompt em PTY 80×24; `Ctrl-C` saiu com zero.
Esse smoke comprova a carga do renderer e abertura; o metafile comprova a
inclusão dos assets, sem exercício funcional de syntax highlighting na imagem.
A imagem não foi instalada nem publicada.

**Execução — 2026-11-27.** Build nativo em fonte limpa, revisão
`fcb3646558ee266b2baff5a194be77359514abbf`, Bun `1.4.2`, Linux x86_64,
glibc `2.44`, CPU AVX2. Artefato em
`/tmp/positronic-opentui-f5-build-20261127T000200Z/release`; versão
`0.1.0-native.fcb3646558ee.1ffdb070a6ab`, `dirty: false`, lockfile SHA-256
`f19218e641776d1ba8b78d19626c4955a25a89493a73e643ee7d47b830da443a`, binário
SHA-256 `d954eeec1f9b25c612ca8c997db8555ae44ca2c1c75e99233a536ab84a8580c9`.
O build passou pelo script de release e pelo `--version`. A instalação
congelada inicial não expôs `node-gyp` no PATH e extraiu
`web-tree-sitter@0.25.10` sem `tree-sitter.wasm`; o build foi concluído após
fornecer o executável `node-gyp` do cache local e repor esse WASM do mesmo
pacote/versão já instalado. Fontes, lockfile e catálogo do artefato não foram
alterados; essa intervenção de instalação de dependências fica registrada
como limite de reprodutibilidade do ensaio.

O binário foi executado do diretório de release, com HOME, projetos, XDG e
`TMPDIR` privados em `/tmp`, sem depender da árvore `node_modules`. Ele iniciou
um servidor isolado na porta `41973`; `/global/health` respondeu saudável com
a versão candidata. `opencode --pure attach http://127.0.0.1:41973` abriu em
PTY 80×24 e desenhou Home e prompt; `Ctrl-C` encerrou TUI e servidor com
código zero. O diretório temporário recebeu o objeto extraído
`.bun-1000-c37e6ad65dd70039.so` (8.914.264 bytes), confirmando a resolução de
`libopentui.so` com `TMPDIR` personalizado. O metafile do build lista o worker
da TUI, `opentui-tree-sitter-worker.js`, `parser.worker.js`, `web-tree-sitter`
WASM, gramáticas WASM e o módulo Linux `@opentui/core-linux-x64`; esses itens
foram incorporados ao executável. O link dinâmico do ELF não declara
`libopentui.so`, pois o Bun o extrai no runtime para `TMPDIR`.

O Dockerfile chama o mesmo `script/build.ts --single --skip-install
--skip-embed-web-ui` e copia o binário e assets para a imagem. A execução de
`positronic-docker-build.py` parou antes do Docker em
`positronic-fork.py verify`: `packages/opencode/src/system-context/positronic.ts`
diverge do catálogo auditado. Regenerar o catálogo numa cópia descartável
validou a fonte, mas revelou drift amplo e preexistente: 17 arquivos de
catálogo/patches mudariam (incluindo famílias de contexto, sessão, TUI e build).
Esse delta não pertence à migração OpenTUI e não foi incorporado nem usado para
contornar o gate. Assim, não há imagem OCI candidata qualificada nesta revisão.

Não houve instalação no serviço nativo nem substituição de release; portanto
reabertura pós-instalação e rollback pela release anterior não se aplicaram.
Não há incompatibilidade contratual OpenTUI identificada nem mudança que
exija ADR nesta fase. A recuperação instalada será verificada quando uma
instalação estiver explicitamente no escopo.

## Registro de execução

Decisão de planejamento: OpenTUI `0.9.9` é o alvo. Fases 1–4 concluídas; a
candidata nativa e a imagem OCI da Fase 5 passaram nos smokes isolados; se
houver instalação autorizada, verificar a reabertura e a recuperação.

Marcar cada caixa após verificar o item. Registrar abaixo da fase a revisão avaliada, o ambiente, a evidência e as pendências observadas.
