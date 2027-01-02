# Planos do Positronic

A [ADR 0057](../decisions/0057-native-agent-runtime.md) estabelece execução nativa como direção do agente; MCPs gerenciados e Percival continuam em Docker. A [ADR 0001](../decisions/0001-fork-strategy.md) rege a incorporação seletiva de mudanças OpenCode. Resultados em checkout, fixture e release instalada têm escopos distintos; identifique a implantação antes de operá-la.

## Trabalho ativo

| Plano | Escopo e estado |
|---|---|
| [5 — F6 catálogo e gestão MCP](05-POSITRONIC_F6_0_EXECUTION_PLAN.md) | Catálogo local pinado e gestão MCP. Releitura em 2026-12-26: índice em `e485319` ainda sem entrada elegível; Discover segue placeholder. |
| [6 — Skill Docker/MCP](06-POSITRONIC_CAPABILITY_MCP_DOCKER_WORKFLOW_SKILL_PLAN.md) | Fonte e asset já alinhados. Releitura em 2026-12-26: faltam `mcp-readiness`, a seção de índice e a atualização do HOME pelo Workshop. |
| [34 — Refatoração da compactação manual V2](34-POSITRONIC_V2_COMPACTION_REFACTOR_PLAN.md) | Teto de saída, formatos de resumo e recuperação do rascunho truncado. Etapas 0 e 1 concluídas no checkout. |
| [35 — Continuação após timeout de ferramenta no V2](35-POSITRONIC_V2_TOOL_TIMEOUT_EXECUTION_PLAN.md) | Continuação da tarefa, reconciliação de efeitos incertos e prazos por operação. Execução pendente. |

A numeração expressa precedência recomendada quando há dependência; trabalho independente pode avançar. O escopo e as dependências efetivas estão em cada plano. A existência de uma build ou instalador não prova qualificação geral ou estado de um deployment.

## Tarefas recorrentes

| Tarefa | Quando executar |
| --- | --- |
| [Publicar uma release nativa](recurring-tasks/PUBLICAR_RELEASE_NATIVA.md) | A cada versão pública depois do Plano 26. Repete a matriz no commit escolhido, a qualificação por alvo, a publicação imutável e a documentação. O instalador permanece o do Plano 26. |

## Planos da avaliação OpenCode

O relatório de 25 de novembro registra a avaliação que deu origem aos Planos 15–20. A coluna de número anterior permite localizar as decisões da avaliação. O quadro distingue o que os produtores entregaram no checkout e as verificações que ainda condicionam a integração com a TUI. [Avaliação de 25 de novembro](../reports/POSITRONIC_OPENCODE_FEATURE_EVALUATION_2026-11-25.md)

| Plano atual | Número anterior | Estado e dependência para a TUI |
| --- | --- | --- |

### Planos da TUI

Os Planos 20, 21, 22, 23, 24, 29 e 30 estão arquivados em [closed/](closed/).

### Ordem de execução e integração

Executar um plano por vez e, dentro dele, uma fase por vez. Os números identificam os planos e preservam as referências existentes. A ordem de execução da TUI é:

1. **Plano 20.** Registrar a baseline, resolver Solid e OpenTUI, adaptar a TUI, verificar a paridade no checkout e qualificar a candidata nativa.
2. **Plano 21.** Concluído no checkout e arquivado. A fixture do compositor observa o `POST` com anexo, menção e colagem expandida.
3. **Planos 22, 23 e 24.** Concluídos no checkout e arquivados.
4. **Plano 29.** Reusar a qualificação dos Planos 20–24, corrigir os fluxos de execução e reconexão, estabilizar histórico e compositor e então ensaiar o renderer e qualificar a candidata. Arquivado em 2026-12-13.

### Contratos e verificações em comum

- Usar `opencode serve` como autoridade e identificar o runner de cada operação testada. O compositor normal já usa o V2. Shell interativo, comandos slash do servidor e interrupção na rota atual usam APIs legadas. O sync combina a leitura e os eventos dos dois caminhos.
- Preservar a origem das entradas na admissão, na promoção do inbox e na autorização de ferramentas. O Plano 15 define os recibos de agenda e vincula ocorrências a entradas de sessão. O Plano 16 controla a decisão e o orçamento do goal. O Plano 17 supervisiona o processo e registra seu resultado. O Plano 18 vincula a ocorrência de comando fixo à aprovação e ao processo. O Plano 19 mantém o vínculo entre sessões e a entrega ao pai. A TUI consulta cada fonte pela identidade emitida pelo servidor.
- Distinguir intenção registrada, admissão ou lançamento, término da operação e entrega do resultado. Reconciliar pela identidade original após resposta perdida. A mesma identidade com payload diferente é conflito. Efeitos de resultado incerto ficam disponíveis para revisão e exigem uma base explícita para qualquer nova execução.
- Seguir a [ADR 0001](../decisions/0001-fork-strategy.md) na incorporação por SHA. Registrar origem, ensaio isolado e adaptação. Para fontes incorporadas, regenerar e verificar o catálogo e associar a ADR da família. Preservar identidade Effect e domínio do lockfile.
- Usar Bun 1.4.2. Rodar testes e `bun typecheck` dos packages afetados a partir dos diretórios respectivos. Rodar a verificação de arquitetura quando o delta afetar fontes incorporadas, catálogo ou fronteiras. Após mudança pública de Protocol ou Server HttpApi, executar `bun run generate` em `packages/client`. Regenerar o SDK JS pelo `./packages/sdk/js/script/build.ts` quando mudar o contrato consumido por esse SDK. A TUI também usa `api.request` para o grupo Positronic, com adaptadores que precisam acompanhar o contrato entregue.
- Usar fixtures isoladas e efeitos observáveis inofensivos para testar falhas, retries e concorrência. Registrar o que foi comprovado no checkout, em fixture e, quando a instalação estiver no escopo, na release nativa identificada. Aplicar o procedimento do AGENTS.md para substituir uma release e reabrir a TUI nos fluxos afetados.
- Nos planos, os estados e nomes de interfaces ainda em desenho descrevem comportamento esperado. Fechar seus schemas e ADRs no plano que possui o contrato, mantendo compatibilidade com dados existentes.

## Encerramentos e limites

- [Plano 31 — Instalador guiado](closed/31-POSITRONIC_INSTALLER_UX_EXECUTION_PLAN.md): fechado em 2026-12-26 com a tag imutável `v0.1.3`. A tela única, o texto em português e inglês e o comando de abertura estão nessa release. A instalação guiada numa conta Linux, o primeiro turno da TUI, lingering após reinício, o download direto do pacote e o upgrade guiado a partir da `0.1.2` continuam em aberto.
- [Plano 30 — Compactação, permissões e inicialização da TUI](closed/30-POSITRONIC_ISSUES_0049_0052_PLAN.md): fechado em 2026-12-26 no checkout. A fixture cobriu a contenção da 0049, a compactação manual V2, o timeout e o 404 da 0050, a reconexão com um segundo pedido ainda válido, a Home da 0051 e o orçamento da 0052. Não houve candidata nativa.
- [Plano 27 — Experiência de instalação e primeiro uso](closed/27-POSITRONIC_INSTALLATION_UX_PLAN.md): fechado em 2026-12-26. O ensaio guiado da `v0.1.2` publicada, via SSH numa conta Ubuntu 24.04.5 descartável, aceitou os padrões, gravou `~/.positronic` e `~/Projects`, e abriu a TUI com `positronic` num login novo. macOS e Windows foram concluídos por decisão do operador. A revisão seguinte está no Plano 31.
- [Plano 26 — Instalação nativa](closed/26-POSITRONIC_NATIVE_INSTALLATION_EXECUTION_PLAN.md): critérios marcados em 2026-12-26 na `v0.1.2` publicada. Instalação guiada e manual, recusas, `deployment.lock` após recuperação e mensagens no Linux. macOS, Windows e a página `/ptbr` foram fechados por decisão do operador.
- [Plano 21 — Correções de uso diário da TUI](closed/21-POSITRONIC_TUI_IMPROVEMENTS_PLAN.md): fases 1 a 9 concluídas no checkout. Em 2026-12-26 a fixture do compositor leu o `POST /api/session/:id/prompt` com anexo, menção e o texto colado expandido; um marcador editado sai do envio. A release instalada e duas TUIs reais continuam fora do plano.
- [Plano 19 — Subagentes V2](closed/19-POSITRONIC_V2_BACKGROUND_SUBAGENTS_PLAN.md): etapas 1 a 7 concluídas no checkout. O piloto de 2026-12-26 usa um `opencode serve` com provider controlado: o pai chama `task`, observa o handle com `task_wait` e cancela outra filha pela rota da sessão. A operação geral na TUI continua fora deste plano.
- [Plano 18 — Comandos fixos agendados](closed/18-POSITRONIC_SCHEDULE_FIXED_SHELL_PLAN.md): etapas 1 a 7 concluídas no checkout. O desligamento do `opencode serve` chama `ShellSupervisor.stop` pelo escopo do listener. A prova de 2026-12-26 usa dois processos no mesmo `POSITRONIC_HOME`: o filho morre, o recibo fica `cancelled`/`shutdown` ou `uncertain`, e o segundo processo não cria outro recibo.
- [Plano 15 — Agenda e destinos V2](closed/15-POSITRONIC_SCHEDULE_V2_TARGETS_PLAN.md): fases 1 a 6 concluídas no checkout. A sessão escolhida é o pai de uma filha por ocorrência. A matriz de restart foi provada em 2026-12-26 com um segundo `opencode serve` sobre estado durável.
- [Plano 22 — Histórico agrupado](closed/22-POSITRONIC_TUI_GROUPED_HISTORY_PLAN.md): fases 1 a 5 concluídas no checkout em 2026-11-27. A preferência `grouped_history` permanece optante. A leitura V2 que respondia 500 naquela revisão foi tratada depois, no Plano 29.
- [Plano 23 — Painel de atividades](closed/23-POSITRONIC_TUI_ACTIVITY_PANEL_PLAN.md): fases 1 a 4 concluídas no checkout. A consulta de runs por sessão e o escopo de projeto do painel ficaram como atalho para o Workshop. A admissão viva de inbox e a filha de delegação ao vivo seguem nos limites registrados no plano.
- [Plano 24 — Abas de sessão](closed/24-POSITRONIC_TUI_SESSION_TABS_PLAN.md): fases 1 a 5 concluídas no checkout. A preferência fica desligada por padrão e o piloto não descarta transcrição além do ciclo de vida da TUI.
- [Plano 28 — Recuperação de armazenamento](closed/28-POSITRONIC_STORAGE_RECLAMATION_PLAN.md): executado em 2026-12-10. 143 candidatos removidos em 7 tiers sob `~/.local/state/positronic*` e `~/.local/share/positronic*`: 513,7 GB aparentes e 112,7 GB reais liberados. O conjunto protegido permaneceu intacto. A retenção preventiva da seção 8 não foi implementada.
- [Plano 20 — Migração para OpenTUI 0.9.9](closed/20-POSITRONIC_OPENTUI_UPGRADE_PLAN.md): fases 1 a 5 concluídas no checkout. OpenTUI 0.9.9 com Solid 1.9.16 e patch local, TUI adaptada, paridade verificada, candidata nativa e imagem OCI qualificadas em fontes limpas. A imagem não foi instalada nem publicada.
- [Plano 16 — Continuação de goals](closed/16-POSITRONIC_V2_GOAL_CONTINUATION_PLAN.md): etapas 1 a 8 concluídas no checkout. Revisão optante e contabilidade no V2, com leitura de estado no Goal Workshop. A integração do Plano 19 adia a revisão enquanto uma delegação ocupa o slot do pai.
- [Plano 17 — Shell após a espera interativa](closed/17-POSITRONIC_V2_BACKGROUND_SHELL_PLAN.md): fases 1 a 7 concluídas no checkout. Supervisor, recibo durável e ferramentas da sessão dona implementados e verificados em fixtures. A TUI ainda precisa de operações de servidor próprias para observar e cancelar.
- [Plano 25 — Revisão de código da primeira versão](closed/25-POSITRONIC_FIRST_RELEASE_CODE_REVIEW_PLAN.md): concluído em 2026-11-29. Achados `FR-0002` a `FR-0024` corrigidos no checkout; `FR-0001` não se reproduziu. A release instalada não foi substituída.
- [Plano 29 — Harmonização da TUI com o OpenCode](closed/29-POSITRONIC_TUI_HARMONIZATION_PLAN.md): fases 0 a 6 concluídas em 2026-12-13. Checkout, candidata nativa e retorno qualificados em fixtures. A qualificação do worker inclui slash de servidor e resposta de permissão por attach. [Registro da Fase 6](closed/29-POSITRONIC_TUI_HARMONIZATION_PLAN.md#fase-6--qualificação-em-2026-12-13)
- [Plano 32 — Compactação manual V2: integridade e feedback](closed/32-POSITRONIC_V2_MANUAL_COMPACTION_UX_PLAN.md): validou o resumo, registrou o ciclo da operação separadamente da fronteira e exibiu seu desfecho na TUI, com reconciliação pelo ID da intenção.
- Os candidatos a [instruções persistentes](deprecated/15-POSITRONIC_PLUGIN_SESSION_INSTRUCTIONS_PLAN.md), [negociação MCP](deprecated/17-POSITRONIC_MCP_PROTOCOL_NEGOTIATION_PLAN.md), [eventos MCP push](deprecated/18-POSITRONIC_MCP_PUSH_EVENTS_PLAN.md), [ações agendadas em Code Mode](deprecated/23-POSITRONIC_SCHEDULE_CODE_MODE_PLAN.md) e [compactação antecipada](deprecated/24-POSITRONIC_V2_BACKGROUND_COMPACTION_PLAN.md) foram encerrados por decisão em 2026-11-25. Os arquivos em `deprecated/` mantêm os números históricos da avaliação. Use o título e o diretório para distinguir referências antigas dos planos atuais.
- [Plano 14 — Organização do repositório](closed/14-POSITRONIC_REPOSITORY_ORGANIZATION_PLAN.md): concluído em 2026-11-25 no checkout. A triagem e o mapa de consumidores permanecem como referência; decisões de suporte, traduções, publicação e remoções adiadas estão registradas no plano. O arquivo está arquivado em closed.
- [Plano 13 — issues 0029 e 0048](closed/13-POSITRONIC_ISSUES_0029_0048_REGISTRY_AND_PASTE_PLAN.md#registro-de-execução): encerrado por Bill em 2026-11-25, junto com as issues. O diagnóstico e a recuperação do registry e os fluxos de colagem têm evidência no registro. A limitação de renderização de mensagens históricas sem `time.completed` foi aceita; não é declarada corrigida ou qualificada. A release nativa e os resultados da TUI são identificados nesse registro.
- [Planos 1](closed/01-POSITRONIC_ISSUES_0037_0040_STABILIZATION_PLAN.md), [2](closed/02-POSITRONIC_ISSUE_0037_MEMORY_REMEDIATION_PLAN.md), [3](closed/03-POSITRONIC_NATIVE_RUNTIME_REFACTOR_PLAN.md), [4](closed/04-POSITRONIC_F5_0_EXECUTION_PLAN.md) e [8](closed/08-POSITRONIC_NATIVE_MEMORY_REFACTOR_PLAN.md): encerrados administrativamente em 2026-11-24 por Bill. Preservam lacunas de estabilização, memória, qualificação nativa, distribuição e IaC; encerramento não comprova conclusão técnica. A issue 0037 e seus limites são identificados no Plano 2. A integração nativa e a continuidade da ponte, relevantes aos Planos 5 e 6, devem usar essas evidências sem presumir qualificação geral.
- [Plano 10 — Agent Stats](closed/10-POSITRONIC_AGENT_STATS_TUI_PLAN.md): encerrado administrativamente em 2026-11-24; uso prolongado e custo permanecem sem qualificação conclusiva.
- [Plano 11 — issues 0043 e 0044](closed/11-POSITRONIC_ISSUE_0043_TOOL_TURN_AND_SESSION_LIST_PLAN.md) e [Plano 12 — issues 0045–0047](closed/12-POSITRONIC_ISSUES_0045_0047_SESSION_LIST_STREAM_AND_MCP_PLAN.md): encerrados com evidência no checkout, fixture e release nativa identificada nos registros. O Plano 12 preserva limites do compositor e do heartbeat.
- [Plano 7 — issue 0041](closed/07-POSITRONIC_ISSUE_0041_NATIVE_TUI_CHAT_PLAN.md) e [Plano 9 — issue 0042](closed/09-POSITRONIC_ISSUE_0042_NATIVE_TUI_FIRST_TURN_PLAN.md): encerrados com resultados e limites próprios registrados.

## Arquivo e operação

- [closed/](closed/) reúne planos concluídos ou encerrados no escopo documentado. [deprecated/](deprecated/) reúne planos substituídos ou descartados por decisão.
- [Runbook P6](../../../docs/legacy/docker-p6-recovery.md): recuperação de instalação Docker P6 quando aplicável. Para escolher procedimentos, identifique primeiro a instalação e use o [índice de operação](../README.md#operar-e-recuperar).
- [Planos e evidências em `docs/` da raiz](../../../docs/): registros adicionais, incluindo Stage-2 e a migração OCI de 2026-11-05.

## Princípio de execução

Bill é o único responsável pelas decisões. Uma instrução explícita autoriza seu escopo sem aceite adicional por etapa. Registre resultados e limitações no plano ativo, reusando evidência válida e executando checks proporcionais. Preserve dados, credenciais, ownership e recuperação; instalação, publicação e mutações operacionais exigem autorização no seu escopo.
