# Comparação da TUI do Positronic com o OpenCode

**13 de dezembro de 2026 · revisão estática e testes do checkout Positronic**

A divergência principal está entre o compositor e o servidor. O Positronic admite prompts no runner V2, mas o atalho de interrupção ainda chama o cancelamento legado. A timeline também combina dois históricos no cliente e substitui a página atual ao buscar a anterior. O OpenCode da amostra usa um cliente V2 com projeção de eventos, recuperação da conexão e janela de renderização próprias. Essas diferenças explicam sintomas mesmo quando os componentes visuais parecem iguais.

| Prioridade | Achado | Evidência |
|---|---|---|
| Alta | 1. Esc e undo roteiam o cancelamento para o runner legado | Caminho cliente → handler → executor rastreado |
| Alta | 2. Eventos de ferramentas V2 têm cobertura incompleta na timeline ao vivo | Produtor e consumidor confrontados |
| Alta | 3. Um SSE aberto e silencioso pode congelar a interface sem reconectar | Fluxo de transporte rastreado |
| Alta | 4. Paginar substitui o histórico visível e “Last message” permanece na página antiga | Substituição reproduzida pela suíte, comando inspecionado |
| Alta | 5. Falhas de shell e comandos slash podem limpar a entrada sem informar o erro | Fluxo de envio rastreado |
| Média | 6. Histórico do compositor e stash têm corridas nas gravações | Operações de arquivo confrontadas |
| Média | 7. Conexão e hidratação podem deixar lacunas durante reconciliação | Risco de corrida, cenário específico pendente |
| Média | 8. Expulsão da aba apaga rascunho e ausência de aba não limita o cache de sessões | Ciclos de vida inspecionados |
| Média | 9. Compositor pode exibir seleção de agente/modelo antiga em outra TUI | Há projeção de eventos local. Paridade do seletor requer teste com dois clientes |
| Média | 10. Renderer, foco e keymap divergem em versões e políticas | Diferenças de implementação, causalidade por sintoma pendente |

## Baseline e escopo

- Positronic em `bb521f82a1dda8a0ec033eb9db4ed2d78a547748`, árvore limpa antes da análise. O manifesto interno de TUI declara `1.18.31`. A base upstream histórica catalogada é `3dd1b3053979971d8eb03ef37b29de07b892d95c`. [Catálogo de procedência](../../upstream/patches.json)
- OpenCode da cópia local `~/Work/opencode-dev/`. O manifesto de TUI declara `2.5.1` e o changelog começa nessa versão, datada de 9 de dezembro. A cópia veio sem metadados Git. Os SHA-256 dos arquivos raiz `package.json`, `bun.lock` e `CHANGELOG.md`, respectivamente, são `842ee08d9ed4b7f4c275b992fabb336fe97df5e92319070861f424dc070dcbfb`, `8749ee929a8c2768a2bf5ea352d61efd9e55c97bd34e0be436ac4142b6c0051e` e `3b36730a47e7925d79fbf468a093c23904ec46d644aafc900fb2302655c91ccf`. Referências a PRs nesta análise são pistas de procedência do changelog local.
- O inventário no fim do relatório cobre todos os arquivos sob `packages/tui/src`, inclusive temas, plugins e superfícies paralelas como Mini. A revisão de comportamento segue a TUI principal através da CLI, do cliente e dos contratos HTTP/eventos relevantes. Pelas diferentes arquiteturas, a comparação por caminho é complementada por leitura semântica dos fluxos. A enumeração de arquivos exclusivos não demonstra remoção ou ausência funcional.
- A análise parte dos [Planos 20](../plans/closed/20-POSITRONIC_OPENTUI_UPGRADE_PLAN.md), [21](../plans/closed/21-POSITRONIC_TUI_IMPROVEMENTS_PLAN.md), [22](../plans/closed/22-POSITRONIC_TUI_GROUPED_HISTORY_PLAN.md), [23](../plans/closed/23-POSITRONIC_TUI_ACTIVITY_PANEL_PLAN.md) e [24](../plans/closed/24-POSITRONIC_TUI_SESSION_TABS_PLAN.md). A comparação atual reflete as mudanças posteriores à [avaliação de novembro](POSITRONIC_OPENCODE_FEATURE_EVALUATION_2026-11-25.md). A execução desta revisão é independente dos lotes de implementação desses planos.

### Fronteiras da comparação

| Área | Positronic | OpenCode da amostra |
|---|---|---|
| Inicialização | O launcher nativo inicia o binário com `attach`; a CLI do produto também tem entrada com worker próprio. O attach injeta config, cliente de placement e host de plugins | O handler padrão compõe endpoint, serviço de reconexão quando disponível e runtime de TUI |
| Cliente e projeção | `SDKProvider`, `DataProvider` e `SyncProvider`; rotas V1 e V2, shape legado para renderizar mensagens | `ClientProvider` e `createData` de `packages/client/src/solid`; projeção V2 compartilhada |
| Dependências de terminal | OpenTUI core/keymap/solid 0.9.9, Solid 1.9.16 com patch local, Bun 1.4.2 | OpenTUI 0.9.13, Solid 1.9.17, Bun 1.4.4 declarados |
| Extensões e navegação | Placement do Positronic, projetos, Journal, MCP gerenciado, agenda, goals, skills, memória, estatísticas, heartbeat e Agent Harness | Home e workspaces upstream, extensões de prompt/sidebar/sistema, painéis, terminais de sessão e mídia |

Entradas locais de comparação: [launcher nativo](../../scripts/positronic-serve-native.py#L387), [attach](../../../packages/opencode/src/cli/cmd/attach.ts#L107), [worker](../../../packages/opencode/src/cli/cmd/tui.ts#L192), [catálogo do produto](../../../package.json#L52). No upstream, `packages/cli/src/commands/handlers/default.ts`, `packages/tui/src/app.tsx` e `packages/tui/src/context/client.tsx`.

## Achados

### 1. Interromper o turno V2 usa o cancelamento legado

O prompt normal envia `POST /api/session/:id/prompt` com `resume: true`. Dois Esc no compositor disparam `sdk.client.session.abort`. Esse handler chama `SessionPrompt.cancel` e o estado do executor legado. Já `POST /api/session/:id/interrupt` chama `session.interrupt` e o coordenador de execução V2. O undo de mensagem usa o mesmo abort legado antes de chamar o revert. Um turno V2 pode seguir executando após o atalho, e o undo pode tentar alterar a sessão sem ter interrompido o turno. O comando de interrupção ainda depende do status visual e do foco do compositor.

O OpenCode chama `client.api.session.interrupt`, trata rejeição e limpa o Esc armado quando a execução termina. O fork apenas zera o contador por temporizador ou após dispatch. Se o primeiro turno terminar e outro começar dentro de cinco segundos, o segundo pode herdar o Esc armado. A correção upstream relacionada é a [#68085](https://github.com/anomalyco/opencode/pull/68085). O contrato upstream de `resume: true` e resposta `interrupted` diverge do endpoint local, que devolve 204.

**Verificação proposta.** Sustentar um turno V2 com fixture, testar dois Esc e confirmar o término no servidor. Repetir para shell legado, Esc único seguido de novo turno e undo durante execução. Preservar a fronteira de revert da sessão e exercitar entradas steer/queue, com a [#68219](https://github.com/anomalyco/opencode/pull/68219) como referência de semântica.

Fontes: [admissão e atalho](../../../packages/tui/src/component/prompt/index.tsx#L448), [undo](../../../packages/tui/src/routes/session/index.tsx#L638), [handler V1](../../../packages/opencode/src/server/routes/instance/httpapi/handlers/session.ts#L238), [handler V2](../../../packages/server/src/handlers/session.ts#L387).

### 2. Ciclo de ferramenta V2 pode aparecer apenas após hidratação

O Core emite `session.next.tool.called`, `progress`, `success` e `failed` e projeta esses eventos no histórico V2. A ponte para o SSE global preserva o nome original do evento. O adaptador da TUI consegue produzir partes `tool` ao buscar o histórico. No caminho ao vivo, o switch de `SyncProvider` adapta passo, texto e raciocínio V2 e consome `message.part.updated` legado, mas não consome os eventos V2 do ciclo de ferramenta diretamente. Uma ferramenta entregue apenas por esses eventos pode ficar invisível enquanto roda, inclusive com sessão já marcada como hidratada. Isso pode parecer um travamento durante ferramenta mesmo quando o runner está progredindo. O cliente upstream trata o ciclo de input, chamada, progresso e desfecho em `packages/client/src/solid/data.ts`.

**Verificação proposta.** Registrar as famílias de evento de uma ferramenta inofensiva no attach, em fixture com serviço V2 real. Confirmar cartão durante execução, atualização de progresso e correspondência com a reabertura da sessão. Testar se aparece uma atualização legada equivalente em algum fluxo antes de adicionar um segundo produtor visual. Reconciliar por ID da parte/chamada e preservar o tratamento das permissões V2.

Fontes: [publicação do runner](../../../packages/core/src/session/runner/publish-llm-event.ts#L417), [projeção de histórico](../../../packages/core/src/session/projector.ts#L532), [ponte V2](../../../packages/opencode/src/event-v2-bridge.ts#L35), [adaptador e eventos do cliente](../../../packages/tui/src/context/sync.tsx#L258).

### 3. Conexão de eventos pode permanecer aberta e silenciosa

O fork já tem retry com backoff entre 1 e 30 segundos quando o iterador SSE fecha ou lança erro. O contador cresce por tentativa encerrada e não volta a zero após uma conexão saudável. Se o TCP ficar aberto e o leitor continuar aguardando bytes, o ramo de retry nunca é alcançado. O servidor envia heartbeat a cada dez segundos. Na amostra upstream, `packages/client/src/solid/connection.ts` usa watchdog padrão de 45 segundos, indica reconexão e reinicia a contagem depois de uma conexão sustentada. No Positronic, respostas HTTP e SSE são caminhos distintos, portanto o envio pode ser admitido enquanto a timeline parece congelada.

**Verificação proposta.** Injetar silêncio com conexão aberta e perda por EOF separadamente. Confirmar reconexão, reidratação, preservação de permissões pendentes e ausência de novo envio pelo cliente. Exercitar também a entrada com worker, cujo transporte é injetado e segue outro caminho.

Fontes: [retry e batching](../../../packages/tui/src/context/sdk.tsx#L68), [heartbeat global](../../../packages/opencode/src/server/routes/instance/httpapi/handlers/global.ts#L132), [rebootstrap](../../../packages/tui/src/context/sync.tsx#L1535).

### 4. Histórico e janela de renderização têm a mesma fronteira

A abertura busca até 15 mensagens de cada fonte e mantém até 30 combinadas. Uma sessão com apenas registros V2 começa com até 15. `previous()` troca todo o conteúdo em memória pela página antiga e descarta as partes da página atual. “First message” dispara uma página anterior por acionamento. “Last message” simplesmente rola até o fim da janela atual. O usuário pode voltar várias páginas e então usar “Last message” para terminar no fim de uma página antiga. Eventos novos entram na mesma coleção, podendo juntar uma mensagem recente a uma página antiga sem os registros intermediários. Reabrir a rota no mesmo processo pode reutilizar a sessão que continua marcada como sincronizada.

A substituição é uma política comprovada pela fixture, adotada para limitar memória no Plano 22. O problema de navegação nasce de usar o mesmo limite como fronteira de dados e de renderização. No upstream, `routes/session/history.ts`, `mount-budget.ts`, `anchors.ts` e o store do cliente preservam a âncora no prepend e limitam as linhas montadas em função do viewport. As referências mais pertinentes são [#66014](https://github.com/anomalyco/opencode/pull/66014) e [#68416](https://github.com/anomalyco/opencode/pull/68416).

**Verificação proposta.** Navegar entre três páginas durante streaming e medir a posição por ID de mensagem, a lacuna entre páginas e o custo de resize. Cobrir históricos V2, legados e mistos. Modelar explicitamente a página atual, retorno ao fim real, invalidação de cursor e orçamento de renderização.

Fontes: [janela e cursores](../../../packages/tui/src/context/sync.tsx#L417), [paginação](../../../packages/tui/src/context/sync.tsx#L1471), [atalhos](../../../packages/tui/src/routes/session/index.tsx#L845), [fixture que comprova a troca](../../../packages/tui/test/fixture/plan22-window-baseline.test.tsx#L206).

### 5. Shell e comandos slash podem falhar depois que a entrada foi apagada

O envio normal espera a admissão HTTP e preserva uma tentativa identificada para reconciliação. Nos ramos de shell e de slash do servidor, a TUI dispara as chamadas legadas com `void`, segue para histórico, limpeza do editor e eventual navegação sem observar resposta. Uma rejeição de operação ocupada ou erro de rede pode se apresentar como prompt que sumiu. Além disso, o fingerprint que evita limpar texto digitado durante a espera é atribuído no ramo normal. As operações assíncronas de placement do prompt local também limpam o editor no sucesso após `await`.

O upstream usa handlers de falha para shell e comando e um caminho de recuperação na criação de sessão. Seu protocolo de comando inclui formatos e entrega próprios. Adotar a recuperação no contrato local requer distinguir falha explícita, resposta perdida e desfecho da operação. Reenviar automaticamente comandos de resultado incerto poderia repetir efeitos.

**Verificação proposta.** Injetar 409, 500 e resposta perdida nos ramos de shell, slash e seleção de projeto, enquanto o usuário escreve um rascunho novo. Confirmar feedback, preservação do texto e ausência de replay automático.

Fontes: [envio e limpeza](../../../packages/tui/src/component/prompt/index.tsx#L1187), [seleção local de projeto](../../../packages/tui/src/component/prompt/index.tsx#L960), [handlers legados](../../../packages/opencode/src/server/routes/instance/httpapi/handlers/session.ts#L345).

### 6. Gravações concorrentes de histórico e stash podem perder entradas

A leitura inicial de histórico agora funde o que chegou em memória durante o carregamento. A persistência ainda alterna append e sobrescrita direta, ambos assíncronos e com erros descartados. Isso ocorre ao compactar entradas, reescrever dados carregados ou remover um item do stash. Uma sobrescrita pode engolir um append concorrente ou expor um arquivo parcial a outro leitor. O helper local de JSON atômico atende outros consumidores, enquanto histórico e stash usam `writeText`. A [#63056](https://github.com/anomalyco/opencode/pull/63056) organiza as operações do upstream por caminho dentro do processo e usa arquivo temporário mais rename para sobrescritas. A fila em memória do upstream oferece ordenação intraprocesso. Coordenação entre duas TUIs que gravam no mesmo HOME exige teste próprio.

Fontes: [persistência](../../../packages/tui/src/util/persistence.ts), [histórico](../../../packages/tui/src/prompt/history.tsx#L83), [stash](../../../packages/tui/src/prompt/stash.tsx#L40). Testar append durante compactação e remoção durante append, com reabertura do arquivo.

### 7. Reconexão e hidratação têm fronteiras de consistência diferentes

O Positronic protege a hidratação inicial de sobrescrever partes tocadas por eventos. Também valida ambas as respostas antes de publicar a janela e usa revisões em inventários e permissões. Na reconexão, limpa os marcadores de sync e cursores, e lança nova hidratação das sessões previamente completas. Se já houver requisição em andamento para a mesma sessão, `sync()` pode reaproveitá-la. A paginação anterior tem lógica de substituição separada, sem o tracker de partes da hidratação inicial. Uma resposta atrasada durante troca de conexão ou durante chegada de evento novo pode publicar uma janela capturada antes do estado atual. Além disso, as releituras no reconnect ocorrem em paralelo para as sessões registradas, com falhas descartadas naquele callback.

O upstream tem invalidação e deduplicação de leituras no store e um ciclo de conexão observável. A prioridade aqui é testar a ordem das transições do fork antes de portar um store inteiro. Teste mínimo: atrasar a página anterior, interromper o SSE, entregar evento recente, reconectar e liberar a resposta antiga. Verificar ausência de sobrescrita, cursores válidos e retenção do estado de solicitações. As fixtures existentes cobrem races específicas da hidratação inicial e de permissões.

Fontes: [hidratação](../../../packages/tui/src/context/sync.tsx#L1360), [reconexão](../../../packages/tui/src/context/sync.tsx#L1535), [fixtures de hidratação ao vivo](../../../packages/tui/test/cli/cmd/tui/sync-live-hydration.test.tsx).

### 8. Limite de abas também descarta rascunhos

As abas do produto começam desativadas. Quando ativas, retêm cinco IDs por recência. Abrir a sexta limpa o rascunho do ID expulso. Desativar a barra também limpa os rascunhos das abas. O rascunho fica em memória e o cache de timeline tem ciclo de vida separado, portanto expulsar a aba não equivale a desalojar os dados de uma sessão da memória. Esse comportamento pode explicar rascunho vazio ao voltar pelo seletor e crescimento da memória conforme o usuário visita mais sessões. O upstream grava a lista de abas em storage com lock, trata escopo e guarda âncoras de posição. O benefício de separar rascunho da barra pode ser avaliado independentemente de adotar persistência de abas.

Fontes: [limite, recência e descarte](../../../packages/tui/src/context/session-tabs.tsx#L12), [store do rascunho](../../../packages/tui/src/prompt/draft.tsx), [Plano 24](../plans/closed/24-POSITRONIC_TUI_SESSION_TABS_PLAN.md).

### 9. Seleção de modelo e agente entre clientes precisa de verificação

O fork já consome eventos de troca de agente e modelo e filtra o catálogo elegível por Location. O compositor tem preferência local por agente e executa uma atualização de modelo da sessão ao enviar. São dois momentos de observação, o que permite investigar o caso em que o rodapé mostra a escolha antiga, mas o envio segue a nova. O upstream lista sincronização dos pickers em múltiplos clientes entre as mudanças da 2.5.1. A presença dos eventos no fork enfraquece a hipótese de correção integral ausente.

**Verificação proposta.** Abrir a mesma sessão em duas TUIs, alternar agente/modelo/variante numa e verificar rótulo, modelo efetivamente usado e comportamento após mudança de Location, incluindo modelo tornado inelegível. Preservar as garantias do Plano 21, em especial o catálogo V2 sobre inventário legado vazio.

Fontes: [eventos de seleção](../../../packages/tui/src/context/data.tsx#L190), [refresh de modelo](../../../packages/tui/src/context/local.tsx#L323), [#69482](https://github.com/anomalyco/opencode/pull/69482).

### 10. Foco, entrada e rendering exigem comparação controlada

A versão do renderer pode mudar parsing de entrada, layout e comportamento de componentes com JSX idêntico. O fork já adaptou o streaming Markdown e usa leitura de `plainText` antes do envio para proteger o último caractere IME. O OpenCode avaliado possui contexto de keymap próprio, atualização reativa da configuração do mouse, opções de foco e uma timeline particionada com orçamento de montagem. A diferença de OpenTUI é uma variável de experimento. Os testes desta auditoria não atribuem travamentos ou artefatos visuais à 0.9.9.

A menor matriz útil mantém Bun 1.4.2, mesma fixture, mesmo servidor, mesma gravação de entrada e muda primeiro apenas a resolução do renderer e seus peers compatíveis. Medir paste multiline, IME, caracteres largos, comportamento da roda durante texto ao vivo, seleção, atalho de diálogo e resize enquanto o terminal está longe do fim. Conferir a combinação OpenTUI/Solid/patch, módulos nativos e assets empacotados à parte. Para atalhos alterados em runtime, usar [#66127](https://github.com/anomalyco/opencode/pull/66127) como pista.

Fontes: [criação do renderer](../../../packages/tui/src/app.tsx#L209), [streaming](../../../packages/tui/src/routes/session/streaming-part.tsx), [config de atalhos](../../../packages/tui/src/config/keybind.ts), [histórico de qualificação](../plans/closed/20-POSITRONIC_OPENTUI_UPGRADE_PLAN.md).

## Revisão por superfície

| Área | Leitura comparativa e consequência |
|---|---|
| Home, busca, renomear e navegação | Home do fork usa destino e placement próprios. Seletor e navegação por ID já têm validação de ID exato. O upstream possui Home dividido, fluxos de workspace e mais estados para mudança de sessão. Priorizar consistência entre lista filtrada, sessão hidratada e destino confirmado. |
| Prompt, anexos, stash e autocomplete | Fork preserva colagem rastreada por extmarks, restauração de histórico e admissão idempotente. Upstream modulariza menções/parse/restauração e guarda no disco parte das mídias coladas em vez de manter base64 inline no histórico. Para relatos de lentidão em anexos, medir bytes retidos e reabertura do histórico antes de alterar o formato. |
| Histórico, sidebar, tools e export | Fork usa partes adaptadas V1/V2, agrupamento optante e painel do produto. Upstream separa rows, anchors, grouping, navegação e views de atividade. Exportar ou buscar deve deixar claro o alcance do conjunto disponível se a rota aponta para uma janela parcial. |
| Permissões, perguntas e diálogos | Fork já combina recuperação legado/V2 e protege contra resposta concorrente; regressões anteriores de foco/diálogos foram cobertas no Plano 21. Upstream tem diálogos adicionais e projeção V2 diferente. Priorizar testar fila, foco e identidade com duas TUIs usando o contrato local. |
| Temas, clipboard, sinais, atenção e inicialização | Assets antigos ainda podem coincidir byte a byte enquanto seleção, resolução de tokens, spinner, alertas e suporte do terminal mudam. O fork tem helper win32 próprio. A amostra upstream separa mais APIs Bun/Node, usa timers e estados de conexão próprios. Sem sintoma específico separam-se em baixa prioridade. |
| Plugins de TUI e comandos de produto | Manter registro, escopo e operações dos plugins locais. O OpenCode fornece referências para adaptação de slots, renderer, foco e lifecycle. `/mcp` e a UI de projetos/memória/Journal têm contratos próprios. Uma troca de componentes centrais deve validar entrada e saída de rotas de plugin. |
| Mini e superfícies paralelas | O inventário inclui Mini onde presente. A avaliação de comportamento concentra-se na TUI principal por attach. Fluxos de desktop, ACP, Mini e web têm bootstrap e apresentação próprios. |

## Resultado dos testes e ordem de correção

No checkout Positronic, executei `bun test --timeout 30000 --only-failures` em `packages/tui` com Bun 1.4.2. **966 passaram, 1 pulado, 0 falhas**, 134 arquivos e 93 snapshots. A suíte emitiu diagnósticos de fixture sobre KV ausente, autenticação simulada e fallback de syntax highlight. As fixtures `plan22-window-baseline` e `sync-undefined-messages` demonstram a substituição da página. As de sync V2 confirmam texto/raciocínio e falha de passo ao vivo, reidratação e permissões. Esse resultado mede a cobertura existente e os comportamentos específicos mencionados acima. O OpenCode foi examinado como snapshot de fonte. Não houve testes upstream, sessão interativa comparativa, build nativa, alteração de código ou inspeção da versão em execução.

1. Confirmar e corrigir as fronteiras de execução do fork com fixtures do servidor real. Começar por interrupção, eventos de ferramenta e rejeições de shell/slash.
2. Exercitar desconexão silenciosa e respostas atrasadas. Tratar em conjunto watchdog, indicador de conexão, ciclo de reidratação e recuperação de solicitações.
3. Corrigir navegação para a cauda real e interação de paginação com streaming. Medir retenção antes de alterar o orçamento do Plano 22. Exercitar expulsão de aba, troca de Location e rascunhos junto com o Plano 24.
4. Ensaiar persistência serializada e atômica do histórico e stash como porte independente. Medir o renderer novo em matriz isolada antes de usá-lo como solução para bugs de dados.
5. Para cada candidato upstream, identificar commit e dependências antes de portar, seguindo a [ADR 0001](../decisions/0001-fork-strategy.md). Os casos de runner e de projeção exigem adaptação aos contratos Positronic. Para confirmar os sintomas do operador, correlacionar a release instalada com o checkout e testar uma candidata em ambiente isolado com o fluxo de attach.

## Inventário integral de arquivos-fonte

O Positronic contém **321 arquivos** e o OpenCode contém **356** sob `packages/tui/src`. A classificação usa caminho relativo e igualdade byte a byte. Arquivos exclusivos aparecem na coluna do respectivo produto. Assets e arquivos de suporte no diretório entram na contagem.

| Área | Iguais | Alterados | Só Positronic | Só upstream |
|---|---:|---:|---:|---:|
| (raiz) | 0 | 11 | 3 | 5 |
| component | 0 | 25 | 20 | 47 |
| config | 0 | 2 | 0 | 4 |
| context | 4 | 14 | 6 | 13 |
| devtools | 0 | 0 | 0 | 1 |
| feature-plugins | 0 | 10 | 7 | 20 |
| feature-plugins/positronic | 0 | 0 | 118 | 0 |
| mini | 0 | 0 | 0 | 40 |
| plugin | 0 | 0 | 5 | 11 |
| prompt | 2 | 4 | 2 | 8 |
| routes | 0 | 6 | 14 | 27 |
| simulation | 0 | 0 | 0 | 1 |
| theme | 33 | 1 | 0 | 8 |
| ui | 1 | 10 | 0 | 12 |
| util | 2 | 14 | 7 | 20 |
| **Total** | 42 | 97 | 182 | 217 |

As impressões abaixo identificam as árvores comparadas. Para reproduzir, ordenar os caminhos relativos e alimentar SHA-256 com o caminho UTF-8, um byte NUL, o digest SHA-256 binário do conteúdo e outro byte NUL para cada arquivo.

- Positronic — `7b8ec1e940cb01a5b15c9987f13570367d9e8655f3f3f34c0143fe96c784c6db`
- OpenCode — `48ce922044ea90bbe86215438a376cc6ac7e608160f1c4f8c146205c9e548395`

### Pontos centrais em linhas de código

Os números usam linhas físicas e ajudam a dimensionar o delta. A similaridade compara linhas exatas e inclui imports e formatação.

| Caminho | Positronic | OpenCode | Similaridade |
|---|---:|---:|---:|
| `app.tsx` | 1220 | 1529 | 40.2% |
| `runtime.tsx` | 9 | 1 | 0.0% |
| `component/prompt/index.tsx` | 1873 | 2239 | 37.8% |
| `component/prompt/autocomplete.tsx` | 792 | 1026 | 49.2% |
| `routes/session/index.tsx` | 2856 | 4187 | 22.9% |
| `routes/home.tsx` | 94 | 179 | 37.4% |
| `context/local.tsx` | 649 | 628 | 44.8% |
| `context/data.tsx` | 720 | 69 | 3.5% |
| `context/session-tabs.tsx` | 137 | 508 | 12.1% |
| `ui/dialog-select.tsx` | 794 | 1010 | 43.7% |
| `config/keybind.ts` | 494 | 372 | 28.4% |

### Relação por arquivo

<details>
<summary>(raiz) — 19 caminhos</summary>

| Caminho relativo a `packages/tui/src` | Estado |
|---|---|
| `app.tsx` | Alterado |
| `attention-sounds.bun.ts` | Upstream |
| `attention-sounds.node.ts` | Upstream |
| `attention.ts` | Alterado |
| `audio.d.ts` | Alterado |
| `audio.ts` | Alterado |
| `clipboard.ts` | Alterado |
| `editor-zed-sqlite.bun.ts` | Upstream |
| `editor-zed-sqlite.node.ts` | Upstream |
| `editor-zed.ts` | Alterado |
| `editor.ts` | Alterado |
| `index.tsx` | Alterado |
| `keymap.tsx` | Positronic |
| `logo.ts` | Alterado |
| `model-preference.ts` | Upstream |
| `parsers-config.ts` | Alterado |
| `placement.ts` | Positronic |
| `runtime.tsx` | Alterado |
| `terminal-win32.ts` | Positronic |

</details>

<details>
<summary>component — 92 caminhos</summary>

| Caminho relativo a `packages/tui/src` | Estado |
|---|---|
| `component/bg-pulse-render.ts` | Positronic |
| `component/bg-pulse.tsx` | Positronic |
| `component/command-palette.tsx` | Alterado |
| `component/devtools-bar.tsx` | Upstream |
| `component/dialog-agent.tsx` | Alterado |
| `component/dialog-config.tsx` | Upstream |
| `component/dialog-console-org.tsx` | Positronic |
| `component/dialog-debug.tsx` | Alterado |
| `component/dialog-error-details.tsx` | Upstream |
| `component/dialog-experiments.tsx` | Upstream |
| `component/dialog-go-upsell.tsx` | Upstream |
| `component/dialog-highlights.tsx` | Upstream |
| `component/dialog-image-preview.tsx` | Upstream |
| `component/dialog-integration.tsx` | Upstream |
| `component/dialog-mcp.tsx` | Alterado |
| `component/dialog-model-free.tsx` | Upstream |
| `component/dialog-model.tsx` | Alterado |
| `component/dialog-move-session.tsx` | Positronic |
| `component/dialog-open.tsx` | Upstream |
| `component/dialog-pair.tsx` | Upstream |
| `component/dialog-provider.tsx` | Positronic |
| `component/dialog-retry-action.tsx` | Positronic |
| `component/dialog-session-delete-failed.tsx` | Positronic |
| `component/dialog-session-list.tsx` | Alterado |
| `component/dialog-session-rename.tsx` | Alterado |
| `component/dialog-shell-output.tsx` | Upstream |
| `component/dialog-skill.tsx` | Alterado |
| `component/dialog-stash.tsx` | Alterado |
| `component/dialog-status.tsx` | Alterado |
| `component/dialog-tag.tsx` | Positronic |
| `component/dialog-theme-list.tsx` | Alterado |
| `component/dialog-update.tsx` | Upstream |
| `component/dialog-variant.tsx` | Alterado |
| `component/dialog-workspace-create.tsx` | Positronic |
| `component/dialog-workspace-file-changes.tsx` | Alterado |
| `component/dialog-workspace-list.tsx` | Positronic |
| `component/dialog-workspace-unavailable.tsx` | Positronic |
| `component/dialog-workspaces.tsx` | Upstream |
| `component/dialog-worktree-name.tsx` | Upstream |
| `component/error-component.tsx` | Alterado |
| `component/fade-in-text.tsx` | Upstream |
| `component/go-upsell-art.ts` | Upstream |
| `component/logo.tsx` | Alterado |
| `component/masked-text.ts` | Upstream |
| `component/media-source.ts` | Upstream |
| `component/media/file.ts` | Upstream |
| `component/media/model.ts` | Upstream |
| `component/media/pip.tsx` | Upstream |
| `component/media/seek-bar.tsx` | Upstream |
| `component/media/source.ts` | Upstream |
| `component/media/strip.tsx` | Upstream |
| `component/media/tile.tsx` | Upstream |
| `component/media/viewer.tsx` | Upstream |
| `component/media/zoom.ts` | Upstream |
| `component/migration-overlay.tsx` | Upstream |
| `component/model-options.tsx` | Upstream |
| `component/one-cell-spinner.tsx` | Upstream |
| `component/panel-host.tsx` | Upstream |
| `component/patch-diff.tsx` | Upstream |
| `component/plugin-route-missing.tsx` | Alterado |
| `component/prompt/autocomplete.tsx` | Alterado |
| `component/prompt/commands.ts` | Positronic |
| `component/prompt/cwd.ts` | Positronic |
| `component/prompt/draft-stash.ts` | Upstream |
| `component/prompt/frecency.tsx` | Positronic |
| `component/prompt/history.tsx` | Positronic |
| `component/prompt/index.tsx` | Alterado |
| `component/prompt/local-attachment.ts` | Alterado |
| `component/prompt/metadata.tsx` | Upstream |
| `component/prompt/move.tsx` | Alterado |
| `component/prompt/stash.tsx` | Positronic |
| `component/prompt/workspace.tsx` | Positronic |
| `component/reconnecting.tsx` | Upstream |
| `component/register-spinner.ts` | Positronic |
| `component/retry-provider.tsx` | Upstream |
| `component/session-frame.tsx` | Upstream |
| `component/session-list-target.ts` | Positronic |
| `component/session-tabs-rail.tsx` | Upstream |
| `component/session-tabs.tsx` | Alterado |
| `component/shimmer-text.tsx` | Upstream |
| `component/spinner-frames.ts` | Upstream |
| `component/spinner-renderable.ts` | Upstream |
| `component/spinner.tsx` | Alterado |
| `component/startup-loading.tsx` | Alterado |
| `component/tab-pulse.tsx` | Upstream |
| `component/terminal-pane.tsx` | Upstream |
| `component/theme-error-toast.tsx` | Upstream |
| `component/title-shimmer.tsx` | Upstream |
| `component/todo-item.tsx` | Alterado |
| `component/usage.tsx` | Upstream |
| `component/use-connected.tsx` | Alterado |
| `component/workspace-label.tsx` | Positronic |

</details>

<details>
<summary>config — 6 caminhos</summary>

| Caminho relativo a `packages/tui/src` | Estado |
|---|---|
| `config/flag.ts` | Upstream |
| `config/index.tsx` | Alterado |
| `config/keybind.ts` | Alterado |
| `config/new-session-location.ts` | Upstream |
| `config/v1/index.tsx` | Upstream |
| `config/v1/keybind.ts` | Upstream |

</details>

<details>
<summary>context — 37 caminhos</summary>

| Caminho relativo a `packages/tui/src` | Estado |
|---|---|
| `context/args.tsx` | Alterado |
| `context/attention.tsx` | Upstream |
| `context/client-mcp.tsx` | Upstream |
| `context/client.tsx` | Upstream |
| `context/clipboard.tsx` | Alterado |
| `context/data.tsx` | Alterado |
| `context/directory.ts` | Positronic |
| `context/editor.ts` | Igual |
| `context/epilogue.tsx` | Alterado |
| `context/event.ts` | Alterado |
| `context/exit.tsx` | Igual |
| `context/helper.tsx` | Igual |
| `context/interactivity.tsx` | Upstream |
| `context/keymap.tsx` | Upstream |
| `context/kv.tsx` | Positronic |
| `context/local.tsx` | Alterado |
| `context/location.tsx` | Alterado |
| `context/log.tsx` | Upstream |
| `context/media.tsx` | Upstream |
| `context/panel.tsx` | Upstream |
| `context/path-format.tsx` | Alterado |
| `context/permission.tsx` | Alterado |
| `context/placement.tsx` | Positronic |
| `context/program-status.ts` | Upstream |
| `context/project.tsx` | Positronic |
| `context/prompt.tsx` | Igual |
| `context/route.tsx` | Alterado |
| `context/runtime.tsx` | Alterado |
| `context/sdk.tsx` | Positronic |
| `context/session-tabs-model.ts` | Upstream |
| `context/session-tabs.tsx` | Alterado |
| `context/session-terminals.tsx` | Upstream |
| `context/storage.tsx` | Upstream |
| `context/sync.tsx` | Positronic |
| `context/theme.tsx` | Alterado |
| `context/thinking.ts` | Alterado |
| `context/update-notification.tsx` | Upstream |

</details>

<details>
<summary>devtools — 1 caminhos</summary>

| Caminho relativo a `packages/tui/src` | Estado |
|---|---|
| `devtools/index.ts` | Upstream |

</details>

<details>
<summary>feature-plugins — 37 caminhos</summary>

| Caminho relativo a `packages/tui/src` | Estado |
|---|---|
| `feature-plugins/builtins.ts` | Positronic |
| `feature-plugins/home/footer.tsx` | Alterado |
| `feature-plugins/home/tips-view.tsx` | Positronic |
| `feature-plugins/home/tips.tsx` | Positronic |
| `feature-plugins/prompt/btw.tsx` | Upstream |
| `feature-plugins/prompt/footer.tsx` | Upstream |
| `feature-plugins/prompt/goal.tsx` | Upstream |
| `feature-plugins/sidebar/context.tsx` | Alterado |
| `feature-plugins/sidebar/files.tsx` | Positronic |
| `feature-plugins/sidebar/footer.tsx` | Alterado |
| `feature-plugins/sidebar/limit.tsx` | Upstream |
| `feature-plugins/sidebar/lsp.tsx` | Positronic |
| `feature-plugins/sidebar/mcp.tsx` | Alterado |
| `feature-plugins/sidebar/todo.tsx` | Alterado |
| `feature-plugins/system/diff-viewer-file-menu.tsx` | Upstream |
| `feature-plugins/system/diff-viewer-file-tree-utils.ts` | Alterado |
| `feature-plugins/system/diff-viewer-file-tree.tsx` | Alterado |
| `feature-plugins/system/diff-viewer-image.tsx` | Upstream |
| `feature-plugins/system/diff-viewer-ui.tsx` | Positronic |
| `feature-plugins/system/diff-viewer.tsx` | Alterado |
| `feature-plugins/system/notifications.ts` | Alterado |
| `feature-plugins/system/plugins.tsx` | Alterado |
| `feature-plugins/system/stats-data.ts` | Upstream |
| `feature-plugins/system/stats.tsx` | Upstream |
| `feature-plugins/system/storybook/footer.tsx` | Upstream |
| `feature-plugins/system/storybook/highlights.tsx` | Upstream |
| `feature-plugins/system/storybook/index.tsx` | Upstream |
| `feature-plugins/system/storybook/link-clicks.tsx` | Upstream |
| `feature-plugins/system/storybook/media.tsx` | Upstream |
| `feature-plugins/system/storybook/merman-layouts.tsx` | Upstream |
| `feature-plugins/system/storybook/one-cell-spinner.fixtures.ts` | Upstream |
| `feature-plugins/system/storybook/one-cell-spinner.tsx` | Upstream |
| `feature-plugins/system/storybook/session-location-missing.tsx` | Upstream |
| `feature-plugins/system/storybook/session-tabs.tsx` | Upstream |
| `feature-plugins/system/storybook/subcell-spinner.fixtures.ts` | Upstream |
| `feature-plugins/system/storybook/todo.tsx` | Upstream |
| `feature-plugins/system/which-key.tsx` | Positronic |

</details>

<details>
<summary>feature-plugins/positronic — 118 caminhos</summary>

| Caminho relativo a `packages/tui/src` | Estado |
|---|---|
| `feature-plugins/positronic/activity/README.md` | Positronic |
| `feature-plugins/positronic/activity/api.ts` | Positronic |
| `feature-plugins/positronic/activity/bindings.ts` | Positronic |
| `feature-plugins/positronic/activity/browse.tsx` | Positronic |
| `feature-plugins/positronic/activity/detail.tsx` | Positronic |
| `feature-plugins/positronic/activity/footer.tsx` | Positronic |
| `feature-plugins/positronic/activity/layout.tsx` | Positronic |
| `feature-plugins/positronic/activity/presentation.ts` | Positronic |
| `feature-plugins/positronic/activity/types.ts` | Positronic |
| `feature-plugins/positronic/activity/work.ts` | Positronic |
| `feature-plugins/positronic/agent-harness/README.md` | Positronic |
| `feature-plugins/positronic/agent-harness/api.ts` | Positronic |
| `feature-plugins/positronic/agent-harness/bindings.ts` | Positronic |
| `feature-plugins/positronic/agent-harness/layout.tsx` | Positronic |
| `feature-plugins/positronic/agent-harness/presentation.ts` | Positronic |
| `feature-plugins/positronic/agent-harness/reader.ts` | Positronic |
| `feature-plugins/positronic/agent-harness/screen.tsx` | Positronic |
| `feature-plugins/positronic/agent-harness/tabs.tsx` | Positronic |
| `feature-plugins/positronic/agent-stats/README.md` | Positronic |
| `feature-plugins/positronic/agent-stats/api.ts` | Positronic |
| `feature-plugins/positronic/agent-stats/bindings.ts` | Positronic |
| `feature-plugins/positronic/agent-stats/controller.ts` | Positronic |
| `feature-plugins/positronic/agent-stats/layout.tsx` | Positronic |
| `feature-plugins/positronic/agent-stats/mcp-api.ts` | Positronic |
| `feature-plugins/positronic/agent-stats/mcp-controller.ts` | Positronic |
| `feature-plugins/positronic/agent-stats/presentation.ts` | Positronic |
| `feature-plugins/positronic/agent-stats/projects-api.ts` | Positronic |
| `feature-plugins/positronic/agent-stats/projects-controller.ts` | Positronic |
| `feature-plugins/positronic/agent-stats/screen.tsx` | Positronic |
| `feature-plugins/positronic/goals/README.md` | Positronic |
| `feature-plugins/positronic/goals/actions.ts` | Positronic |
| `feature-plugins/positronic/goals/bindings.ts` | Positronic |
| `feature-plugins/positronic/goals/browse.tsx` | Positronic |
| `feature-plugins/positronic/goals/confirm.tsx` | Positronic |
| `feature-plugins/positronic/goals/detail.tsx` | Positronic |
| `feature-plugins/positronic/goals/layout.tsx` | Positronic |
| `feature-plugins/positronic/goals/limits.tsx` | Positronic |
| `feature-plugins/positronic/goals/loading.tsx` | Positronic |
| `feature-plugins/positronic/goals/presentation.ts` | Positronic |
| `feature-plugins/positronic/goals/tabs.tsx` | Positronic |
| `feature-plugins/positronic/goals/types.ts` | Positronic |
| `feature-plugins/positronic/heartbeat/layout.tsx` | Positronic |
| `feature-plugins/positronic/heartbeat/presets.ts` | Positronic |
| `feature-plugins/positronic/journal/actions.ts` | Positronic |
| `feature-plugins/positronic/journal/api.ts` | Positronic |
| `feature-plugins/positronic/journal/form.tsx` | Positronic |
| `feature-plugins/positronic/journal/inspection.ts` | Positronic |
| `feature-plugins/positronic/journal/move-panel.tsx` | Positronic |
| `feature-plugins/positronic/journal/navigation.ts` | Positronic |
| `feature-plugins/positronic/journal/panels.tsx` | Positronic |
| `feature-plugins/positronic/journal/presentation.ts` | Positronic |
| `feature-plugins/positronic/journal/reading.tsx` | Positronic |
| `feature-plugins/positronic/journal/workspace.tsx` | Positronic |
| `feature-plugins/positronic/mcp/layout.tsx` | Positronic |
| `feature-plugins/positronic/mcp/manage.tsx` | Positronic |
| `feature-plugins/positronic/mcp/managed-api.ts` | Positronic |
| `feature-plugins/positronic/memory-navigator.tsx` | Positronic |
| `feature-plugins/positronic/memory/api.ts` | Positronic |
| `feature-plugins/positronic/memory/detail.tsx` | Positronic |
| `feature-plugins/positronic/memory/diagram.tsx` | Positronic |
| `feature-plugins/positronic/memory/dialogs.tsx` | Positronic |
| `feature-plugins/positronic/memory/layout.ts` | Positronic |
| `feature-plugins/positronic/memory/presentation.ts` | Positronic |
| `feature-plugins/positronic/memory/projects.tsx` | Positronic |
| `feature-plugins/positronic/memory/requests.ts` | Positronic |
| `feature-plugins/positronic/memory/types.ts` | Positronic |
| `feature-plugins/positronic/memory/workspace.tsx` | Positronic |
| `feature-plugins/positronic/project-indicator/chat-footer.tsx` | Positronic |
| `feature-plugins/positronic/project-indicator/format.ts` | Positronic |
| `feature-plugins/positronic/project-indicator/home.tsx` | Positronic |
| `feature-plugins/positronic/project-indicator/index.ts` | Positronic |
| `feature-plugins/positronic/project-indicator/sidebar.tsx` | Positronic |
| `feature-plugins/positronic/project-indicator/store.ts` | Positronic |
| `feature-plugins/positronic/project-indicator/wordmark.tsx` | Positronic |
| `feature-plugins/positronic/projects/README.md` | Positronic |
| `feature-plugins/positronic/projects/bindings.ts` | Positronic |
| `feature-plugins/positronic/projects/browse.tsx` | Positronic |
| `feature-plugins/positronic/projects/chrome.tsx` | Positronic |
| `feature-plugins/positronic/projects/confirm.tsx` | Positronic |
| `feature-plugins/positronic/projects/detail.tsx` | Positronic |
| `feature-plugins/positronic/projects/edit.tsx` | Positronic |
| `feature-plugins/positronic/projects/filter.tsx` | Positronic |
| `feature-plugins/positronic/projects/frame.tsx` | Positronic |
| `feature-plugins/positronic/projects/layout.tsx` | Positronic |
| `feature-plugins/positronic/projects/loading.tsx` | Positronic |
| `feature-plugins/positronic/projects/tabs.tsx` | Positronic |
| `feature-plugins/positronic/projects/tree.tsx` | Positronic |
| `feature-plugins/positronic/projects/trust.ts` | Positronic |
| `feature-plugins/positronic/projects/types.ts` | Positronic |
| `feature-plugins/positronic/routes.tsx` | Positronic |
| `feature-plugins/positronic/schedules/api.ts` | Positronic |
| `feature-plugins/positronic/schedules/bindings.ts` | Positronic |
| `feature-plugins/positronic/schedules/browse.tsx` | Positronic |
| `feature-plugins/positronic/schedules/confirm-delete.tsx` | Positronic |
| `feature-plugins/positronic/schedules/confirm.tsx` | Positronic |
| `feature-plugins/positronic/schedules/detail.tsx` | Positronic |
| `feature-plugins/positronic/schedules/edit.ts` | Positronic |
| `feature-plugins/positronic/schedules/grants-view.tsx` | Positronic |
| `feature-plugins/positronic/schedules/layout.tsx` | Positronic |
| `feature-plugins/positronic/schedules/presentation.ts` | Positronic |
| `feature-plugins/positronic/schedules/reconcile.ts` | Positronic |
| `feature-plugins/positronic/schedules/tabs.tsx` | Positronic |
| `feature-plugins/positronic/schedules/types.ts` | Positronic |
| `feature-plugins/positronic/session-project.ts` | Positronic |
| `feature-plugins/positronic/skills/README.md` | Positronic |
| `feature-plugins/positronic/skills/actions.ts` | Positronic |
| `feature-plugins/positronic/skills/bindings.ts` | Positronic |
| `feature-plugins/positronic/skills/browse.tsx` | Positronic |
| `feature-plugins/positronic/skills/chrome.tsx` | Positronic |
| `feature-plugins/positronic/skills/confirm.tsx` | Positronic |
| `feature-plugins/positronic/skills/detail.tsx` | Positronic |
| `feature-plugins/positronic/skills/edit.tsx` | Positronic |
| `feature-plugins/positronic/skills/filter.tsx` | Positronic |
| `feature-plugins/positronic/skills/layout.tsx` | Positronic |
| `feature-plugins/positronic/skills/loading.tsx` | Positronic |
| `feature-plugins/positronic/skills/reconcile.ts` | Positronic |
| `feature-plugins/positronic/skills/tabs.tsx` | Positronic |
| `feature-plugins/positronic/skills/types.ts` | Positronic |

</details>

<details>
<summary>mini — 40 caminhos</summary>

| Caminho relativo a `packages/tui/src` | Estado |
|---|---|
| `mini/catalog.shared.ts` | Upstream |
| `mini/demo.ts` | Upstream |
| `mini/entry.body.ts` | Upstream |
| `mini/footer.command.tsx` | Upstream |
| `mini/footer.form.tsx` | Upstream |
| `mini/footer.menu.tsx` | Upstream |
| `mini/footer.permission.tsx` | Upstream |
| `mini/footer.prompt.tsx` | Upstream |
| `mini/footer.subagent.tsx` | Upstream |
| `mini/footer.ts` | Upstream |
| `mini/footer.view.tsx` | Upstream |
| `mini/footer.width.ts` | Upstream |
| `mini/form.shared.ts` | Upstream |
| `mini/index.ts` | Upstream |
| `mini/mono.ts` | Upstream |
| `mini/permission.shared.ts` | Upstream |
| `mini/prompt.editor.ts` | Upstream |
| `mini/prompt.shared.ts` | Upstream |
| `mini/runtime.boot.ts` | Upstream |
| `mini/runtime.lifecycle.ts` | Upstream |
| `mini/runtime.queue.ts` | Upstream |
| `mini/runtime.ts` | Upstream |
| `mini/scrollback.shared.ts` | Upstream |
| `mini/scrollback.surface.ts` | Upstream |
| `mini/scrollback.writer.tsx` | Upstream |
| `mini/session-data.ts` | Upstream |
| `mini/session.shared.ts` | Upstream |
| `mini/splash.ts` | Upstream |
| `mini/stream-v2.fragment.ts` | Upstream |
| `mini/stream-v2.image.ts` | Upstream |
| `mini/stream-v2.subagent.ts` | Upstream |
| `mini/stream-v2.transport.ts` | Upstream |
| `mini/stream.ts` | Upstream |
| `mini/theme.ts` | Upstream |
| `mini/tool.public.ts` | Upstream |
| `mini/tool.ts` | Upstream |
| `mini/turn-summary.ts` | Upstream |
| `mini/types.ts` | Upstream |
| `mini/variant.shared.ts` | Upstream |
| `mini/verbosity.ts` | Upstream |

</details>

<details>
<summary>plugin — 16 caminhos</summary>

| Caminho relativo a `packages/tui/src` | Estado |
|---|---|
| `plugin/adapters.tsx` | Positronic |
| `plugin/api.ts` | Positronic |
| `plugin/api.tsx` | Upstream |
| `plugin/builtins.ts` | Upstream |
| `plugin/command-shim.ts` | Positronic |
| `plugin/context.tsx` | Upstream |
| `plugin/discovery.ts` | Upstream |
| `plugin/markdown.ts` | Upstream |
| `plugin/render.tsx` | Upstream |
| `plugin/runtime-plugin-support.bun.ts` | Upstream |
| `plugin/runtime-plugin-support.node.ts` | Upstream |
| `plugin/runtime.tsx` | Positronic |
| `plugin/slots.tsx` | Positronic |
| `plugin/source.ts` | Upstream |
| `plugin/structure.ts` | Upstream |
| `plugin/watch.ts` | Upstream |

</details>

<details>
<summary>prompt — 16 caminhos</summary>

| Caminho relativo a `packages/tui/src` | Estado |
|---|---|
| `prompt/admission.ts` | Positronic |
| `prompt/attachment.ts` | Upstream |
| `prompt/codec.ts` | Upstream |
| `prompt/content.ts` | Upstream |
| `prompt/directory-completion.ts` | Upstream |
| `prompt/directory-recents.ts` | Upstream |
| `prompt/display.ts` | Alterado |
| `prompt/draft.tsx` | Positronic |
| `prompt/frecency.tsx` | Igual |
| `prompt/history.tsx` | Alterado |
| `prompt/mention.ts` | Upstream |
| `prompt/parse.ts` | Upstream |
| `prompt/part.ts` | Alterado |
| `prompt/restore.ts` | Upstream |
| `prompt/stash.tsx` | Alterado |
| `prompt/traits.ts` | Igual |

</details>

<details>
<summary>routes — 47 caminhos</summary>

| Caminho relativo a `packages/tui/src` | Estado |
|---|---|
| `routes/home.tsx` | Alterado |
| `routes/home/session-destination.tsx` | Positronic |
| `routes/projects-navigator.tsx` | Positronic |
| `routes/session/activity-summary.ts` | Upstream |
| `routes/session/anchor-view.tsx` | Upstream |
| `routes/session/anchors.ts` | Upstream |
| `routes/session/composer/context.ts` | Upstream |
| `routes/session/composer/index.tsx` | Upstream |
| `routes/session/composer/scripts-tab.tsx` | Upstream |
| `routes/session/composer/shell-tab.tsx` | Upstream |
| `routes/session/composer/subagents-tab.tsx` | Upstream |
| `routes/session/composer/tabs.ts` | Upstream |
| `routes/session/composer/terminals-tab.tsx` | Upstream |
| `routes/session/dialog-execute.tsx` | Upstream |
| `routes/session/dialog-fork-from-timeline.tsx` | Positronic |
| `routes/session/dialog-fork.tsx` | Upstream |
| `routes/session/dialog-message.tsx` | Alterado |
| `routes/session/dialog-subagent.tsx` | Positronic |
| `routes/session/dialog-timeline.tsx` | Alterado |
| `routes/session/find-view.tsx` | Upstream |
| `routes/session/find.ts` | Upstream |
| `routes/session/footer.tsx` | Positronic |
| `routes/session/form.tsx` | Upstream |
| `routes/session/gallery.ts` | Upstream |
| `routes/session/group-state.ts` | Positronic |
| `routes/session/group-view.tsx` | Upstream |
| `routes/session/group.tsx` | Positronic |
| `routes/session/grouping.ts` | Positronic |
| `routes/session/grouping/session.ts` | Upstream |
| `routes/session/grouping/tree.ts` | Upstream |
| `routes/session/history.ts` | Upstream |
| `routes/session/index.tsx` | Alterado |
| `routes/session/location-missing.tsx` | Upstream |
| `routes/session/message-navigation.ts` | Upstream |
| `routes/session/message-parts.tsx` | Upstream |
| `routes/session/mount-budget.ts` | Upstream |
| `routes/session/operation-note.tsx` | Positronic |
| `routes/session/permission.tsx` | Alterado |
| `routes/session/permissions.ts` | Positronic |
| `routes/session/question.tsx` | Positronic |
| `routes/session/render-context.tsx` | Upstream |
| `routes/session/rows.ts` | Upstream |
| `routes/session/sidebar.tsx` | Alterado |
| `routes/session/streaming-part.tsx` | Positronic |
| `routes/session/subagent-footer.tsx` | Positronic |
| `routes/session/submit-scroll.ts` | Positronic |
| `routes/session/thinking-syntax.ts` | Upstream |

</details>

<details>
<summary>simulation — 1 caminhos</summary>

| Caminho relativo a `packages/tui/src` | Estado |
|---|---|
| `simulation/semantics.ts` | Upstream |

</details>

<details>
<summary>theme — 42 caminhos</summary>

| Caminho relativo a `packages/tui/src` | Estado |
|---|---|
| `theme/assets/aura.json` | Igual |
| `theme/assets/ayu.json` | Igual |
| `theme/assets/carbonfox.json` | Igual |
| `theme/assets/catppuccin-frappe.json` | Igual |
| `theme/assets/catppuccin-macchiato.json` | Igual |
| `theme/assets/catppuccin.json` | Igual |
| `theme/assets/cobalt2.json` | Igual |
| `theme/assets/cursor.json` | Igual |
| `theme/assets/dracula.json` | Igual |
| `theme/assets/everforest.json` | Igual |
| `theme/assets/flexoki.json` | Igual |
| `theme/assets/github.json` | Igual |
| `theme/assets/gruvbox.json` | Igual |
| `theme/assets/kanagawa.json` | Igual |
| `theme/assets/lucent-orng.json` | Igual |
| `theme/assets/material.json` | Igual |
| `theme/assets/matrix.json` | Igual |
| `theme/assets/mercury.json` | Igual |
| `theme/assets/monokai.json` | Igual |
| `theme/assets/nightowl.json` | Igual |
| `theme/assets/nord.json` | Igual |
| `theme/assets/one-dark.json` | Igual |
| `theme/assets/opencode.json` | Igual |
| `theme/assets/orng.json` | Igual |
| `theme/assets/osaka-jade.json` | Igual |
| `theme/assets/palenight.json` | Igual |
| `theme/assets/rosepine.json` | Igual |
| `theme/assets/solarized.json` | Igual |
| `theme/assets/synthwave84.json` | Igual |
| `theme/assets/tokyonight.json` | Igual |
| `theme/assets/v2/opencode-classic.json` | Upstream |
| `theme/assets/v2/opencode.json` | Upstream |
| `theme/assets/vercel.json` | Igual |
| `theme/assets/vesper.json` | Igual |
| `theme/assets/zenburn.json` | Igual |
| `theme/color.ts` | Upstream |
| `theme/component.ts` | Upstream |
| `theme/discovery.ts` | Upstream |
| `theme/index.ts` | Alterado |
| `theme/resolve.ts` | Upstream |
| `theme/system.ts` | Upstream |
| `theme/v1.ts` | Upstream |

</details>

<details>
<summary>ui — 23 caminhos</summary>

| Caminho relativo a `packages/tui/src` | Estado |
|---|---|
| `ui/animation.ts` | Upstream |
| `ui/border.ts` | Igual |
| `ui/dialog-alert.tsx` | Alterado |
| `ui/dialog-confirm.tsx` | Alterado |
| `ui/dialog-export-options.tsx` | Alterado |
| `ui/dialog-export-result.tsx` | Upstream |
| `ui/dialog-help.tsx` | Alterado |
| `ui/dialog-prompt.tsx` | Alterado |
| `ui/dialog-select.tsx` | Alterado |
| `ui/dialog.tsx` | Alterado |
| `ui/file-path.tsx` | Upstream |
| `ui/inline-math.ts` | Upstream |
| `ui/layout.ts` | Upstream |
| `ui/link.tsx` | Alterado |
| `ui/one-cell-motion.ts` | Upstream |
| `ui/pane-resize-handle.tsx` | Upstream |
| `ui/pane-resize.ts` | Upstream |
| `ui/select-controller.ts` | Upstream |
| `ui/session-link.ts` | Upstream |
| `ui/spinner.ts` | Alterado |
| `ui/subcell.ts` | Upstream |
| `ui/toast.tsx` | Alterado |
| `ui/working-directory-actions.tsx` | Upstream |

</details>

<details>
<summary>util — 43 caminhos</summary>

| Caminho relativo a `packages/tui/src` | Estado |
|---|---|
| `util/collapse-tool-output.ts` | Alterado |
| `util/config-directories.ts` | Upstream |
| `util/connected-provider.ts` | Upstream |
| `util/delayed-presence.ts` | Upstream |
| `util/diff.ts` | Upstream |
| `util/error-details.ts` | Upstream |
| `util/error.ts` | Alterado |
| `util/filetype.ts` | Alterado |
| `util/form.ts` | Upstream |
| `util/format.ts` | Positronic |
| `util/highlights.ts` | Upstream |
| `util/layout.ts` | Positronic |
| `util/locale.ts` | Alterado |
| `util/marquee.ts` | Upstream |
| `util/media.ts` | Upstream |
| `util/model.ts` | Alterado |
| `util/operation.ts` | Positronic |
| `util/path-format.ts` | Upstream |
| `util/path.ts` | Igual |
| `util/permission.ts` | Upstream |
| `util/persistence.ts` | Alterado |
| `util/presentation.ts` | Alterado |
| `util/project.ts` | Upstream |
| `util/provider-origin.ts` | Positronic |
| `util/record.ts` | Igual |
| `util/renderer.ts` | Alterado |
| `util/revert-diff.ts` | Positronic |
| `util/scroll.ts` | Alterado |
| `util/selection.ts` | Alterado |
| `util/session-reference.ts` | Positronic |
| `util/session.ts` | Alterado |
| `util/signal.ts` | Alterado |
| `util/single-flight.ts` | Upstream |
| `util/string-width.bun.ts` | Upstream |
| `util/string-width.node.ts` | Upstream |
| `util/string-width.ts` | Upstream |
| `util/system.ts` | Alterado |
| `util/terminal-dimensions.ts` | Upstream |
| `util/todo.ts` | Upstream |
| `util/tool-display.ts` | Alterado |
| `util/transcript.ts` | Positronic |
| `util/usage-limits.ts` | Upstream |
| `util/watch.ts` | Upstream |

</details>
