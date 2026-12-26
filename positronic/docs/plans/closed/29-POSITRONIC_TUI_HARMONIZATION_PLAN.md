# Plano 29 — Harmonização da TUI do Positronic com o OpenCode

**Fases 0 a 6 concluídas em 2026-12-13.** Corrigir divergências da TUI principal que afetam a execução de sessões, a atualidade da interface e a preservação do trabalho digitado. Usar o comportamento do OpenCode como referência para cada correção que se aplique aos contratos do Positronic. O diagnóstico de origem é a [comparação de 13 de dezembro](../../reports/POSITRONIC_OPENCODE_TUI_COMPARISON_2026-12-13.md#achados).

## Escopo e dependências

- Qualificar o caminho principal de `positronic` → `opencode attach` → `opencode serve`. Quando a mudança afetar código compartilhado, cobrir também o modo com worker, o attach remoto e os plugins que consomem essa superfície. A direção de runtime e o procedimento de release vêm da [ADR 0057](../../decisions/0057-native-agent-runtime.md) e da [AGENTS.md](../../../../AGENTS.md).
- O ponto de partida do relatório é o Positronic `bb521f82a1dda8a0ec033eb9db4ed2d78a547748`, com Bun `1.4.2`, OpenTUI `0.9.9` e Solid `1.9.16` com patch local. A referência é a cópia `~/Work/opencode-dev/`, identificada no relatório pelos manifests e hashes, que declara OpenCode `2.5.1`, OpenTUI `0.9.13` e Solid `1.9.17`. Usar os SHAs dos commits upstream para qualquer incorporação. [Baseline e hashes do relatório](../../reports/POSITRONIC_OPENCODE_TUI_COMPARISON_2026-12-13.md#baseline-e-escopo)
- Retomar as garantias já exercitadas de renderer e input, admissão e permissões, agrupamento e abas. A remoção de rascunho na expulsão da aba foi comportamento registrado no Plano 24. A mudança proposta abaixo separa deliberadamente essas duas vidas úteis. O painel de atividades segue os contratos de origem de agenda, goal, shell, inbox e delegação. [Plano 20](20-POSITRONIC_OPENTUI_UPGRADE_PLAN.md) · [Plano 21](../21-POSITRONIC_TUI_IMPROVEMENTS_PLAN.md) · [Plano 22](../22-POSITRONIC_TUI_GROUPED_HISTORY_PLAN.md) · [Plano 23](../23-POSITRONIC_TUI_ACTIVITY_PANEL_PLAN.md) · [Plano 24](../24-POSITRONIC_TUI_SESSION_TABS_PLAN.md)
- Reusar a arquitetura do fork e a integração de projetos, Journal, MCP gerenciado, memória, skills, agenda, goals, estatísticas e Agent Harness. O trabalho é de estabilização da TUI principal. Adoção integral da base OpenCode, migração de HOME e alterações de Desktop, Mini, ACP ou web seguem seus próprios escopos. [ADR 0001](../../decisions/0001-fork-strategy.md) · [ADR 0040](../../decisions/0040-tui-capabilities.md)

| Fase | Achados do relatório | Entrega |
| --- | --- | --- |
| 0 — Baseline e reprodução | 1–10 | Fixtures representativas, identificação do runner por operação e prioridades fundamentadas pela baseline |
| 1 — Controle de execução e projeção | 1, 2, 5 | Interrupção correta, ferramentas visíveis durante o turno e envio legado com recuperação |
| 2 — Transporte e reconciliação | 3, 7 | Reconexão de stream silencioso e proteção contra respostas obsoletas |
| 3 — Histórico, navegação e retenção | 4, 8 | Retorno ao fim real, âncora estável e rascunho separado das abas e do cache |
| 4 — Persistência e seleção entre clientes | 6, 9 | Histórico e stash consistentes, seletor alinhado à sessão e à Location |
| 5 — Renderer, foco e input | 10 | Experimento isolado de versão e correções visuais ou de interação justificadas pelas medições |
| 6 — Qualificação integrada e recuperação | 1–10 | Evidência dos fluxos corrigidos no checkout e em candidata nativa isolada |

Executar as fases em ordem. Na Fase 0, registrar cada sintoma como observado, reproduzido em fixture ou hipótese estática. A investigação de cada hipótese termina com uma correção demonstrada ou com o resultado da reprodução e seus limites. Um bloqueio de composição do servidor afeta as provas que dependem dele. As fixtures de transporte, UI e persistência continuam disponíveis para os demais cenários.

## Fase 0 — Baseline e reprodução

- [x] Fixar o commit do checkout de execução, a resolução efetiva de Bun/OpenTUI/Solid e a identidade das fixtures. Reusar os **966 testes aprovados, 1 pulado e 0 falhas** do relatório para a revisão equivalente. Em outra árvore, repetir os checks impactados pelos deltas que afetem a comparação.
- [x] Usar HOME, XDG, projetos e portas descartáveis. Reusar a fixture de servidor com provider controlado e a harness de PTY nativa para evitar depender de serviços pagos ou do HOME do operador. Criar sessões legada, V2 e mista com páginas suficientes para três passos de navegação. Preparar duas TUIs independentes que observem a mesma sessão e um stream controlado que possa ficar aberto sem bytes. Para persistência, usar também duas TUIs com o mesmo diretório de estado descartável. [Fixture de chat nativo](../../../tests/native-tui-chat-fixture.py) · [Fixture de janela](../../../../packages/tui/test/fixture/plan22-window-baseline.test.tsx)
- [x] Confirmar no servidor isolado admissão de prompt, interrupção, leitura de mensagens V1/V2 e escopo de Location. Reavaliar o 500 de `GET /api/session/:id/message` registrado no Plano 22, pois a árvore atual já contém ligação de `SessionExecutionLocal`. Se ainda ocorrer, capturar a rota efetiva e a falha da composição, e corrigir no pacote que possui o contrato antes de atribuir o sintoma à TUI. [Registro do Plano 22](../22-POSITRONIC_TUI_GROUPED_HISTORY_PLAN.md#registro-de-execução) · [Composição do servidor](../../../../packages/opencode/src/server/routes/instance/httpapi/server.ts)
- [x] Registrar, conforme o cenário, ID de sessão e mensagem, Location, proprietário ativo da execução, resposta HTTP, tipo e ordem de eventos e posição do viewport. Para ferramentas, incluir ID da chamada, janela entre início e término e mensagens vistas no attach e na reabertura. Para desempenho, registrar linhas montadas, objetos retidos, bytes, requisições e latência. Separar memória da TUI da memória do servidor. Usar dados sintéticos e registrar apenas os campos necessários.
- [x] Para sintomas associados à instalação do operador, identificar versão servida e executável antes de correlacionar com a análise. Registrar separadamente evidência em checkout, fixture, artefato nativo e implantação. A referência local do OpenCode serve para leitura e comparação semântica. A origem de cada porte será confirmada pelo commit upstream no lote correspondente.

**Conclusão da fase.** Os cenários prioritários têm um roteiro e um resultado de baseline, inclusive os que dependem de falha controlada. A substituição da janela na paginação já foi demonstrada pela fixture do Plano 22. Riscos ainda sem fixture conclusiva entram na fase correspondente com a condição necessária para reproduzi-los.

## Fase 1 — Controle de execução e projeção

### 1.1 Interrupção e undo — achado 1

- [x] Traçar Esc, ação de cancelamento e undo até o executor que possui a operação ativa. Exercitar a mesma sessão com prompt V2 e com shell legado em momentos distintos. A escolha da rota deve vir de informação autoritativa sobre a operação, pois o mesmo ID de sessão pode aparecer nos dois caminhos. Reutilizar `/api/session/:sessionID/interrupt` para o V2 e a rota de abort legado para a execução legada. Se a interface atual não expuser a informação necessária, tratar a escolha no ponto que conhece a execução, preservando os handlers existentes quando a adaptação couber.
- [x] Amarrar o Esc armado à execução e à sessão atuais. Limpar a armação ao terminar o turno ou sair de sua rota e evitar que um timer de um turno anterior desarme o turno seguinte. Mostrar falha de interrupção. Tratar o 204 do V2 como resposta ao pedido e verificar o encerramento pela autoridade antes de apresentar o desfecho.
- [x] Fazer undo em execução aguardar a fronteira de interrupção observável. Se o encerramento ficar incerto, preservar a sessão e explicar o estado ao usuário. Exercitar undo e redo com mensagens visíveis, entrada `steer` e fila `queue`. Preservar a ordem e as fronteiras de admissão e promoção. [Atalho atual](../../../../packages/tui/src/component/prompt/index.tsx#L448) · [Handler V2](../../../../packages/server/src/handlers/session.ts#L387) · [OpenCode #68085](https://github.com/anomalyco/opencode/pull/68085) · [OpenCode #68219](https://github.com/anomalyco/opencode/pull/68219)

**Verificação.** Dois Esc interrompem apenas a operação alvo. Esc único seguido do início de outro turno deixa o novo turno desarmado. Duas sessões ativas, erro e repetição do pedido, mudança de aba, compositor sem foco e undo com turno ativo têm desfecho verificável pela fixture. Reusar os testes de coordenação e ações de sessão. [Coordenação da execução](../../../../packages/core/test/session-run-coordinator.test.ts) · [Ações HTTP](../../../../packages/opencode/test/server/session-actions.test.ts)

### 1.2 Ferramentas V2 na timeline — achado 2

- [x] Capturar, na conexão real da fixture, `session.next.tool.*` e eventual atualização legada equivalente. Comparar o snapshot HTTP com o que a TUI já exibiu usando ID de mensagem, parte e chamada. Reusar o adaptador existente para representar o ciclo V2 no renderer atual ou estendê-lo no ponto comum em que a forma precisar mudar.
- [x] Cobrir entrada da ferramenta quando disponível, chamada, progresso, sucesso, falha e interrupção conforme a sinalização que o servidor realmente entrega. Aceitar eventos duplicados sem cartões duplicados e evitar regressão de um estado final para um estado anterior. Manter as permissões ligadas à sessão e à Location do pedido. Tratar conclusão da chamada e andamento de trabalho em segundo plano segundo o Plano 23.
- [x] Testar uma ferramenta inofensiva com conclusão controlada e duas chamadas na mesma mensagem. Verificar cartão antes de completar, atualização de progresso, permissão quando aplicável, resultado depois de reabrir e consistência com histórico agrupado e detalhado. [Eventos do runner](../../../../packages/core/test/session-runner-tool-events.test.ts) · [Progresso](../../../../packages/core/test/session-tool-progress.test.ts) · [Sync V2 ao vivo](../../../../packages/tui/test/cli/cmd/tui/sync-v2-live.test.tsx) · [Fixture PTY de ferramenta](../../../tests/native-tui-tool-stall-fixture.py)

### 1.3 Shell, comandos slash e placement — achado 5

- [x] Tratar a resposta HTTP e a falha de transporte em shell e comandos slash do servidor. Distinguir rejeição conhecida, operação confirmada e resultado incerto. Na ausência de recibo confiável, informar incerteza e impedir replay automático. Preservar a reconciliação por IDs do envio V2 existente.
- [x] Vincular limpeza do editor, histórico e navegação à operação capturada. Manter texto, partes, cursor e modo que o usuário alterou durante a espera, inclusive com seleção de projeto ou navegação concorrente. Confirmar a sessão criada ou adotada antes de navegar e recuperar o estado de submissão quando houver falha. Manter a distinção entre slash local, slash do servidor e shell.
- [x] Injetar 409, 500, resposta bem-sucedida, queda antes da resposta e mudança de destino durante o envio. Conferir quantidade de operações, rascunho remanescente, feedback e estado da sessão original e da nova. [Admissão de prompt](../../../../packages/tui/test/prompt/admission.test.ts) · [Corrida de envio](../../../../packages/tui/test/cli/tui/prompt-submit-race.test.ts)

**Conclusão da fase.** As três correções passam na menor regressão apropriada. A evidência segue até o servidor isolado para as alegações sobre o executor, a entrega de eventos e os efeitos de chamadas com resultado incerto.

## Fase 2 — Transporte de eventos e reconciliação

### 2.1 Stream aberto, mas silencioso — achado 3

- [x] Instrumentar a vida útil da conexão, incluindo abertura, última atividade, desconexão, novo handshake e sync. Cobrir silêncio antes do primeiro evento e depois de conexão saudável. Adaptar um watchdog ao transporte usado no attach. O heartbeat atual de 10 segundos e a janela de 45 segundos da referência upstream dão pontos iniciais para calibrar a detecção em fixture.
- [x] Fazer o watchdog abortar somente a conexão que está monitorando. Reusar o loop de retry, reiniciar seu backoff após atividade sustentada e cancelar timers e inscrições ao sair. Confirmar se o worker já fornece controle equivalente e aplicar a correção no transporte que possui os bytes ou eventos. Expor conexão e reconciliação no status da TUI sem notificação a cada retry.
- [x] Exercitar silêncio com socket vivo, EOF, erro HTTP, volta da conexão, falhas intermitentes e encerramento da TUI durante o backoff. Medir tempo de detecção e recuperação, conferir que há apenas um leitor ativo por origem e que retomar a leitura não reenvia prompts ou mutações. [SSE da TUI](../../../../packages/tui/src/context/sdk.tsx) · [Heartbeat do servidor](../../../../packages/opencode/src/server/routes/instance/httpapi/handlers/global.ts#L132)

### 2.2 Reidratação e respostas atrasadas — achado 7

- [x] Reproduzir página ou hidratação antiga em voo quando a sessão recebe eventos ou muda de conexão, aba ou Location. Estender os mecanismos locais de revisão e deduplicação, para que uma leitura anterior à invalidação não publique dados nem cursores obsoletos. Reconciliar eventos recebidos durante a leitura e descartar o resultado se a sessão foi removida. O evento identificado como duplicado deve produzir o mesmo estado.
- [x] Dar precedência à sessão visível e às solicitações pendentes do escopo ativo ao reconectar. Revalidar outras sessões quando necessário e limitar releituras concorrentes. Uma falha de atualização preserva a última visualização conhecida com sinal de desatualização até a recuperação. A origem de sessão, permissão ou pergunta continua sendo a autoridade de seu estado.
- [x] Atrasar a página anterior, cortar SSE, avançar mensagem e ferramenta no servidor, reconectar e liberar a resposta antiga. Testar também resposta pendente resolvida pela segunda TUI, sessão removida nesse intervalo e falha temporária de uma das fontes do histórico. Confirmar identidade, cursores, ausência de duplicação e a continuidade do histórico recente. [Hidratação ao vivo](../../../../packages/tui/test/cli/cmd/tui/sync-live-hydration.test.tsx) · [Permissões](../../../../packages/tui/test/routes/session-permissions.test.ts) · [Lifecycle](../../../../packages/tui/test/app-lifecycle.test.tsx)

**Conclusão da fase.** A TUI recupera a conexão silenciosa em tempo previsível no cenário da fixture e chega ao estado confirmado da sessão. Respostas antigas não desfazem mensagens, ferramentas ou solicitações mais recentes. Cada cenário informa se foi exercitado por attach, worker ou ambos.

## Fase 3 — Histórico, navegação e retenção

### 3.1 Página antiga, posição de leitura e fim real — achado 4

- [x] Usar uma fixture com três ou mais páginas de cada tipo V1, V2 e misto. Medir duplicatas, lacunas, ordem, cursores, âncora por ID e posição da tela antes e depois de paginação, streaming e resize. Repetir com agrupamento ligado e desligado. Registrar o custo de mensagens e partes, linhas montadas, latência de resize e pedidos.
- [x] Separar a página de leitura da fronteira mais recente e do orçamento do renderer. O primeiro lote pode manter a janela de dados limitada do Plano 22, com retorno explícito confirmado ao fim e âncora estável em movimentos de página. Se a fixture comprovar que é necessário acumular páginas para preservar a navegação, definir a política de retenção e medir o limite antes de aumentar o número de mensagens montadas.
- [x] Fazer “Last message” obter a cauda real quando o cache atual só tiver página antiga. Preservar a ordem dos cursores legado e V2 e manter o histórico confirmado quando uma leitura falhar. A chegada de eventos recentes durante a leitura de páginas antigas deve oferecer retorno ao fim sem colar mensagens distantes como se fossem contíguas. Manter alcance de busca e exportação coerente com o que cada comando oferece e com as fontes de dados efetivamente lidas.
- [x] Testar ida e volta entre páginas, reabertura da rota, scroll enquanto chegam partes novas, carregamento repetido, resize longe do fim, seleção, cópia e exportação. Registrar o custo da solução na mesma carga do Plano 22. [Fixture de paginação](../../../../packages/tui/test/cli/cmd/tui/sync-undefined-messages.test.tsx) · [Âncora no envio](../../../../packages/tui/test/routes/session-submit-scroll.test.tsx) · [OpenCode #66014](https://github.com/anomalyco/opencode/pull/66014) · [OpenCode #68416](https://github.com/anomalyco/opencode/pull/68416)

### 3.2 Rascunho, abas e cache de sessões — achado 8

- [x] Separar referências da barra, rascunho não enviado e cache de transcrição. Voltar pelo seletor ou pela barra depois de expulsão por recência ou de desligar a preferência deve restaurar o rascunho, com modo, cursor e partes, enquanto a sessão continuar acessível. Definir a vida útil de cada estado. Usar o descarte explícito do rascunho e as mudanças autoritativas de sessão para controlar a remoção e o acesso. A persistência de rascunhos entre processos ou reinícios tem escopo próprio.
- [x] Medir o cache com mais sessões do que o limite atual de cinco abas e também com a barra desligada. Definir retenção a partir da fixture, considerando sessão em foco, execução ativa e solicitações pendentes. Ao liberar uma transcrição elegível, invalidar marcador de sync, partes e cursores correspondentes, preservando os sinais necessários para reidratar na rota certa. Limitar também o trabalho disparado ao reconectar.
- [x] Abrir seis ou mais sessões, escrever rascunhos, alternar projetos, provocar expulsão, fechar abas e reabrir pelo seletor. Cobrir movimentação de Location, arquivamento, exclusão, resposta atrasada e permissão em outra aba. Verificar memória retida após repetição e equivalência entre a transcrição reidratada e a leitura confirmada do servidor. [Store de abas](../../../../packages/tui/src/context/session-tabs.tsx) · [Regressões de abas](../../../../packages/tui/test/context/session-tabs.test.tsx) · [Plano 24](../24-POSITRONIC_TUI_SESSION_TABS_PLAN.md)

**Conclusão da fase.** O usuário consegue voltar ao fim real de cada histórico testado sem perder o ponto de leitura ao paginar. Expulsão de aba e mudança de preferência preservam rascunhos válidos. O ensaio quantifica a retenção antes e depois e confirma reidratação sob carga equivalente.

## Fase 4 — Persistência e seleção entre clientes

### 4.1 Histórico do compositor e stash — achado 6

- [x] Reproduzir append durante reescrita inicial, compactação ou remoção. Portar a ordem de gravação por caminho e a troca atômica por arquivo temporário para a infraestrutura existente, preservando JSONL, deduplicação, limites e leitura de dados antigos. Reusar o helper ou o lock existente onde o contrato for equivalente. Permitir recuperação da fila após erro e limpar temporários criados pela própria operação.
- [x] Testar duas instâncias usando o mesmo estado. Se o problema cruzar processos, proteger o read-modify-write, incluindo a releitura sob lock e a publicação da nova versão. Uma fila em memória dá ordem no processo e um rename atômico dá visibilidade consistente a leitores. A combinação ainda precisa de coordenação quando os dois processos alteram o mesmo arquivo a partir de snapshots diferentes.
- [x] Confirmar antes e depois a ordem das entradas, a ausência de perda sob concorrência, remoção correta, leitura de histórico parcialmente inválido, falha de gravação e reabertura. Conferir que a política de retenção remove apenas as entradas previstas. [Persistência](../../../../packages/tui/src/util/persistence.ts) · [Testes de persistência](../../../../packages/tui/test/prompt/persistence.test.ts) · [OpenCode #63056](https://github.com/anomalyco/opencode/pull/63056)

### 4.2 Agente, modelo e variante — achado 9

- [x] Em duas TUIs contra o mesmo servidor, alternar agente, modelo e variante na mesma sessão. Comparar seleção renderizada, seleção armazenada e modelo/variante observados no pedido ao provider controlado. Repetir após mover a sessão, após reconexão e com inventário legado vazio e catálogo V2 elegível.
- [x] Se houver divergência, ajustar a transição com os eventos e stores já existentes. Vincular atualização à sessão e à Location que a originaram. Preservar preferência local para novos destinos e rejeitar seleção explícita inelegível antes da chamada ao provider. Testar catálogo atrasado, resposta antiga de outra Location e modelo desativado ou deprecado. [Eventos de seleção](../../../../packages/tui/src/context/data.tsx#L190) · [Elegibilidade](../../../../packages/tui/test/context/model-eligibility.test.tsx) · [OpenCode #69482](https://github.com/anomalyco/opencode/pull/69482)

**Conclusão da fase.** Histórico e stash sobrevivem aos casos de concorrência e reabertura qualificados. A seleção observada nas duas TUIs corresponde à autoridade para a Location usada. Caso a hipótese do achado 9 não se reproduza, registrar o roteiro e os limites antes de decidir se existe alguma mudança de código a portar.

## Fase 5 — Renderer, foco e entrada

- [x] Qualificar a implementação corrigida na versão base OpenTUI `0.9.9`. Usar os mesmos dados, servidor, largura, sequência de teclas e entrada de mouse no ensaio com `0.9.13`, mantendo Bun `1.4.2`. Registrar ajustes indispensáveis em Solid/peers e testá-los isoladamente quando possível. Verificar pin, lockfile, patch de Solid, peers de plugins, spinner e resolução dos módulos nativos conforme o Plano 20. Se a candidata exigir outro Bun, registrar a incompatibilidade e encerrar o ensaio dessa combinação.
- [x] Comparar colagem multiline, IME, caracteres largos, extmarks, autocomplete, seleção/cópia, foco em diálogo, atalho remapeado, mouse e roda, streaming Markdown e resize no meio do histórico. Medir tempo de renderização e linhas montadas com terminal estreito e largo. Para IME e protocolo de teclado, combinar PTY reproduzível com terminal real quando a sequência de input depender do emulador.
- [x] Exercitar entrada, saída e retorno de foco para os plugins afetados. Conferir slots e renderização de Markdown no Journal e no Agent Harness e layout das rotas de projetos e MCP conforme o delta. Tratar separadamente defeitos que reproduzem com as duas versões e problemas que aparecem apenas sob um renderer.
- [x] Promover a versão candidata quando o benefício estiver ligado a um cenário reproduzido, com resolução e artefato nativo verificados e sem novas regressões nos casos afetados. Caso a correção caiba no código da TUI, incorporar esse delta por si. [Plano 20](20-POSITRONIC_OPENTUI_UPGRADE_PLAN.md) · [Streaming](../../../../packages/tui/test/component/streaming-part.test.tsx) · [Keymap](../../../../packages/tui/test/keymap.test.tsx) · [OpenCode #66127](https://github.com/anomalyco/opencode/pull/66127)

**Conclusão da fase.** Cada diferença tratada tem evidência sobre sua origem, efeito e combinações verificadas. O plano registra a versão escolhida e as limitações observadas no ensaio.

## Fase 6 — Qualificação integrada e recuperação

- [x] Executar um percurso integrado em servidor e PTYs isolados. Abrir por attach, admitir prompt, observar ferramenta ao vivo, responder permissão de outra TUI, interromper, retomar leitura após perda da conexão, paginar e voltar ao fim, trocar de projeto e restaurar o rascunho. Exercitar shell legado, slash local e do servidor, duas sessões simultâneas, e fechar as TUIs durante sync. Repetir os fluxos de superfície compartilhada no worker quando ele tiver sido afetado.
- [x] Consolidar regressões focadas e rodar a suíte de `packages/tui` no candidato final se os lotes afetarem os caminhos compartilhados. Rodar `bun typecheck` nos pacotes alterados a partir dos seus diretórios. Registrar a versão do Bun, commit, artefato, entrada normal usada e o motivo de eventuais skips.
- [x] Para uma candidata nativa, usar a build prescrita em AGENTS.md com Bun 1.4.2 e diretório de saída novo. Conferir versão e `build.json` e exercitar o binário empacotado em HOME descartável, incluindo reabertura de sessão, input, renderer nativo, carregamento de assets e saída limpa. Reusar as probes com `--release` quando o cenário corresponder ao delta. [Chat nativo](../../../tests/native-tui-chat-fixture.py) · [Ferramenta ao vivo](../../../tests/native-tui-tool-stall-fixture.py) · [Reabertura com ferramenta](../../../tests/native-tui-tool-reopen-fixture.py)
- [x] Qualificar recuperação proporcional às mudanças de configuração ou persistência. Em fixture, reabrir com a release anterior e dados representativos da candidata quando algum formato mudar. Registrar a versão de retorno, os arquivos necessários e a recuperação provada. Se houver cutover autorizado, identificar o runtime ativo, verificar atividade pendente, preservar HOME e backup consistente e seguir o procedimento correspondente, conferindo a versão servida, MCPs e uma TUI recém-aberta. [Procedimento nativo e OCI](../../../../AGENTS.md)
- [x] Percorrer a matriz dos dez achados. Para cada um, vincular evidência de correção, comportamento equivalente já existente, hipótese não reproduzida com os limites do ensaio ou bloqueio ainda aberto. Priorizar pendências que impeçam interromper, observar ou preservar trabalho. Registrar qualificação no checkout, na candidata e na instalação conforme o escopo efetivamente executado.

**Conclusão da fase.** Checkout e candidata nativa passaram no fluxo principal por attach. O complemento da qualificação cobre o slash de servidor no worker e a resposta de permissão pelo listener HTTP opcional. O retorno à release anterior foi exercitado em HOME descartável. [Registro da qualificação](#fase-6--qualificação-em-2026-12-13)

## Fluxo de incorporação e registro

1. Para cada candidato, localizar o SHA e release upstream, verificar cobertura no fork e examinar primeiro uma correção equivalente na linha 1.19.x quando existir. Se for autocontido, ensaiar o commit em diretório isolado com `positronic/scripts/positronic-fork.py` e o wrapper de sync previsto na ADR 0001. Se depender do cliente ou do protocolo V2.5, adaptar a semântica ao contrato Positronic. Registrar origem, adaptação e o teste que demonstrou o benefício. [ADR 0001](../../decisions/0001-fork-strategy.md)
2. Para fontes incorporadas, regenerar e verificar o catálogo e atualizar a ADR da família quando aplicável. Rodar a checagem de arquitetura para deltas de código incorporado, catálogo ou fronteiras. Preservar uma identidade de Effect e um domínio de lock. Quando Protocol ou Server HttpApi mudar, executar `bun run generate` em `packages/client`. Se atingir o contrato consumido pelo SDK JS legado, gerar via `./packages/sdk/js/script/build.ts`. [Regras do monorepo](../../../../AGENTS.md)
3. Registrar os resultados neste plano, com uma entrada por lote e referência à fase. Atualizar ADRs e referências de capacidade quando o contrato mudar. Commit, publicação e substituição de release seguem a autorização efetiva de cada operação.

## Registro de execução

- **2026-12-13 — Planejamento.** Plano extraído do relatório comparativo. A evidência existente é a revisão `bb521f82a1` e a suíte descrita no relatório. As fases de implementação e de qualificação aguardam execução.

### Fase 0 — Execução em 2026-12-13

Bill autorizou a execução da Fase 0 e seu commit. A revisão de produto
exercitada foi `bb521f82a1dda8a0ec033eb9db4ed2d78a547748`. Em Linux x86-64,
a resolução a partir de `packages/tui` confirmou Bun `1.4.2` (`744846f84`),
OpenTUI `0.9.9` para core, keymap e solid, e Solid `1.9.16` com o patch
aplicado em `dist/solid.js` e `dist/dev.js` (SHA-256 do patch
`1510d9bc23c25fd0a424c467350cf515ccecbccceb19aeb3a715fa27bfc08274`).
O snapshot local de OpenCode `2.5.1` teve os três hashes do relatório
confirmados. O próprio relatório é uma referência local com SHA-256
`eab6f1767e81ae4c7a4bcd994e5284eeae543a3a7d5843c20d46d4a90ccb2821`.
A leitura dessa referência sustenta a comparação semântica. A
qualificação de uma versão candidata do renderer segue na Fase 5.

A revisão é equivalente à do relatório de 13 de dezembro, com **966
testes aprovados, 1 pulado e 0 falhas** reaproveitados. Duas rodadas
focadas em `packages/tui`, com XDG descartável e o Bun pinado, tiveram
**48 aprovados e 0 falhas**. Cobriram janela e agrupamento do Plano 22,
abas, hidratação ao vivo, eventos V2, permissões, admissão, corrida do
envio, persistência, catálogo elegível, keymap e Markdown em streaming.
A fixture de janela do Plano 22 tem SHA-256
`ce013430abe08c0d00d273cbddcbbdc01b242875ab5aa0b94f388e488346667b`.

**Reprodução.** A partir da raiz, executar
`python3 positronic/tests/tui-harmonization-baseline.py --bun /caminho/para/bun-1.4.2`.
A [fixture versionada](../../../tests/tui-harmonization-baseline.py) usa
`opencode serve` e processos `opencode attach` do checkout com PTYs nativas,
provider sintético e proxies HTTP/SSE loopback. Ela reutiliza as rotinas
da [fixture de chat nativo](../../../tests/native-tui-chat-fixture.py)
(`5130d9002f262e2aae7ad8fe2aa19383aacae74470b90b92406d5102e87f29a5`).
`HOME`, XDG, banco, projetos, portas e credenciais do ensaio são
descartáveis. As quatro primeiras páginas de cada fonte foram lidas
contra o servidor. A sessão legada e a V2 têm 128 mensagens cada. A mista
tem 64 por fonte com timestamps alternados. A semeadura do histórico
longitudinal escreve mensagens projetadas no SQLite da fixture. Os
turnos controlados seguintes usam admissão real. O diretório de cada
rodada é impresso pelo comando e contém `result.json`, `traffic.json` e
os frames ANSI das PTYs. As duas primeiras TUIs compartilham
`XDG_STATE_HOME` para exercitar o stash.

**Instalação do operador.** A observação somente de leitura encontrou
`positronic-broker-native.service` ativa, `MainPID=1282`, perfil nativo
`docker` e `/global/health` saudável em
`0.1.0-native.ab9fa0556ada.47f79d2901a8`. O helper de health confirmou
que o listener e o lock pertenciam a esse PID e que seu executável
correspondia ao `opencode` da release instalada
`74ef50dd8e94cb8e22f9b28c12cbfe03327ad9ad2f084519b7667133982860c1`.
O registro de build dessa release aponta para
`ab9fa0556adaed99543eda60a1f1426f9e26ef28`. As reproduções abaixo se
referem ao checkout em fixture. A build e o ensaio de uma candidata
empacotada pertencem à Fase 6.

**Rotas de leitura e Location.** `GET /session/:id/message` e
`GET /api/session/:id/message` retornaram HTTP 200 nas três sessões, inclusive
nas fontes vazias. As quatro primeiras páginas de cada fonte populada
retornaram 15 mensagens por pedido, com ordem e IDs conferidos contra a
semeadura. O 500 por `Unbound layer node: @opencode/v2/SessionExecution`
do Plano 22 deixou de ocorrer nesse caminho. A composição exercitada
vincula `SessionExecutionLocal` desde `90f9974395`. O attach, a admissão
de prompt e o SSE identificaram a Location persistida em `project`. Um
GET V2 e a admissão do ensaio de hidratação partiram de `other` e
permaneceram vinculados à sessão de `project`. A baseline cobre Location
local implícita e attach autenticado em loopback.

| Achado | Estado e observação | Condição para o próximo lote |
| --- | --- | --- |
| 1. Interrupção | **Reproduzido.** Na mesma sessão, a admissão V2 recebeu HTTP 200 e `/api/session/active` mostrou `running`. Dois Esc chamaram o abort legado, que devolveu 200 enquanto V2 seguia ativo. O interrupt V2 devolveu 204 e a entrada saiu do inventário ativo. No shell subsequente, `/session/status` mostrou `busy` e o inventário V2 ficou vazio. Dois Esc chamaram o mesmo abort legado e encerraram o shell. | Fase 1.1 para undo, troca de turno dentro da janela de Esc e execuções concorrentes. |
| 2. Ferramenta V2 | **Reproduzido.** O SSE entregou input iniciado, delta, input encerrado, chamada e sucesso para `call_read_plan29`. O snapshot HTTP mostrou `running` durante a permissão. A segunda TUI respondeu à permissão e a ferramenta terminou. O nome do arquivo da fixture ficou visível somente no attach reaberto nesse roteiro. | Fase 1.2 para progresso, duas chamadas e equivalência entre histórico detalhado e agrupado. |
| 3. SSE silencioso | **Reproduzido.** Após o handshake, o proxy reteve os frames com socket aberto. Houve uma só conexão durante a janela e novo handshake após EOF induzido. | Fase 2.1 para silêncio antes do primeiro evento, backoff, status e encerramento. |
| 4. Janela antiga | **Reproduzido.** Três comandos de primeira mensagem pediram duas páginas cada no attach misto. A janela foi substituída. O comando de última mensagem permaneceu na janela antiga e fez zero leituras de histórico. | Fase 3.1 para âncora estável, cauda real e custo sob streaming e resize. |
| 5. Shell e slash | **Reproduzido.** Shell recebeu 409 e slash do servidor recebeu 500 injetados. Um shell inofensivo teve HTTP 200 na autoridade, seguido de perda da resposta no proxy. Houve um POST por operação. As três entradas saíram do editor e puderam ser recuperadas com ↑ pelo histórico. | Fase 1.3 para feedback, preservação do rascunho, mudança de destino e reconciliação do resultado incerto. |
| 6. Persistência | **Reproduzido entre processos no stash.** A gravou a primeira entrada. B carregou esse estado. A acrescentou uma segunda entrada. B retirou a primeira de sua cópia e o JSONL compartilhado terminou vazio. | Fase 4.1 para histórico sob compactação, falha de escrita e reabertura concorrente. |
| 7. Resposta atrasada | **Reproduzido.** O proxy capturou uma página anterior, reteve a resposta e deixou entrar um turno V2 novo. Após corte do SSE, o attach reidratou a cauda e a resposta antiga foi liberada. A página antiga voltou ao viewport. | Fase 2.2 para invalidação de leitura, exclusão e solicitações pendentes resolvidas por outro cliente. |
| 8. Abas e cache | **Comportamento registrado no Plano 24 e inspecionado no checkout.** O limite de cinco abas foi exercitado novamente. O controlador apaga o rascunho das referências expulsas ou desabilitadas. A fixture de janela manteve duas transcrições após a troca e refez zero leituras na volta. | Fase 3.2 para repetir seis sessões em PTY, inspecionar cache com abas desligadas e provar reidratação depois do descarte. |
| 9. Seleção entre clientes | **Hipótese ausente no caso exercitado.** Alterar o modelo pela autoridade para Beta atualizou as duas TUIs com SSE saudável. O modelo armazenado e o pedido enviado pela segunda TUI coincidiram em `beta/beta-model`, com variante `default` no registro. | Fase 4.2 para alternar pelo seletor, exercitar agente e variante e repetir depois de mover a Location. |
| 10. Renderer, foco e input | **Baseline observada em 0.9.9.** Colagem bracketed em duas linhas com caractere largo ficou visível no attach e a TUI redesenhou após resize. Os testes focados passaram para keymap e Markdown em streaming. Causalidade por versão segue como hipótese. | Fase 5 para IME, mouse, foco, resize fora do fim e comparação controlada com a candidata. |

**Amostra da rodada completa `/tmp/positronic-plan29-qa4hr9n9` (saída 0).**

- Na sessão `ses_d9054dd3fffe2jKwQzvHOKjv8i`, a mensagem
  `msg_a96c504b84d341a59254c3431476da19` teve a sequência observada
  `prompt.admitted` → `prompted` → `step.started` → `text.started` →
  `text.delta` → `text.ended` → `step.failed`. O abort legado respondeu em
  17,1 ms durante V2 e 19,5 ms durante o shell. A ferramenta
  `call_read_plan29`, da mensagem `msg_26fab6bd0001q9Bh4wFQXe3hdE`,
  levou 0,62 s entre a primeira observação da chamada e a confirmação
  do sucesso. O log inclui IDs de evento para identificar reentregas.
- Na sessão mista `ses_d9054dd6affeiF2MJ3mecMB61Y`, os GETs diretos de
  15 mensagens responderam em 2,3–3,5 ms com 6.226 bytes por página V1
  e 2.067 bytes por página V2. No attach, cada passo disparou dois GETs
  de 398–466 bytes por corpo no proxy, em 5,2–47,3 ms. A linha 3 do
  viewport começou por `068`, `038` e `008`, respectivamente. Após
  “Last message”, as linhas 3–23 mostraram `032` a `037`, enquanto
  a cauda inicial alcançava `127`.
- O proxy reteve 43 frames por 47,1 s no ensaio de SSE silencioso. O
  novo handshake chegou 1.007 ms após o corte. No ensaio da página
  atrasada, a reidratação da cauda ocorreu em 1.053 ms após o corte.
  A linha 3 passou de `124` a `068` ao liberar a página antiga. A
  mensagem `msg_plan29_delayed_page` continuava na cauda HTTP.
- No `testRender` do Plano 22, abrir a janela fez quatro pedidos e
  reteve 30 mensagens e 30 entradas de partes. Paginar fez dois
  pedidos e substituiu as 30 mensagens em cerca de 1 ms. Alternar
  duas sessões reteve 60 mensagens e 60 entradas de partes. Na
  comparação das vistas, 16 linhas detalhadas ou 12 agrupadas usaram
  as mesmas 10 partes e 5.515 bytes de projeção. Os offsets de scroll
  foram 8 e 7, respectivamente, para a mesma posição lógica.
- O RSS inicial da autoridade foi 463.888 KiB. As duas TUIs passaram de
  358.456 e 361.664 KiB para 352.444 e 354.804 KiB na amostra final.
  A TUI dedicada à paginação consumiu 354.952 KiB e escreveu 22.691
  bytes no PTY. São pontos de medição com Bun em modo checkout. O
  resize de 120×32 para 90×28 emitiu a linha 28 em cerca de 150 ms.

A sequência prioriza a Fase 1 porque os três cenários afetam controle do
turno e visibilidade do resultado. A Fase 2 tem duas falhas controladas de
atualidade e pode reusar os proxies desta baseline. As Fases 3 e 4 usam os
casos de navegação e perda de trabalho aqui registrados. O cenário saudável
de seleção dá um controle para os casos ainda abertos da Fase 4.

Ao concluir cada lote, marcar os itens efetivamente verificados e registrar commit, origem upstream quando houver, identificação do ambiente e do artefato, cenários executados, resultado, medições pertinentes e limitações relevantes. Usar o mesmo registro para hipóteses descartadas e bloqueios confirmados.

### Fase 1 — Execução em 2026-12-13

Bill autorizou executar a Fase 1 e registrar seu commit. A implementação
parte de `ed9d099110` e usa Bun `1.4.2` e OpenTUI `0.9.9`. O contrato de
execução e projeção está na [ADR 0060](../../decisions/0060-tui-execution-and-projection.md)
e a interface de interrupção está na [referência HTTP](../../../../docs/reference/api.md#targeted-session-interruption).

A partir da raiz, executar
`python3 positronic/tests/tui-harmonization-baseline.py --phase1 --bun /caminho/para/bun-1.4.2`.
A [fixture da fase](../../../tests/tui_harmonization_phase1.py) usa a autoridade
`opencode serve`, processos independentes `opencode attach`, PTYs nativas,
provider sintético e proxies em loopback. Banco, HOME, XDG, projetos e
credenciais são descartáveis. Cada rodada guarda JSON de resultados,
tráfego HTTP/SSE e transcrições ANSI no diretório impresso pelo comando.
A rodada concluída em `/tmp/positronic-plan29-s59avlhz` saiu com código 0.
Os SHA-256 de `result.json` e `traffic.json` são, respectivamente,
`56638da776d74bb8224a04c45f8197428bdd723dbc7d49930352f754689ceddb` e
`9a1f4eaf09a3a090ec4e37bb141deadd418767fee0071bbded24552f8355f894`.

- **Interrupção e undo.** Na mesma sessão, a TUI usou o interrupt V2
  (204) para o drain e o abort legado (200) para o shell. O servidor
  preservou o sucessor quando recebeu o identificador vencido. Outro
  drain ficou ativo enquanto o alvo era encerrado. A troca de aba e o
  fim natural da operação desarmaram o atalho. A falha HTTP 500 foi
  exibida e permitiu repetir o pedido. A interrupção pelo atalho
  remapeado funcionou com o compositor oculto por permissão. Undo com
  interrupção incerta preservou a fronteira. Na repetição confirmada,
  stage usou o ID da mensagem visível anterior, redo limpou a fronteira
  e o SQLite manteve `steer` e `queue` pendentes na ordem de admissão.
- **Ferramentas V2.** Read e bash compartilharam uma mensagem com dois
  IDs de chamada distintos. A primeira TUI exibiu a chamada antes de
  completar, a segunda respondeu à permissão e o bash publicou
  progresso antes de o processo sair. O SSE e o HTTP concordaram nos
  IDs. O resultado apareceu ao vivo e após reabrir. O histórico agrupado
  exibiu as chamadas da mesma mensagem.
  A fixture e a regressão do Sync cobrem interrupção, eventos duplicados
  e atualizações que chegam após o estado final.
- **Envios e placement.** A fixture observou um POST por operação.
  Shell 409 preservou a composição e mostrou rejeição. Slash 500 e
  perda da resposta de shell confirmada como 200 pela autoridade
  exibiram incerteza e preservaram a composição. O novo caractere
  digitado e o cursor confirmaram a recuperação pelo editor. A
  resposta 200 atrasada preservou a edição concorrente. Outro envio
  concluiu no destino original enquanto a TUI editava o rascunho
  de outra sessão e Location.

A suíte completa de TUI teve **967 aprovados, 1 pulado, 0 falhas**.
As regressões focadas do Core tiveram **132 aprovados** e o cliente
teve **16 aprovados**. Runner legado e ações HTTP tiveram **29 aprovados**.
O teste complementar do worker local teve **2 aprovados** em XDG isolado,
após uma execução concorrente exceder o limite do primeiro teste. A
prova PTY usa attach autenticado. O typecheck passou em TUI, OpenCode, Core,
Schema, Protocol, Server, Client e SDK JS. Os dois geradores de SDK
foram executados. A regeneração absorveu divergências anteriores de
artefatos gerados que já estavam presentes nas fontes versionadas.

O catálogo foi regenerado sem incorporar o `AGENTS.md` local que o Git
ignora. A validação conferiu 28 patches e o replay reconstruiu a árvore
gerenciada sem conflitos ou ajustes manuais a partir de
`3dd1b3053979971d8eb03ef37b29de07b892d95c`. O SHA-256 do catálogo
reaplicado foi `a263328fbb1cdc491d2959f7dabb0502caaaa1ee885ec2d5e5cd9509086e1d0c`.

A evidência da fase vale para o checkout em Linux e a autoridade isolada.
A candidata empacotada e a qualificação de release pertencem à Fase 6.


### Fase 2 — Execução em 2026-12-13

Bill autorizou executar a Fase 2 e registrar seu commit. O lote parte de
`542cf33d5e` com Bun `1.4.2` (`744846f84`) e OpenTUI `0.9.9` em Linux
x86-64. O watchdog de 45 segundos e a retomada do backoff após atividade
sustentada adaptam a semântica do snapshot local OpenCode 2.5.1 descrito
no relatório, sobre o SDK, os eventos e a composição já usados pelo
Positronic. O lote mantém a implementação local sem incorporar um commit
upstream. O contrato resultante está na [ADR 0060](../../decisions/0060-tui-execution-and-projection.md#transporte-de-eventos-e-reconciliação).

A partir da raiz, executar
`python3 positronic/tests/tui-harmonization-baseline.py --phase2 --bun /caminho/para/bun-1.4.2`.
A [fixture da fase](../../../tests/tui_harmonization_phase2.py) usa `opencode serve`,
attach autenticado em PTYs e proxies loopback. O processo do ensaio usa
HOME, XDG e banco descartáveis. A rodada em
`/tmp/positronic-plan29-fa3nyigr` produziu `result.json`
(`f8fa48f7d8e8c1224517af1cdc4e5e21cfc98a2e4a07c97223364dc30078c595`)
e `traffic.json`
(`1ae0d1d87bab7020f0f3cacd7c0090cf1faa2534982c80bbfc8441bb08e1d800`).

- **Attach e transporte.** Os novos pedidos ocorreram 44,955 s após a
  abertura da conexão sem handshake e 42,874 s após suprimir os frames
  de uma conexão saudável, contados a partir da abertura e do início
  da retenção, respectivamente. Um HTTP 503 acrescentou 2,002 s de
  backoff. Após receber heartbeat, o EOF recuperou o intervalo de
  1,002 s. O proxy observou no máximo um leitor por origem. Sair no
  backoff impediu um novo pedido e os clientes observados enviaram
  zero POSTs durante os ensaios de reconexão.
- **Attach e reconciliação.** Um HTTP 503 da projeção V2 mostrou o
  aviso de sessão desatualizada enquanto a TUI mantinha sua janela.
  A segunda TUI resolveu a permissão. A recuperação observou a
  mensagem `msg_plan29_phase2`, a chamada `call_phase2_read` e a
  resposta posterior à ferramenta. A verificação completou em 8,154 s
  desde o corte, incluindo a falha injetada e a liberação da página
  antiga. O cursor da nova cauda continuou utilizável. Um segundo
  corte ocultou a exclusão da sessão e o HTTP 404 removeu a janela
  antes de liberar a página capturada.
- **Superfície compartilhada e worker.** Os testes de hidratação
  cobriram página concorrente com delta duplicado, aba, workspace,
  Location e handshake, além da exclusão durante a hidratação. A
  projeção relê a cauda quando uma atualização incremental chega
  sem sua parte base. Um teste de descarte por fonte de eventos
  direta cobriu a pergunta V2 resolvida durante a leitura. O teste
  do worker real confirmou `global.disposed` via RPC nos dois modos
  de credenciais e reexercitou as leituras do Journal pela mesma
  superfície. Os cenários de socket e HTTP 503 são de attach.

A suíte de TUI teve **971 aprovados, 1 pulado e 0 falhas**. O caso
pulado de ordenação de arquivos em `diff-viewer-file-tree.test.tsx` já
estava desabilitado. Os dois testes do worker e o typecheck de
`packages/tui` e `packages/opencode` passaram. A checagem de arquitetura
validou 28 patches. O replay do catálogo
`928f8a1681cb76d9066f9dd624b3e9bd9321899a47282448d4aad900f89114e6`
reconstruiu as fontes gerenciadas a partir de
`3dd1b3053979971d8eb03ef37b29de07b892d95c` sem conflitos ou ajustes manuais.

A evidência desta fase se aplica ao checkout e às autoridades
descartáveis. A qualificação da release nativa empacotada pertence à Fase 6.

### Fase 3 — Execução em 2026-12-13

Bill autorizou executar e commitar a fase a partir de `5bdf8c973e`.
O contrato está na [ADR 0060](../../decisions/0060-tui-execution-and-projection.md#histórico-navegação-e-retenção).
O lote usa os cursores e projeções do checkout, a âncora nativa do OpenTUI
0.9.9 e Bun 1.4.2. A exportação e a cópia completas usam os dois históricos
da autoridade e a seleção de texto e as ações sobre mensagens usam a página
montada. O seletor de sessões conserva seu escopo.

Execute na raiz
`python3 positronic/tests/tui-harmonization-baseline.py --phase3 --bun /caminho/para/bun-1.4.2`.
O [ensaio em PTY](../../../tests/tui_harmonization_phase3.py) usa `opencode serve`,
um provider controlado, attach autenticado, duas Locations de projeto e
estado descartável. A rodada em `/tmp/positronic-plan29-t4lezfn4` produziu
`result.json` (`0c7a780c0decbe709919f6830dfd6d0cb8c550b7a00f7db7e6d3d9b6a990c3ac`)
e `traffic.json` (`d0890e274027e48af9a569ece48c6cea76f8989ac1d6f3329ad9ec443006fb79`).

- **Navegação.** A fixture usa 128 mensagens em cada histórico, legado, V2
  e misto. Três saltos para trás e o retorno ao fim foram exercitados com
  as duas preferências de agrupamento. As duas leituras da cauda feitas
  pelo comando de última mensagem começaram sem cursor. No misto, avançar
  restaurou a mesma linha e o mesmo ID da página anterior. Redimensionar
  de 120 para 90 colunas, receber um HTTP 503 ao retornar e receber partes
  novas durante a leitura antiga preservaram a âncora. A retomada seguinte
  mostrou a resposta ao vivo confirmada. O resize com a âncora
  `baseline-v2-069` na linha 3 apareceu no PTY após 153,5 ms. Cada salto
  para trás fez uma leitura no histórico de fonte única. No misto, os
  três saltos fizeram 3, 2 e 2 leituras.
- **Leitura completa e renderer.** O transcript exportado e o texto no
  clipboard continham os 128 marcadores na ordem prevista, sem duplicatas
  ou lacunas. A cópia pelo menu de mensagem trouxe apenas o texto
  selecionado da página antiga. A exportação mista fez 19 leituras. O ensaio de 64 mensagens do Plano 22 percorreu a cauda e todas
  as páginas sem duplicar mensagens ou perder partes. A cauda mista
  alternada tinha 29 mensagens e o renderer permaneceu limitado a 30
  mensagens montadas. A comparação de partes do Plano 22 registrou 15
  linhas no modo detalhado e 11 no agrupado com a mesma projeção.
- **Retenção.** A mesma carga de oito sessões com a barra desligada
  reteve 8 → 5 janelas, 240 → 145 mensagens, 416 → 250 partes e
  144.958 → 86.977 bytes serializados da projeção de mensagens e partes.
  O primeiro número veio do código da Fase 2 com a mesma fixture. A
  sessão em foco, uma execução ativa e uma permissão em outra sessão
  preservaram suas projeções. Reabrir uma sessão expulsa fez quatro
  leituras e reproduziu a transcrição confirmada. Repetir o percurso
  preservou o limite observado. Os bytes medem a projeção serializada.
  O resultado do PTY registra o RSS do cliente separadamente.
- **Rascunhos e descarte.** O attach alternou entre seis sessões em duas
  Locations e restaurou texto, modo shell e posição do cursor após
  expulsão da aba por recência e depois de desligar a barra. As regressões cobrem fechamento, expulsão, barra
  desativada, falha temporária, movimentação, arquivamento, exclusão e
  retorno HTTP atrasado. A sessão que muda de Location conserva o rascunho
  por ID e relê a transcrição. Arquivar ou excluir descarta o rascunho e
  impede que um callback antigo o salve de novo.

A suíte da TUI teve **974 aprovados, 1 pulado e 0 falhas**. O caso pulado
de ordenação de arquivos já estava desabilitado. O typecheck de
`packages/tui` e `packages/opencode` e os três testes de worker e attach
passaram. A checagem de arquitetura validou 28 patches
e o replay do catálogo
`4ce6e1921bcb8011374ed65c7861b2e3af682044d0b5e846f7d61fe8372b9a13`
reconstruiu as fontes gerenciadas a partir de
`3dd1b3053979971d8eb03ef37b29de07b892d95c` sem conflitos ou ajustes
manuais. A checagem das referências geradas também passou.

A evidência vale para o checkout e as autoridades descartáveis.
A qualificação da release nativa empacotada pertence à Fase 6.

### Fase 4 — Execução em 2026-12-13

Bill autorizou a fase e seu commit. A implementação parte de
`bbc3f53fab` e foi exercitada em Linux x86-64 com Bun 1.4.2 e OpenTUI
0.9.9. O contrato local está na
[ADR 0060](../../decisions/0060-tui-execution-and-projection.md#estado-compartilhado-do-compositor-e-seleção-de-sessão).

**Persistência.** A Fase 0 registrou o stash vazio depois que o segundo
processo retirou uma entrada de seu snapshot antigo. Agora, histórico
e stash usam uma fila por caminho, o `Flock` já adotado pelo repositório
e uma substituição atômica. A leitura e a compactação ocorrem sob o
mesmo lock da gravação. A retirada por ID preserva entradas concorrentes
e só entrega a entrada ao compositor depois da gravação confirmada.
O leitor aceita JSONL histórico, ignora registros inválidos e mantém
as 50 entradas mais recentes. O ensaio multiprocesso semeou 48 entradas
válidas e linhas corrompidas, gravou mais seis entradas por processo
e reabriu com as 38 entradas iniciais esperadas e as 12 novas em
ordem por produtor. A falha injetada de rename limpou o temporário e
permitiu a gravação seguinte. No attach, a entrada concorrente sobreviveu
à retirada do item antigo e pôde ser recuperada depois de reabrir.
[Regressões de persistência](../../../../packages/tui/test/prompt/persistence.test.ts)

**Seleção.** A ação `/variants` podia alterar só a preferência local
quando aberta diretamente. A troca de agente também era local. Os
três seletores de sessão agora usam as operações existentes da autoridade
e reconciliam o snapshot resultante. Eventos de troca e de movimentação
invalidam GETs anteriores. Ao reconectar, a sessão e o catálogo ativo são
relidos. O seletor e a configuração inicial de providers usam o catálogo
V2 elegível da Location, inclusive quando o inventário legado está vazio.
Sessões antigas sem seleção projetada conservam a leitura do último
prompt legado. Trocas em sessões existentes preservam as escolhas locais
de agente, modelo e variante usadas nos destinos novos.

**Referências upstream.** O merge
[`68e00d8c` da #63056](https://github.com/anomalyco/opencode/commit/68e00d8ca84940237aeed073969a071ca47ba3ee)
contém a fila por caminho e o rename na referência local. O PR reúne
também o visualizador de mídia e a fila upstream só coordena um processo.
O delta Positronic adapta o comportamento ao `Flock` e ao JSONL local.
A [#69482, `e9adac82`](https://github.com/anomalyco/opencode/commit/e9adac82d7dc85f4c9f2bc794eebfcf0b51d768e)
trata eventos e preferências no composer web. O attach reaproveita as
rotas e a projeção V2 existentes, sem incorporar a máquina de estados
da web ou mudar o Protocol e o SDK.

A fixture injeta um inventário legado vazio, segura uma resposta da
sessão na Location original e atrasa o catálogo da Location de destino.
A configuração inicial de providers no Home deixa o compositor da
sessão acessível enquanto o catálogo da nova Location carrega. As
trocas feitas na nova Location usam esse diretório nas requisições.
Depois de suprimir os eventos de troca e fechar o SSE do segundo
cliente, a fixture confere o agente e o modelo na tela antes de
enviar o próximo prompt. Para a escolha deprecada, verifica a mensagem
de preparação, o desfecho durável `model-unavailable` e zero chamadas
ao provider. A TUI exibe um aviso quando a preparação rejeita a
seleção na sessão aberta.

A reprodução completa passou com
`python3 positronic/tests/tui-harmonization-baseline.py --phase4 --bun /caminho/para/bun-1.4.2`.
Na sessão `ses_d8ee127f2ffe5avQwB7kHbD4U7`, o primeiro turno enviou
`beta/beta-model` com o agente `phasefour` e a variante `careful`.
O provider recebeu o campo sintético da variante. Depois da mudança
para `project/moved` e da reconexão, o segundo turno enviou
`alpha/alpha-model` com `build` e a variante padrão. O arquivo de
histórico reteve os dois prompts e o prompt rejeitado, nessa ordem.
O SHA-256 de `/tmp/positronic-plan29-d4qczlu_/result.json` é
`2cc2a6a8dd270f54c76727c489f1491e468910cb8b2369139bc96a554ccd0344`.
[Fixture de dois attaches](../../../tests/tui_harmonization_phase4.py)

A suíte da TUI passou com **975 aprovados, 1 pulado e 0 falhas**, incluindo
os slots e plugins exercitados pela suíte. Passaram também os 3 testes
de worker e attach, os 35 testes direcionados de criação e resolução
no Core e os typechecks de `packages/tui` e `packages/opencode`. A
checagem das referências de capabilities e a de arquitetura passaram.
O replay dos 28 patches do catálogo
`2585ffe916782779410fa656caebedabf407df9383ee93668bccfdb6033a45d3`
reconstruiu as fontes gerenciadas sem conflito ou ajuste manual.

A evidência vale para o checkout com servidor, estado e projetos
descartáveis. A candidata nativa empacotada e sua recuperação seguem
na Fase 6.

### Fase 5 — Ensaio do renderer

Bill autorizou a Fase 5 e seu commit. O ensaio parte de
`9e1cbf47a9627a49531f5a4dc11b7f1f54f20624` com Bun `1.4.2`.
A candidata descartável resolveu OpenTUI core, keymap e solid em
`0.9.13`, manteve Solid `1.9.16` com o patch do checkout e passou na
instalação com lockfile congelado. O spinner foi encontrado no catálogo
de componentes depois de carregar `opentui-spinner/solid`.

A mesma seleção de testes de clipboard, keymap, diálogo, Markdown em
streaming e plugins Positronic passou com **626 aprovados e zero falhas**
em cada versão. Também passaram 16 testes de partes do compositor e
seus marcadores em cada versão. A suíte cobre os snapshots e o comportamento dos
plugins em renderer de teste. A prova por attach usa um único servidor
e histórico sintético, com estado do cliente descartável por rodada.

Os arquivos `dist/solid.js` e `dist/dev.js` tiveram hashes idênticos nas
duas árvores. Os typechecks da TUI passaram em ambas. Na candidata
também passaram 11 testes de attach, worker e carregamento de plugins.
A verificação de arquitetura do checkout passou com os 28 patches
existentes.

A fixture pode ser repetida com
`python3 positronic/tests/tui-harmonization-baseline.py --phase5 --candidate /caminho/da/candidata --bun /caminho/do/bun-1.4.2`.
Os tempos de colagem usam sondagem de 50 ms. As amostras próximas desse
limite indicam equivalência dentro da resolução da sonda. O contador
do resize observa marcadores visíveis no PTY. A contagem de linhas
montadas foi feita na rodada complementar abaixo.

O remapeamento de stash e restauração veio da configuração inicial da
fixture. A alteração a quente do binding de edição do PR upstream
exigiria qualificar também a recarga da configuração. O attach do fork
registra o keymap com a configuração resolvida no início da aplicação.
O teste de diálogo cobre precedência e remapeamento com essa
configuração. A rodada inicial cobriu seleção, cópia, slots e foco nos testes
direcionados. A rodada complementar abaixo exercitou IME, extmarks,
autocomplete e retorno de foco por plugin.

| Medição em attach | OpenTUI 0.9.9 | OpenTUI 0.9.13 |
| --- | ---: | ---: |
| Colagem em 120 colunas, mediana de cinco rodadas | 50,1 ms | 50,1 ms |
| Colagem em 90 colunas, mediana de cinco rodadas | 50,1 ms | 50,2 ms |
| Resize de 120 para 90 colunas em página antiga | 153,8 ms | 153,3 ms |
| Marcadores visíveis após resize | 6 | 6 |

As duas versões preservaram `baseline-v2-069` na linha 3 depois do
resize e chegaram a `baseline-v1-072` na linha 3 depois dos mesmos
quatro eventos de roda. A colagem multiline com caractere largo
sobreviveu ao stash e à restauração em todas as rodadas. O SHA-256
do resultado em `/tmp/positronic-plan29-la9ttkrq/result.json` é
`188dd46719a1a6d0dc9b273569e684bd995eaa9fdc7054576936df1bcfb05157`.

**Decisão.** Manter OpenTUI `0.9.9`. Os cenários comparados passaram
nas duas versões, com tempos equivalentes na resolução da sonda.
A candidata foi exercitada com o módulo nativo carregado pelo checkout
Linux. A build empacotada ficou condicionada à promoção. A rodada complementar confirmou a escolha.

O roteiro de histórico da Fase 3 também passou na candidata. A cópia
por seleção de mouse devolveu a mensagem da página antiga, a cópia
integral e a exportação preservaram os 128 marcadores e uma resposta
nova preservou a âncora até o retorno explícito ao fim.

#### Complemento de foco e entrada

O terminal Foot rodou em um compositor Sway descartável com sessão
D-Bus e perfil Fcitx separados da sessão do operador. O perfil ativou
Pinyin. A sequência de teclas `n i h a o Space Return` compôs e
confirmou `你好`, seguida de Enter. A leitura no PTY do Foot registrou
`e4 bd a0 e5 a5 bd 0d`. A fixture aceita essa captura com
`--phase5-focus --ime-capture /caminho/input.raw --candidate /caminho/da/candidata`
e injeta texto e Enter no mesmo write de cada attach.

Ao editar imediatamente antes de acionar o stash, a baseline original
mostrou `prefix ` no terminal, mas gravou somente o marcador de
colagem. A posição gravada permaneceu em `[0, 17)`. O compositor agora
lê o texto do editor e reconcilia extmarks antes de capturar o stash
quando a notificação de conteúdo ainda está pendente.

Com a correção aplicada às duas árvores, Tab completou `/baseline`,
o stash conservou o prefixo, as três linhas originais e o intervalo
`[7, 24)` do marcador. A paleta abriu Journal, Agent Harness, Projects
e MCP, e o compositor recebeu texto novamente após fechar cada rota.
O replay da captura do Foot preservou `你好` no histórico da sessão nos
dois attaches.

O plugin descartável da fixture mediu a altura de layout do conteúdo
montado no scrollbox da transcrição. Ambas as versões montaram
**116 linhas de conteúdo em um viewport de 24**, nas larguras externas
de 120 e 90 colunas. As larguras internas foram 116 e 86 colunas.
A contagem inclui o espaçamento do layout e mede conteúdo montado
mesmo fora da área visível.

Passaram o typecheck da TUI, 18 testes direcionados ao compositor e
keymap, e a verificação dos 28 patches do catálogo. A fase fecha com
OpenTUI `0.9.9` e a correção no compositor. O fluxo integrado e a
candidata de release seguem na Fase 6.

A rodada final verificou a igualdade exata do texto da mensagem de
usuário pela API V2. A captura IME tem SHA-256
`89c3cee6610ce55a2052b8c195c413780cbde3e0f22565b3f2356713d9a4d401`.
O resultado em `/tmp/positronic-plan29-4nk08jyg/result.json` tem SHA-256
`590b6587adfabe35ec273259471ebdb71d3514748820123dc6d81eef46bf9670`.

### Fase 6 — Qualificação em 2026-12-13

A revisão de produto `478a4bbe1fd4` foi compilada em Linux x86-64 com
Bun `1.4.2` (`744846f84`) e
`PKG_CONFIG_PATH=/usr/lib/openssl-3/pkgconfig`. A primeira tentativa
encontrou OpenSSL 4 no caminho padrão do host. A segunda usou OpenSSL 3
e um diretório de saída novo. A versão reportada pelo binário e no
`build.json` foi `0.1.0-native.478a4bbe1fd4.4f89bd31b267`, com
`dirty: false` e SHA-256 do executável
`4f76cf2ceee6edb109b70937b58c2b75cf35fec908a50c7665a94a2bd69a1507`.
O manifesto e o registro completo estão em
`/tmp/positronic-native-phase6-478a4bbe-ssl3/`. OpenTUI permaneceu na
versão `0.9.9`.

O percurso da [fixture integrada](../../../tests/tui_harmonization_phase6.py)
usou provedor determinístico, histórico misto, duas Locations e PTYs
descartáveis. Por attach, a primeira TUI admitiu o prompt e exibiu o
read ainda em execução. A segunda concedeu a permissão. Dois Esc
interromperam só o turno original enquanto o outro projeto seguia
ativo. O peer restabeleceu o stream após EOF e recebeu a cauda. A
primeira TUI paginou, voltou ao fim, alternou de projeto e recuperou
seu rascunho. O shell legado produziu saída persistida, o slash local
alternou o agrupamento e o slash do servidor executou o template
configurado. O peer fechou enquanto o proxy retinha uma página de
histórico e os três clientes saíram com código 0. Os resultados do
checkout estão em `/tmp/positronic-plan29-_6d_2z40/result.json`.

O percurso no worker empacotado confirmou ferramenta ao vivo,
permissão pela TUI local, interrupção, paginação, rascunho, shell legado
e slash local. O attach observador se recuperou após EOF e saiu com
histórico em trânsito. Os três clientes saíram com código 0.
O resultado está em `/tmp/positronic-plan29-j8fzkiov/result.json`. O attach observador recebeu a permissão via SSE, mas
obteve 404 ao tentar respondê-la pelo listener opcional. O listener
HTTP e o handler RPC têm grafos de Location distintos. O slash de
servidor gravou a mensagem do comando e falhou ao preparar o
turno, com `Unbound layer node: @opencode/v2/SessionExecution`.
O mesmo erro foi reproduzido pelo comando padrão do worker, sem
listener HTTP, na release anterior `0.1.0-native.ab9fa0556ada.47f79d2901a8`.
Na candidata, o compositor exibiu HTTP 500 como resultado incerto e
preservou o rascunho. Os dois casos foram corrigidos no [complemento da qualificação](#correções-do-worker). O
percurso principal por attach confirmou o slash e a permissão entre
clientes no servidor dedicado.

A autoridade candidata foi encerrada antes de iniciar a release
anterior na fixture. O retorno confirmou a versão servida, a
integridade de `fixture.db` e a mesma sessão com a resposta final.
Duas instâncias da TUI anterior recuperaram a entrada mais recente de
`state/opencode/prompt-history.jsonl` e a entrada com ID em
`state/opencode/prompt-stash.jsonl`, respectivamente. Ambas saíram
com código 0. O resultado está em
`/tmp/positronic-plan29-q8848df6/result.json`. O ensaio usou uma conta
de fixture sem MCPs externos e um único escritor por vez. O escopo
autorizado foi qualificação em checkout e fixture, com a instalação
operacional fora do ensaio.

A suíte completa de `packages/tui`, rodada no diretório do pacote com
XDG temporário, passou com **975 aprovados, 1 pulado e 0 falhas**.
O teste de ordenação do componente DiffViewerFileTree já está marcado
com `test.skip` no código, que não registra o motivo. Na rodada
concorrente inicial, duas asserções temporizadas do painel de projetos
falharam. O arquivo passou isoladamente e também na rodada final da
suíte. Passaram 22 testes de coordenação, eventos de ferramenta e
progresso no Core e cinco de ações HTTP e worker em OpenCode.
O `bun typecheck` passou nos oito pacotes alterados pelo plano,
`client`, `core`, `opencode`, `protocol`, `schema`, `server`,
`sdk/js` e `tui`. Os logs locais usam o prefixo `/tmp/phase6-`.

Pelo launcher nativo em HOME descartável, passaram as três probes de
chat, reabertura com ferramenta e ferramenta travada. O chat preservou
o modelo após reabrir e mostrou orientação para seleção inelegível. A
fixture passou a procurar as partes da mensagem renderizadas em linhas
distintas. A ferramenta travada assentou em 15,06 s com o limite de
fixture de 15 s. O steer seguinte foi admitido enquanto a ferramenta
rodava e promovido após o assentamento. O read com confirmação exibiu
a permissão em 1,41 s e voltou a aparecer após reabrir. A candidata
também extraiu as bibliotecas nativas x86-64 no diretório temporário da
fixture e carregou as cópias empacotadas de `project-bootstrap` e
`skill-creator` nos templates devolvidos por `GET /command`.
Os resultados das probes estão nos diretórios
`/tmp/positronic-native-tui-chat-n2d_kexs/`,
`/tmp/positronic-native-tui-tool-vs0wsoly/` e
`/tmp/positronic-native-tui-stall-219cjb1i/`.

**Reprodução.** Rodar `python3 positronic/tests/tui-harmonization-baseline.py
--phase6 --bun /caminho/do/bun-1.4.2`. Acrescentar `--release` com a
raiz do pacote nativo para exercitar o binário compilado e
`--previous-release` para ensaiar o retorno nos dados da fixture.
Usar `--release … --worker` para iniciar a TUI compilada pelo comando
padrão com RPC. As três probes nativas listadas na fase aceitam
`--release` e usam o launcher em HOME descartável.

| Achado | Evidência final | Limite |
| --- | --- | --- |
| 1. Interrupção | [Fase 1.1](#11-interrupção-e-undo--achado-1) e attach integrado. V2 recebeu a interrupção com identidade de operação, preservou a sessão concorrente e manteve undo e redo consistentes. Shell legado usou abort. | O ensaio usou turnos controlados. |
| 2. Ferramenta V2 | [Fase 1.2](#12-ferramentas-v2-na-timeline--achado-2), attach integrado e probes nativas. Nome e progresso ficaram visíveis durante o turno e o resultado reapareceu após reabertura. | As ferramentas foram read e bash sobre recursos descartáveis. A permissão iniciada via RPC também foi respondida pelo listener opcional no complemento do worker. |
| 3. SSE silencioso | [Fase 2.1](#21-stream-aberto-mas-silencioso--achado-3) e attach integrado. Watchdog de cerca de 45 s, backoff após 503 e reconexão após EOF. | O watchdog cobre SSE. O worker recebe eventos por RPC. |
| 4. Janela antiga | [Fase 3.1](#31-página-antiga-posição-de-leitura-e-fim-real--achado-4) e attach integrado. Âncora preservada e volta à cauda real após paginação. | Históricos mistos sem carga de produção. |
| 5. Shell e slash | [Fase 1.3](#13-shell-comandos-slash-e-placement--achado-5) e attach integrado. Shell e slash do servidor chegaram à Location correta. O slash local só mudou o agrupamento. | O complemento cobre a falha preexistente do slash de servidor via worker. Por attach, rejeição e resposta perdida foram injetadas na Fase 1. |
| 6. Persistência | [Fase 4.1](#41-histórico-do-compositor-e-stash--achado-6) e volta pela release anterior. Stash entre processos, histórico, compactação e reabertura foram exercitados. | Concorrência em HOME descartável. |
| 7. Resposta atrasada | [Fase 2.2](#22-reidratação-e-respostas-atrasadas--achado-7). Reidratação após falha transitória, resposta antiga retardada e detecção de exclusão. | As falhas de transporte foram injetadas. |
| 8. Abas e cache | [Fase 3.2](#32-rascunho-abas-e-cache-de-sessões--achado-8) e attach integrado. Rascunho restaurado entre Locations, após expulsão da aba e com abas desativadas. | Retenção verificada no processo da TUI. |
| 9. Seleção entre clientes | [Fase 4.2](#42-agente-modelo-e-variante--achado-9) e chat nativo. Agente, variante e modelo convergiram após mudar de Location. Modelo inelegível deu orientação sem chamada ao provedor. | Catálogo e credenciais de fixture. |
| 10. Renderer, foco e entrada | [Fase 5](#fase-5--ensaio-do-renderer) e PTYs nativos. IME, extmarks, autocomplete, retorno de foco, resize e mouse foram exercitados. | A diferença de versão não explicou os sintomas ensaiados. A matriz de terminal gráfico foi Foot com Fcitx. |

#### Correções do worker

O worker com listener HTTP passou a despachar o RPC pelo mesmo roteador
que recebe os attaches. Dessa forma, permissões pendentes e operações
ativas pertencem ao mesmo grafo de serviços. O contexto de operador
local continua restrito à entrada em processo e o listener mantém sua
autenticação. A preparação do slash legado passou a usar o mesmo mapa
de Locations que o executor V2 na composição das rotas.

A [fixture integrada](../../../tests/tui_harmonization_phase6.py) exige
HTTP 204 da resposta à permissão pela segunda TUI no cenário do worker
e exige resposta final do provedor para o slash. Na build de
desenvolvimento com Bun 1.4.2, o peer confirmou a permissão via HTTP,
o slash completou e as três TUIs saíram com código 0. O resultado está
em `/tmp/positronic-plan29-fehdhqn3/result.json`. Em um PTY com o worker
sem listener, o comando também completou e gravou a resposta do
assistente no banco descartável em `/tmp/phase6-worker-slash-8b7u3yz3/`.
O percurso por attach ao servidor dedicado também passou, com resultado
em `/tmp/positronic-plan29-g5gftddy/result.json`.

Passaram 44 testes de eventos, listener, autenticação, slash e
worker, o typecheck de `packages/opencode` e a verificação dos
28 patches do catálogo. O ensaio usou uma build de desenvolvimento
em HOME descartável. A instalação operacional ficou fora do ensaio.

#### Revisão posterior do código

A revisão do delta desde `bb521f82a1` encontrou dois casos adicionais na
rota de sessão. Formulários de permissão e perguntas agora são recriados
quando a primeira solicitação pendente muda, evitando carregar respostas
ou um estágio de confirmação para outra solicitação. Undo e redo consultam
o histórico completo quando a janela montada não contém o limite de
reversão ou a mensagem anterior. Se o limite não existir no histórico,
a operação informa a falha e preserva o estado.

No checkout com Bun 1.4.2, passaram o typecheck da TUI, 33 testes
direcionados de sincronização, abas, histórico e persistência, e a
verificação dos 28 patches. A fixture da Fase 1 também percorreu undo e
redo com 128 mensagens V2 e o limite fora da janela visível, além dos
cenários de interrupção e envio já existentes. A troca de formulários foi
verificada pela identidade de montagem no código e pelo typecheck; não há
uma fixture dedicada para duas solicitações consecutivas nesse percurso.
