# Avaliação de melhorias do OpenCode para o Positronic

**25 de novembro de 2026.** Comparação com o checkout `main` do Positronic
no commit `d79222fcce54a297f7d0c452b8ec8604cb4a50c1`. A base incorporada é
`3dd1b3053979971d8eb03ef37b29de07b892d95c`, conforme o
[manifesto do fork](../../upstream/patches.json). A análise cobre as mudanças
selecionadas nas cinco releases e separa os componentes de automação que
podem ser adotados de forma independente. As conclusões vêm da leitura de
código e de documentação. A execução e o consumo de recursos das mudanças
upstream ainda precisam de medição em fixture. [Estratégia de incorporação seletiva](../decisions/0001-fork-strategy.md)

A [avaliação complementar da TUI](#avaliação-comparativa-da-tui) usa a
release estável OpenCode v2.4.1 e prioriza melhorias de interação que cabem
na TUI do Positronic. O Plano 21 detalha a implementação e as verificações.
As recomendações comparativas registram a análise da época. Os candidatos
selecionados, os arquivados e a ordem vigente estão no índice de planos.
[Plano 20 — TUI](../plans/closed/21-POSITRONIC_TUI_IMPROVEMENTS_PLAN.md) ·
[Índice de planos](../plans/README.md#implementações-planejadas-a-partir-da-avaliação-opencode)

## Como ler as notas

- **Inovação.** Quanto o comportamento acrescenta ao Positronic. **1** é
  equivalente ao que já existe, **3** muda um fluxo conhecido e **5** abre uma
  classe de uso nova para o produto.
- **Contexto.** Valor para um agente operacional Linux, persistente, com
  servidor nativo, TUI e MCPs gerenciados em Docker. **1** é periférico, **3**
  vale para usos específicos e **5** atende diretamente à proposta do produto.
- **Adaptabilidade.** Mede **dificuldade**. **1** é adaptação direta, **3**
  exige integrar contratos de alguns componentes e **5** exige trabalho
  transversal em execução, persistência ou recuperação.
- **Custo.** Tokens de entrada e saída do agente que implementaria o recorte
  proposto, incluindo leitura, projeto, código, revisão, verificações
  focadas, documentação e atualização do catálogo quando aplicável. A escala
  é **1** até 30 mil, **2** acima de 30 até 75 mil, **3** acima de 75 até 150
  mil, **4** acima de 150 até 300 mil e **5** acima de 300 mil. As faixas são
  estimativas de ordem de grandeza. Excluem o consumo do produto em operação
  e o trabalho de distribuição e implantação. Há componentes compartilhados entre
  itens, especialmente jobs, inbox e automações, então somar as faixas
  superestima o trabalho em comum.

| Release e melhoria | Inovação | Contexto | Adaptabilidade (dificuldade) | Custo | Tokens estimados | Recomendação |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| v2.4.0 · agenda e destinos de prompt | 2 | 5 | 2 | 2 | 35–65 mil | Manter `/schedule`. Aproveitar somente o destino adicional que tiver demanda. |
| v2.4.0 · eventos MCP push | 5 | 5 | 5 | 5 | 330–520 mil | Pilotar com um produtor real após validar a negociação. |
| v2.4.0 · negociação do protocolo MCP | 2 | 4 | 3 | 3 | 90–140 mil | Validar primeiro com um servidor optante e um legado. |
| v2.4.0 · ações em Code Mode | 3 | 3 | 4 | 4 | 175–270 mil | Adiar o executor genérico. |
| v2.4.0 · comandos fixos de shell agendados | 2 | 3 | 4 | 4 | 165–250 mil | Adiar até haver demanda de operação sem chamada ao modelo. |
| v2.3.0 · subagentes sempre em segundo plano | 3 | 4 | 5 | 5 | 330–500 mil | Projetar primeiro a delegação V2 e validar em modo optante. |
| v2.2.0 · instruções de sessão persistentes em plugins | 4 | 5 | 4 | 4 | 160–240 mil | Primeiro candidato a um porte de produto. |
| v2.3.1 · compactação antecipada em segundo plano | 4 | 4 | 4 | 4 | 180–280 mil | Medir em V2 antes de decidir o padrão. |
| v2.3.1 · shell continua após o timeout interativo | 3 | 4 | 4 | 4 | 190–290 mil | Separar espera interativa de limite de execução em um piloto V2. |
| v2.2.1 · `/goal` com revisão e continuação automática | 4 | 5 | 5 | 5 | 320–480 mil | Evoluir o goal existente com orçamento e prioridade para entrada humana. |

## v2.4.0 — Automações e eventos MCP

### Agenda e destinos de prompt

**OpenCode.** Agendamento optante de prompts apareceu na v2.2.1. Na v2.3.1,
o upstream passou a oferecer `/automation` experimental com horário único,
intervalo, cron e push MCP. Uma ação de prompt pode atingir a sessão
criadora, outra sessão do projeto ou uma nova sessão filha. Na v2.4.0, a
configuração de automações passou ao nível superior e a capacidade ficou
ativa por padrão. [v2.2.1](https://github.com/anomalyco/opencode/releases/tag/v2.2.1) · [v2.3.1](https://github.com/anomalyco/opencode/releases/tag/v2.3.1) · [v2.4.0](https://github.com/anomalyco/opencode/releases/tag/v2.4.0) · [Automações `62d06fab2233`](https://github.com/anomalyco/opencode/commit/62d06fab2233855cc32d7c304f638fd6ea8e301f) · [Configuração `cb82da7cde6f`](https://github.com/anomalyco/opencode/commit/cb82da7cde6fc2bdbae0411da567627b857ce22a)

**Positronic.** O `/schedule` já tem execução única, intervalo, cron,
definições Markdown, histórico SQLite e uma sessão alvo explícita. O adapter
em `opencode serve` implementa `wake_session` via `SessionPrompt.promptIfIdle`
do legado, com ID de entrega por execução, permissões vinculadas à revisão
da definição e marcação `uncertain` após interrupção de uma execução em
andamento. `run_skill` e `notify_only` aparecem no tipo, mas o adapter atual
os pula. [Schema](../../../packages/positronic-schedule/src/schema.ts) · [Dispatcher no servidor](../../../packages/opencode/src/schedule/runtime.ts) · [ADR 0020](../decisions/0020-schedule-run-authorization.md)

**Avaliação.** Horários e recorrência já têm cobertura. O ganho é pequeno
mesmo quando o caso de uso é central. A faixa cobre expor um destino novo
na agenda existente e verificar escopo, revisão e recibo. Uma migração do
dispatcher para o inbox V2 é trabalho maior e serve de fundação para o
piloto de eventos abaixo. Preservar Markdown, histórico e a política de
reconciliação do Positronic evita uma migração das agendas para o schema
upstream.

### Eventos MCP push

**OpenCode.** A v2.3.0 introduziu suporte experimental. A v2.4.0 implementa
o push da beta SEP-3415 para conexões que negociam a revisão `2026-07-28` e
anunciam a extensão. Valida argumentos e payloads, usa heartbeat, reconecta
com espera progressiva e retoma a partir de cursor quando disponível. Um
evento grande demais para a ação de prompt é pulado com avanço de cursor.
O PR também deixa explícito que uma lacuna irrecuperável no replay permite
seguir com eventos novos. [v2.3.0](https://github.com/anomalyco/opencode/releases/tag/v2.3.0) · [Beta SEP-3415](https://modelcontextprotocol.io/seps/3415-events-extension) · [PR #65271](https://github.com/anomalyco/opencode/pull/65271) · [Implementação `1645a8aa5ad2`](https://github.com/anomalyco/opencode/commit/1645a8aa5ad2d29783ba8defac2905f6f3046e71) · [Payloads grandes `562e55a04891`](https://github.com/anomalyco/opencode/commit/562e55a048915fd2f878ad00ccff6d2f89ff091f)

**Positronic.** O cliente registra notificações de log e de mudanças de
ferramentas. O broker atribui execuções por Location e compartilha o
container global entre holders. Não encontrei assinaturas SEP-3415 nem um
gatilho de agenda por evento. Compartilhar o container global evita a
duplicação de containers, mas cada holder pode abrir sua própria conexão
stdio. O broker por si só não define quem consome um evento para cada
automação. [Cliente MCP](../../../packages/opencode/src/mcp/index.ts) · [Execuções e holders](../../../packages/positronic-mcp-docker/src/execution.ts) · [ADR 0046](../decisions/0046-mcp-execution-ownership.md)

**Avaliação.** Reagir a sinais externos sem polling é a maior novidade para
o agente residente. A faixa cobre um servidor compatível e uma ação de
prompt em sessão V2, com autorização por projeto, identidade de entrega
estável, cursor e recibo duráveis. A carga do evento deve entrar como dado
externo. As verificações decisivas são desconexão, eventos repetidos ou
grandes, desativação durante a assinatura, isolamento entre projetos e
queda entre admissão durável e gravação do recibo. A política deve distinguir
a deduplicação da entrega de um prompt da confirmação de efeitos externos.
O handshake e um produtor com eventos úteis são pré-requisitos do piloto.

### Negociação do protocolo MCP

**OpenCode.** `auto` passa a sondar o protocolo novo antes do handshake
legado. `legacy` permite fixar um servidor na versão anterior. O upstream
pode abrir novamente o transporte quando um servidor não tolera a sonda.
[PR #65282](https://github.com/anomalyco/opencode/pull/65282) · [Origem `bda12b51d7f3`](https://github.com/anomalyco/opencode/commit/bda12b51d7f32c5876f6d79366feb9b6637f5eb9)

**Positronic e avaliação.** O cliente usa SDK MCP `1.32.1` com patch local
e tem sua própria sequência de handshake, descoberta e identificação de
falha no stdio gerenciado. O recorte é negociar por servidor optante e
comparar com um legado, cobrindo stdio e HTTP onde aplicáveis. A sonda e a
recuperação devem preservar os holders, o mesmo container quando saudável
e os limites de reconexão do broker. Medir latência de prontidão e contagem
de processos antes de considerar `auto` como padrão. [Pin e patch](../../../package.json) · [Transporte gerenciado](../../../packages/opencode/src/mcp/managed-stdio.ts) · [Plano 5](../plans/05-POSITRONIC_F6_0_EXECUTION_PLAN.md)

### Ações em Code Mode

**OpenCode.** Uma automação pode avaliar dados e manter estado sem chamar
um modelo, depois decidir se envia um prompt. A v2.4.0 amplia o acesso a
extensões e ferramentas de acordo com a configuração do Code Mode. O PR
que ampliou o executor mantém prazo e limite de saída. [PR #64160](https://github.com/anomalyco/opencode/pull/64160) · [Extensões `1f926188acfb`](https://github.com/anomalyco/opencode/commit/1f926188acfbb493f34424667e9b87d1f419c539)

**Positronic e avaliação.** Há Code Mode experimental no registry legado. O
dispatcher de agenda não executa scripts e o catálogo de ferramentas V2
ainda lista Code Mode como pendência. Filtros sem modelo têm valor para
reduzir chamadas e ruído, mas um executor genérico acrescenta contratos de
estado, permissões, rede, prazo e cancelamento. A faixa assume uma ação
restrita para filtrar eventos ou fazer verificações em ambiente controlado,
com um conjunto pequeno de ferramentas e sem paridade integral com o Code
Mode upstream. Para o primeiro produtor MCP, usar um filtro tipado já
resolveria essa necessidade com menos superfícies. [Registry legado](../../../packages/opencode/src/tool/registry.ts) · [Ferramentas V2](../../../packages/core/src/tool/builtins.ts)

### Comandos fixos de shell agendados

**OpenCode.** A criação autoriza o comando armazenado. Cada execução usa a
Location registrada, roda sem chamar o modelo e registra a saída limitada e
o código de saída. A implementação admite sobreposição e o PR inicial
descreve execuções sem timeout. [PR #65186](https://github.com/anomalyco/opencode/pull/65186) · [Origem `b7f0b90dc03c`](https://github.com/anomalyco/opencode/commit/b7f0b90dc03cd2c1ecc594c8160b91027d916a33) · [Ajustes de autorização e Location](https://github.com/anomalyco/opencode/pull/65217)

**Positronic e avaliação.** O shell já pode ser uma ferramenta dentro de um
turno agendado, sob a política efetiva; falta a ação que executa o comando
diretamente. O ganho seria custo zero de modelo para tarefas como gerar um
relatório determinístico. A faixa cobre comando e diretório vinculados à
revisão aprovada, verificação de revogação, prazo máximo, execução única por
agenda, cancelamento e recibo auditável. Comandos nativos têm a autoridade
do usuário do serviço, inclusive acesso ao Engine se esse usuário o tiver.
O registro de um comando com resultado incerto deve usar o mesmo contrato de
reconciliação das agendas. [Autorização do dispatcher](../../../packages/opencode/src/schedule/authorization-context.ts) · [ADR 0020](../decisions/0020-schedule-run-authorization.md) · [ADR 0055](../decisions/0055-trusted-host-docker-access.md)

## v2.3.0 — Subagentes sempre em segundo plano

**OpenCode.** A ferramenta devolve o ID da sessão filha logo no início. O
pai recebe um relatório sempre que a filha fica ociosa, inclusive quando
ainda há trabalho pendente, e interromper o pai deixa as filhas rodando.
Há cancelamento por filha. A v2.3.1 corrigiu a classificação do relatório
quando a saída citava o texto usado para sinalizar trabalho em andamento.
[v2.3.0](https://github.com/anomalyco/opencode/releases/tag/v2.3.0) · [Mudança `66e2fb94b148`](https://github.com/anomalyco/opencode/commit/66e2fb94b1481bae3884df36e590cb2f3edef86b) · [Correção `46b7916ab7b5`](https://github.com/anomalyco/opencode/commit/46b7916ab7b5820e97dfb7b8bfe7a6ed94962b50)

**Positronic.** `task` no fluxo legado espera por padrão; com `background`
e a flag `OPENCODE_EXPERIMENTAL_BACKGROUND_SUBAGENTS` pode retornar cedo e
enviar um resultado sintético ao pai. A delegação atual deriva permissões
da sessão pai e limita profundidade. O catálogo V2 ainda lista `task` como
pendência. [Implementação de `task`](../../../packages/opencode/src/tool/task.ts) · [Permissões delegadas](../../../packages/opencode/src/agent/subagent-permissions.ts) · [Ferramentas V2](../../../packages/core/src/tool/builtins.ts)

**Avaliação.** O ganho é continuar trabalho independente sem perder o
resultado. A dificuldade está em entregar relatórios de modo durável e
preservar a semântica de trabalho dependente. A faixa cobre o primeiro
fluxo V2 com ligação pai–filha, vínculo de autorização, entrega via inbox,
distinção entre progresso e conclusão, limite de concorrência, cancelamento
visível e política de encerramento. Validar primeiro o modo optante com uma
filha, incluindo conclusão com o pai ocupado, interrupção, reinício sem
duplicar entrega e ausência de cascata de turns. A mudança de padrão fica
condicionada à evidência de que chamadas que precisam do resultado continuam
funcionando. [Execução V2](../../../packages/core/src/session/execution/local.ts) · [Coordenação por sessão](../../../packages/core/src/session/run-coordinator.ts)

## v2.2.0 — Instruções de sessão persistentes em plugins

**OpenCode.** `ctx.session.instructions.entry.put/list/remove` expõe a
plugins Effect e Promise as entradas por chave que o upstream já tinha no
core. Atualizações e remoções aparecem na próxima etapa, sobrevivem a
compactação e revert e dispensam uma mensagem sintética com novo turno.
A proposta preserva o prefixo estável de cache nas mudanças comuns.
[v2.2.0](https://github.com/anomalyco/opencode/releases/tag/v2.2.0) · [PR #56550](https://github.com/anomalyco/opencode/pull/56550) · [Origem `6c74e11e9579`](https://github.com/anomalyco/opencode/commit/6c74e11e957979879cb25f9031e60eb035a4cff9)

**Positronic.** O V2 já tem fontes tipadas de `SystemContext`, uma baseline
persistida por sessão e reconciliação de mudanças por `SessionContextEpoch`.
O host V2 e os contextos Effect/Promise deste checkout não têm a API de
instruções por sessão, nem encontrei o `InstructionEntry.Service` que o PR
pressupõe. O PR de exposição da API, sozinho, não entrega a capacidade no
fork. [System Context](../../../packages/core/src/system-context/index.ts) · [Context Epoch](../../../packages/core/src/session/context-epoch.ts) · [Host V2](../../../packages/core/src/plugin/host.ts) · [Contextos Effect](../../../packages/plugin/src/v2/effect/context.ts) e [Promise](../../../packages/plugin/src/v2/promise/context.ts)

**Avaliação.** É útil para persistir, por exemplo, a restrição operacional de
um projeto numa sessão longa sem gastar um turno só para atualizá-la. A faixa
cobre armazenamento por sessão, espaço de chaves por plugin, validação de
tamanho, revisão e remoção, integração com a montagem de histórico e as duas
interfaces de plugin. Usar o contrato de atualização incremental do V2 e
definir a autoridade do conteúdo de cada origem. A prova decisiva é observar
`put` e `remove` no request real após compactação, revert e reinício, com
isolamento entre sessões e sem `session_input` adicional nem chamada ao
modelo causada pela escrita. [Histórico V2](../../../packages/core/src/session/history.ts) · [ADR 0033](../decisions/0033-session-context.md)

## v2.3.1 — Compactação e timeout de shell

### Compactação antecipada em segundo plano

**OpenCode.** Antecipar a geração de um resumo passa a ser o padrão. A
sessão aplica o resumo se os pontos de corte ainda forem válidos.
`compaction.background: false` desativa o comportamento. Uma sumarização
especulativa descartada ainda consome tokens. [v2.3.1](https://github.com/anomalyco/opencode/releases/tag/v2.3.1) · [Pré-cálculo `edd88bd3fe57`](https://github.com/anomalyco/opencode/commit/edd88bd3fe5719d4c49cbeca266ae87efb565b01)

**Positronic e avaliação.** O runner V2 espera pelo resumo quando a
estimativa cruza o limite e também tem uma recuperação por overflow. É
possível antecipar parte dessa latência. A faixa cobre uma execução optante
V2 com no máximo um resumo pendente por sessão, validação da referência ao
histórico na aplicação, cancelamento e fallback atual se a referência ficar
obsoleta. Testar revert e nova entrada durante a sumarização, inclusive a
interação com a época de contexto. Medir latência até o primeiro token,
tokens de resumos descartados e pico de memória sob sessões concorrentes.
A Fase 15 registrou três janelas de uso normal acima do teto de 1.024 MiB
em fixture, o que torna o pico concorrente um critério de decisão. [Compactação V2](../../../packages/core/src/session/compaction.ts) · [Runner](../../../packages/core/src/session/runner/llm.ts) · [Plano 8, Fase 15](../plans/closed/08-POSITRONIC_NATIVE_MEMORY_REFACTOR_PLAN.md#fase-15--qualificação-integrada-da-tui-e-perfil-de-retenção)

### Shell continua após o timeout interativo

**OpenCode.** O comportamento experimental da v2.3.0 passa a valer em
todas as builds da v2.3.1. O processo que excede a espera em primeiro plano
continua como job e notifica a sessão quando concluir. `timeout: 0` em
primeiro plano usa o padrão de 120 s. Um job lançado explicitamente em
segundo plano com timeout ainda é encerrado no seu limite. [v2.3.0](https://github.com/anomalyco/opencode/releases/tag/v2.3.0) · [PR #63699](https://github.com/anomalyco/opencode/pull/63699) · [Origem `b80a3891a471`](https://github.com/anomalyco/opencode/commit/b80a3891a471f3e67ed35b4530a0a0ca1cadf194)

**Positronic e avaliação.** O shell legado encerra o processo ao estourar o
timeout. O `bash` V2 tem timeout padrão de 120 s, limite configurável até
10 min e devolve saída parcial; o próprio arquivo deixa em aberto a
observação durável de jobs e a entrega de conclusão. A faixa cobre um
piloto V2 para builds e testes longos, com espera interativa separada do
prazo máximo, ID para consultar ou cancelar, saída limitada e aviso à
sessão dona. Testar stop, shutdown, reconexão e corrida entre timeout e
saída natural. O processo deve manter a autorização original e a parada
do serviço deve ter uma política verificável de limpeza e reconciliação.
Isso é supervisão de processos. A autoridade do comando continua sendo a
do runtime nativo. [Shell legado](../../../packages/opencode/src/tool/shell.ts) · [Bash V2](../../../packages/core/src/tool/bash.ts) · [ADR 0057](../decisions/0057-native-agent-runtime.md)

## v2.2.1 — `/goal` com revisão e continuação automática

**OpenCode.** Um hook de ociosidade acompanha o objetivo na mesma execução.
Um revisor por modelo inspeciona o histórico e decide continuar, concluir,
pausar ou esperar quando aplicável. O trabalho pode continuar com uma
entrada sintética admitida pelo inbox. O plugin tem proteção contra
estagnação e pausa goals ativos de um processo anterior, inclusive com
checagem tardia para sessões fora do conjunto revisado na inicialização.
[v2.2.1](https://github.com/anomalyco/opencode/releases/tag/v2.2.1) · [PR #59437](https://github.com/anomalyco/opencode/pull/59437) · [Origem `8de03239754b`](https://github.com/anomalyco/opencode/commit/8de03239754b44d2c7f3ffd6b689020edef9f8b3)

**Positronic.** O `/goal` próprio já persiste um objetivo por sessão em
shards JSON, tem estados de pausa, bloqueio, limite e conclusão, guarda
orçamento e exige evidência estruturada. A TUI indica que retomar muda o
estado e requer um prompt para continuar. O legado já injeta contexto de
goal e contabiliza uso no processor. O runner V2 examinado não tem o hook
de ociosidade, nem as ligações de contexto e consumo do `Goal.Service`
usadas no legado. [Serviço de goals](../../../packages/positronic-goal/src/service.ts) · [TUI](../../../packages/tui/src/feature-plugins/positronic/goals/limits.tsx) · [Contexto legado](../../../packages/opencode/src/session/system.ts) · [Contabilização legada](../../../packages/opencode/src/session/processor.ts) · [ADR 0009](../decisions/0009-goals.md)

**Avaliação.** O avanço é o loop de revisão e continuação, sobretudo em
trabalhos longos que hoje pedem outro prompt manual. A faixa cobre
conectar o goal existente ao V2 e pilotar a continuação optante, com
orçamento incluindo as chamadas de revisão, limites de estagnação, pausa
ou edição concorrente e prioridade para `steer` e `queue` já admitidos.
O revisor pode sugerir o próximo passo ou apresentar evidências ao serviço
existente; a transição continua a exigir evidência estruturada. O loop
precisa respeitar o contrato atual de recuperação, em que `wake` drena
entradas duráveis e uma retomada pós-queda tem de ser definida
explicitamente. Verificar interrupção e reinício sem repetir efeitos de
ferramentas, além do custo da revisão com histórico longo. [Runner V2](../../../packages/core/src/session/runner/llm.ts) · [Admissão V2](../../../packages/core/src/session/admission.ts) · [Execução V2](../../../packages/core/src/session/execution/local.ts)

## Decisão de execução

Bill selecionou agenda V2, continuação de goals, shell V2, comandos fixos
agendados, subagentes V2 e melhorias da TUI, com a TUI após as outras
cinco implementações. O índice registra a sequência revisada e o vínculo
com os números da avaliação original. As propostas de instruções
persistentes, negociação MCP, eventos push, Code Mode agendado e
compactação antecipada foram arquivadas por decisão.
[Ordem de execução](../plans/README.md#ordem-de-execução-e-integração) ·
[Encerramentos](../plans/README.md#encerramentos-e-limites)

## Avaliação comparativa da TUI

**Recomendação.** O melhor ganho para o uso diário é um histórico que resume
ferramentas e raciocínio em blocos expansíveis. Para começar, há mudanças
menores no compositor e na rolagem, além de uma lacuna de permissões que
afeta quem acompanha uma sessão filha. Abas persistentes e um painel de
atividades têm valor para operações concorrentes, com dependências próprias.

**Base.** Positronic `52907e948d20ed40e2d688804578c731f747c737` e OpenCode
v2.4.1, `6f0514052a3c859894ad01bb14cc14dda1e44b96`, publicado em 23/11 e
primeiro no changelog oficial em 25/11. O atalho `releases/latest` do GitHub
aponta para a linha 1.x, pois a linha 2.x é publicada sem assumir esse
marcador. A comparação cobre o código da TUI de tela cheia e consulta as
notas filtradas por Terminal. Para o Positronic, a base é o checkout e seus
testes, sem observação da instalação em uso. [Changelog de Terminal](https://opencode.ai/changelog?area=terminal) · [Release v2.4.1](https://github.com/anomalyco/opencode/releases/tag/v2.4.1) · [Publicação da linha 2.x](https://github.com/anomalyco/opencode/pull/54903)

### O que aproveitar

As estimativas de esforço são qualitativas e consideram o recorte proposto
para a TUI do Positronic.

| Elemento | OpenCode v2.4.1 | Positronic atual | Decisão e esforço |
| --- | --- | --- | --- |
| **Histórico com atividades expansíveis** | O modo `low` resume cada sequência de ferramentas e raciocínio em uma linha expansível. Pedidos de permissão continuam visíveis quando o grupo está fechado. | O chat percorre as partes de cada mensagem. Há controles de raciocínio e de detalhes de ferramentas, com histórico legado e V2 reconciliado. | **Portar, médio.** Oferecer como modo opcional no piloto. Reutilizar os renderizadores atuais e preservar acesso a erros e diffs. [PR #63207](https://github.com/anomalyco/opencode/pull/63207) · [Grupos upstream](https://github.com/anomalyco/opencode/blob/6f0514052a3c859894ad01bb14cc14dda1e44b96/packages/tui/src/routes/session/group-view.tsx) · [Chat local](../../../packages/tui/src/routes/session/index.tsx) |
| **Rascunho, colagem e menções** | Ao voltar do histórico, restaura o rascunho e o modo de entrada. Desfazer recupera o conteúdo de uma colagem quando o marcador volta. Há correções de cópia de seleção e de posições com tabulações e caracteres largos. | Há expansão por marcador rastreado no envio e testes para exclusão, marcadores repetidos e caracteres largos. O histórico local retorna um prompt vazio ao voltar à posição atual. | **Portar em etapas, baixo a médio.** Começar pela restauração do rascunho. Separar desfazer/cópia e a normalização das menções. [Notas v2.3.0](https://opencode.ai/changelog/v2.3.0) · [PR #63989](https://github.com/anomalyco/opencode/pull/63989) · [Teste upstream de rascunho](https://github.com/anomalyco/opencode/blob/6f0514052a3c859894ad01bb14cc14dda1e44b96/packages/tui/test/prompt/history-composer.test.tsx) · [Histórico local](../../../packages/tui/src/prompt/history.tsx) |
| **Manter a posição de leitura ao enviar** | `session.submit_scroll: "keep"` conserva a posição de leitura no envio. | O fluxo padrão do chat chama `toBottom` no envio. Já há navegação entre mensagens e atalho para o fim. | **Portar, baixo.** Manter o salto ao fim como padrão e expor a preferência no cliente. [PR #61460](https://github.com/anomalyco/opencode/pull/61460) · [Chat local](../../../packages/tui/src/routes/session/index.tsx) |
| **Permissão na sessão filha** | O pedido da sessão em exibição aparece acima do compositor, inclusive quando essa sessão é filha. Na raiz, a TUI também agrega pedidos da família. | O chat da raiz agrega pedidos pelos membros encontrados. Ao abrir uma filha, a leitura da fila de permissões retorna vazia na tela, embora o sync já trate pedidos legados e V2. | **Portar, médio.** Mostrar o pedido da filha que está aberta, manter a origem visível na raiz e encaminhar a resposta ao pedido e à sessão corretos. [PR #64343](https://github.com/anomalyco/opencode/pull/64343) · [Chat local](../../../packages/tui/src/routes/session/index.tsx) · [Eventos e respostas locais](../../../packages/tui/src/context/sync.tsx) |
| **Navegação entre sessões** | Abas horizontais ou verticais mostram atividade, atenção e conclusão não lida. O seletor aceita ID exato de filha e o chat abre IDs encontrados em mensagens. | O seletor tem pesquisa por título, fixados e escopo de projeto. Já há navegação pai/filhas e indicador do projeto. | **Portar por partes.** ID exato no seletor primeiro, esforço baixo a médio. Abas em piloto posterior, esforço alto. Links inline ficam para uma etapa separada, pois o upstream usa hooks de Markdown do OpenTUI. [PR #62262](https://github.com/anomalyco/opencode/pull/62262) · [Abas e retenção upstream](https://github.com/anomalyco/opencode/blob/6f0514052a3c859894ad01bb14cc14dda1e44b96/packages/tui/src/context/session-tabs.tsx) · [Links upstream](https://github.com/anomalyco/opencode/blob/6f0514052a3c859894ad01bb14cc14dda1e44b96/packages/tui/src/ui/session-link.ts) · [Seletor local](../../../packages/tui/src/component/dialog-session-list.tsx) |
| **Painel de atividades e fila** | O rodapé abre a atividade em andamento, com abas para subagentes, shell e scripts quando aplicáveis. A tela também consulta a fila de prompts por sessão. | Há notificações, atalhos de subagentes e um rótulo `QUEUED` inferido da posição de mensagens em relação a uma resposta pendente. | **Adotar o padrão de interação nos planos de execução, médio na TUI.** Exibir estado confirmado pelo servidor, abrir o item certo e mostrar motivo de falha ou resultado incerto. [PR #64972](https://github.com/anomalyco/opencode/pull/64972) · [Painel upstream](https://github.com/anomalyco/opencode/blob/6f0514052a3c859894ad01bb14cc14dda1e44b96/packages/tui/src/routes/session/composer/tabs.ts) · [Notificações locais](../../../packages/tui/src/feature-plugins/system/notifications.ts) |
| **Diálogos e tema** | A v2.4.0 ativa o novo design por padrão. Diálogos de texto têm botão visível de envio. Listas têm rodapé mais compacto e indicação de seleção destrutiva no tom de erro. | Já há tema próprio, mudança entre claro e escuro, foco restaurado ao fechar diálogos e atalho de envio configurável. | **Adaptar os detalhes, baixo a médio.** Botão de envio, rodapé fixo e destaque de erro cabem nos componentes comuns. Manter as cores, os atalhos e os slots do Positronic. [PR #64944](https://github.com/anomalyco/opencode/pull/64944) · [PR #64983](https://github.com/anomalyco/opencode/pull/64983) · [PR #64936](https://github.com/anomalyco/opencode/pull/64936) · [Diálogo de prompt local](../../../packages/tui/src/ui/dialog-prompt.tsx) · [Tema local](../../../packages/tui/src/context/theme.tsx) |
| **Modelos configurados localmente** | A v2.4.1 mostra modelos de providers definidos em configuração, como Ollama, mesmo sem login via `/connect`. | A lista já vem do catálogo V2 da Location, com filtragem pela API suportada. Favoritos, agrupamento e sugestões do seletor usam um indicador baseado no inventário legado. | **Testar primeiro, baixo.** Exercitar `/models` com catálogo V2 válido e inventário legado vazio. Se houver perda de ações ou de acesso ao modelo, derivar a indicação do catálogo elegível da Location. [PR #65793](https://github.com/anomalyco/opencode/pull/65793) · [Seletor local](../../../packages/tui/src/component/dialog-model.tsx) · [Indicador local](../../../packages/tui/src/component/use-connected.tsx) · [ADR 0040](../decisions/0040-tui-capabilities.md) |

O Positronic já tem visualização de diffs com árvore, modos lado a lado e
unificado, e seleção de mudanças do Git ou do último turno. Também tem o
modo `--mini` na CLI e telas próprias para projetos, MCP, goals, agenda,
skills, Journal e estado do agente. O indicador de resposta não lida do `/btw` na v2.4.1
é do Desktop. Navegador integrado e pesquisa de mensagens do Desktop ficam
fora da recomendação para a TUI. O seletor experimental `/speed` depende
dos níveis de serviço anunciados pelo provider e fica para uma avaliação de
modelos quando houver demanda. [Diff local](../../../packages/tui/src/feature-plugins/system/diff-viewer.tsx) · [Modo mini local](../../../packages/opencode/src/cli/cmd/attach.ts) · [Rotas do Positronic](../../../packages/tui/src/feature-plugins/positronic/routes.tsx) · [Notas v2.3.0](https://opencode.ai/changelog/v2.3.0) · [Notas v2.4.1](https://github.com/anomalyco/opencode/releases/tag/v2.4.1)

### Ordem de adoção e verificações

1. **Compositor, rolagem e permissões.** São as primeiras entregas do plano
   de TUI, que começa após os demais planos selecionados. Para o compositor,
   verificar texto, anexos, menções, cursor e modo shell ao ir e voltar do histórico. O
   comportamento de desfazer deve restaurar a colagem apenas quando o
   marcador voltar. Para rolagem, testar envio em uma sessão existente,
   atualização do streaming e salto explícito para o fim. Para permissões,
   testar raiz, filha e neta, troca de sessão durante um pedido e resolução
   repetida em duas TUIs. A decisão continua vinculada ao pedido original
   no servidor. ID exato no seletor e ajustes de diálogo são recortes
   independentes. [Colagem qualificada no Plano 13](../plans/closed/13-POSITRONIC_ISSUES_0029_0048_REGISTRY_AND_PASTE_PLAN.md#registro-de-execução)
2. **Agrupamento de atividades.** Montar os grupos a partir das partes já
   reconciliadas no cliente. Manter âncoras da navegação e da rolagem, acesso
   a falhas e pedidos pendentes e exportação completa. Testar alternância
   de detalhe, streaming V2, histórico misto, paginação, renderização com
   terminal estreito e mensagens antigas sem `time.completed`, limitação
   já registrada. Medir custo de renderização e memória em transcrições
   longas antes de mudar o padrão. [Projeção e paginação da TUI](../decisions/0040-tui-capabilities.md) · [Medição anterior no Plano 8](../plans/closed/08-POSITRONIC_NATIVE_MEMORY_REFACTOR_PLAN.md#fase-15--qualificação-integrada-da-tui-e-perfil-de-retenção)
3. **Atividades ligadas aos contratos V2.** Provar navegação e estados em
   fixture. Usar a fila do inbox para marcar entradas admitidas e usar
   os contratos de shell e subagentes para consulta e cancelamento. O
   histórico de agenda mantém as ocorrências de comandos fixos. A Location
   e a sessão dona vêm do servidor. [Plano 15 — Agenda e inbox](../plans/closed/15-POSITRONIC_SCHEDULE_V2_TARGETS_PLAN.md) · [Plano 17 — Shell](../plans/closed/17-POSITRONIC_V2_BACKGROUND_SHELL_PLAN.md) · [Plano 18 — Comandos fixos](../plans/closed/18-POSITRONIC_SCHEDULE_FIXED_SHELL_PLAN.md) · [Plano 19 — Subagentes](../plans/closed/19-POSITRONIC_V2_BACKGROUND_SUBAGENTS_PLAN.md)
4. **Abas, após medir a retenção.** Pilotar com metadados leves e a
   transcrição completa da sessão em foco. Medir alternância, fechamento,
   reconexão, duas TUIs e sessões de projetos diferentes. Abrir um ID deve
   passar pela consulta e pelas regras de escopo existentes. O upstream
   tem um limite explícito de retenção no controlador de abas. Reavaliar
   o padrão com medidas próprias do Positronic. [Controlador upstream](https://github.com/anomalyco/opencode/blob/6f0514052a3c859894ad01bb14cc14dda1e44b96/packages/tui/src/context/session-tabs.tsx) · [Indicador de projeto](../decisions/0049-tui-project-indicator.md)

O checkout fixa OpenTUI `0.4.5`, Bun `1.4.2` e Effect `4.0.0-beta.83`. O
OpenCode v2.4.1 usa OpenTUI `0.9.4`, Bun `1.4.4` e Effect `4.1.0`. Entre
as versões de OpenTUI, mudaram a API de `ScrollBox`, o contrato de
`RenderContext` e o mínimo exigido por plugins upstream. Isso favorece
portar os comportamentos no `packages/tui` atual e usar a família
`tui-capabilities` do catálogo nos backports. Uma atualização do renderer
ou da API pública de plugins exige qualificação própria. [Dependências locais](../../../package.json) · [Dependências upstream](https://github.com/anomalyco/opencode/blob/6f0514052a3c859894ad01bb14cc14dda1e44b96/package.json) · [Mudanças no OpenTUI 0.8](https://opentui.com/docs/releases/0.8.0) · [ADR 0001](../decisions/0001-fork-strategy.md)

**Evidência.** Leitura dos fontes da tag oficial e do checkout local, com
40 testes do Positronic aprovados em oito arquivos com Bun 1.4.2. Eles
cobrem colagem, histórico, diálogos, troca de catálogo por Location,
notificações, tema, escopo do seletor e streaming em fixture. A comparação
visual interativa das duas releases e as medições de latência e memória
dos portes permanecem pendentes. [Fixture da TUI](../../../packages/tui/test/fixture/plan12-qualification.test.tsx) · [Testes de elegibilidade](../../../packages/tui/test/context/model-eligibility.test.tsx)
