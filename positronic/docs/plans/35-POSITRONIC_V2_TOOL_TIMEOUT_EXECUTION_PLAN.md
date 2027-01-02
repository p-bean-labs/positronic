# Plano 35 — Continuação de tarefas após timeout de ferramenta no V2

**Aprovado por Bill Kopp em 2027-01-02. Execução pendente.** A prioridade é
continuar a mesma tarefa quando uma ferramenta local expira. O runner deve
entregar o resultado ao modelo e conservar as demais evidências do turno. O
prazo de cada ferramenta determina quando o runner precisa tomar essa decisão.

A aprovação cobre o desenho abaixo. Este documento registra a ordem das
implementações e os critérios técnicos. Publicação, instalação e mudanças no
HOME operacional seguem a autorização do trabalho de release e implantação.

## Roteiro de execução

| Fase | Entrega | Dependência | Estado |
| --- | --- | --- | --- |
| 0 | Regressão reproduzível no checkout e evidência do contrato atual | Diagnóstico e protótipo abaixo | Pendente de portar a prova para a suíte |
| 1 | Continuação da tarefa após timeout de ferramenta | Fase 0 | Pendente |
| 2 | Reconciliação de efeitos incertos e limite para falhas repetidas | Fase 1 | Pendente |
| 3 | Prazos por chamada e integração com o shell | Fases 1 e 2 | Pendente |
| 4 | Prazos de decisão humana e reconciliação da TUI | Fases 1 e 3 | Pendente |
| 5 | Delegações V2 e prazos de MCP | Fases 2 e 3 | Pendente |
| 6 | Qualificação integrada e procedimento de ativação | Fases 1–5 | Pendente |

As fases 1 e 2 formam a primeira entrega utilizável. Validar a fase 1 na
fixture enquanto a recuperação segura da fase 2 é implementada. A fase 3
resolve o corte prematuro das operações longas. As fases 4 e 5 aplicam o
contrato a esperas com autoridades diferentes.

## Contrato de execução

- Uma ferramenta que expira tem um desfecho durável com o ID original da
  chamada. O runner fecha a etapa pelo caminho normal quando o stream do
  provedor terminou corretamente. A próxima chamada ao modelo lê o histórico
  projetado, recebe o resultado de timeout e os sucessos já registrados, e
  continua a entrada original. A política vigente de `steer` e `queue` rege
  entradas que cheguem nesse intervalo.
- A sessão fica ocupada enquanto a continuação estiver ativa. Se precisar de
  uma decisão, a TUI mostra o pedido correspondente. Interrupção explícita,
  recusa de permissão, rejeição de pergunta e falha do provedor conservam
  seus contratos. Ferramentas executadas pelo provedor conservam seu fluxo
  de eventos.
- Cada execução publica um resultado terminal. Um sucesso que já venceu a
  corrida fica disponível no histórico. Um resultado tardio de uma chamada já
  encerrada segue o recibo da operação quando houver supervisão. Cada chamada
  preserva sua identidade na mensagem, pois o provedor pode reutilizar IDs em
  mensagens diferentes.
- O modelo recebe informação suficiente para prosseguir. Informar qual
  ferramenta expirou, em que fase, qual prazo se aplicou e se o trabalho chegou
  a iniciar. Se houver um job rastreável, usar seu identificador e a ferramenta
  de consulta já disponível. Se o efeito ficar incerto, preservar essa
  condição e encaminhar a reconciliação antes de repetir.
- O prazo de uma chamada cobre seu próprio ciclo. Etapas de execução,
  decisão humana, espera por trabalho supervisionado e finalização têm o
  prazo de sua autoridade. O runner conserva um limite para ferramentas sem
  política declarada e para etapas que deixam de responder. Progresso e prazo
  total seguem a política da ferramenta.

### Fase 0 — Fixar a regressão e os controles

- [ ] Conferir o SHA vigente, Bun 1.4.2 e os casos existentes em
  `packages/core/test/session-runner.test.ts` e
  `packages/core/test/session-runner-permission-0050.test.ts`. Reaproveitar o
  cenário do protótipo em que duas ferramentas correm em paralelo, uma termina
  e a outra expira. Fazer o teste falhar especificamente pela ausência da
  segunda chamada ao modelo no checkout inicial.
- [ ] Registrar o ID da chamada, os terminais em ordem, o status da sessão,
  a quantidade de entradas admitidas e a requisição seguinte. Usar relógio de
  teste para os prazos longos e reservar a execução em tempo real para a
  interface de processo que depende dela.
- [ ] Preservar como controles a conclusão normal, o timeout próprio do
  `bash`, a interrupção enquanto o runner aguarda, a recusa de permissão e o
  erro do provedor. Usar o harness do Plano 29 para observar o contrato HTTP
  quando o teste de Core estiver verde. [Harness](../../tests/tui-harmonization-baseline.py)

### Fase 1 — Entregar o timeout e continuar a tarefa

- [ ] Alterar o caminho de expiração em `SessionRunnerLLM` para publicar a
  falha da ferramenta e seguir o fechamento comum de uma etapa saudável.
  Reusar `Tool.Failed`, a projeção do histórico e o caminho regular de
  continuação. Validar a condição de stream saudável e preservar erros do
  provedor, inclusive quando o erro e o prazo da ferramenta coincidem.
- [ ] Delimitar quais chamadas o timeout pode fechar. Preservar terminais já
  gravados e os IDs originais. Exercitar a corrida entre sucesso, timeout,
  interrupção manual e publicação tardia. Garantir que nenhum desses caminhos
  inicie uma invocação extra da mesma ferramenta por conta do runner.
- [ ] Verificar no pedido seguinte ao provedor o erro associado à chamada
  original, a saída da ferramenta que terminou e o texto da resposta final.
  Preservar o orçamento de etapas do agente, o contexto efetivo e o recarrego
  durável de histórico. Cobrir `steer` e `queue` quando chegam durante a espera
  e uma segunda solicitação de `resume` da mesma sessão.
- [ ] Confirmar na TUI que a ferramenta aparece como falha enquanto a sessão
  continua ocupada. A chegada da resposta final libera o compositor pelo
  fluxo habitual. Confirmar o mesmo histórico ao reabrir a sessão.

**Aceite da fase.** Uma única entrada do usuário gera duas chamadas ao
provedor na fixture. A primeira emite duas ferramentas. A segunda leva um
timeout e um sucesso e encerra a tarefa com uma resposta. Há uma admissão do
usuário e um terminal por ferramenta. O caso de interrupção explícita durante
a espera encerra a execução sem uma chamada adicional do mesmo trabalho.

### Fase 2 — Preservar identidade e evitar repetição de efeitos

- [ ] Modelar no resultado a diferença entre trabalho que aguardava antes
  de iniciar, trabalho iniciado com término confirmado e trabalho com efeito
  incerto. Término do processo confirma que a execução cessou. A confirmação
  dos efeitos da operação ainda depende do resultado ou do recibo do domínio.
- [ ] Reusar recibos supervisionados de shell e delegação quando existentes.
  Conservar o vínculo entre sessão, Location, mensagem, chamada e job. Em
  `bash` background, o resultado precisa apontar para o ID consultável por
  `shell_job` assim que o supervisor confirmar a admissão. As consultas e o
  cancelamento continuam sujeitos à propriedade e à autorização vigentes.
  [ADR 0058](../decisions/0058-v2-background-shell.md)
- [ ] Reconciliar uma tentativa de repetir a mesma operação com o recibo
  original, inclusive quando o modelo emite outro ID de chamada. Usar a
  identidade de intenção oferecida pela ferramenta quando houver. Para
  comparar chamadas equivalentes, usar entrada validada e contexto efetivo
  de execução, com escopo da sessão e da Location. Para `bash`, considerar
  comando e diretório canônico e provar que mudar somente o timeout não
  autoriza repetir um efeito ainda incerto. Basear a reexecução no desfecho
  confirmado e no contrato da operação, preservando as permissões do leaf.
- [ ] Preservar proteção contra repetição na reconciliação de histórico
  persistido, após compactação e depois de reconectar. Usar o recibo da
  autoridade para uma operação cujo turno original já saiu da janela do
  modelo. Verificar os registros antigos que têm apenas a mensagem genérica
  de timeout. Quando faltar prova para reconciliar o efeito, informar a
  incerteza e usar as consultas existentes disponíveis.
  Retomada de sessão e restart preservam os limites atuais do V2 sobre replay
  automático de operações.
- [ ] Limitar sequências de falhas de prazo que não produzem avanço. Reusar
  o orçamento de etapas quando ele se aplicar e testar a contenção também em
  agentes sem `steps` configurado. Permitir uma alternativa válida e, se o
  ciclo persistir, dar ao modelo uma última etapa para explicar o bloqueio.
  Registrar no plano o limite adotado e a fixture que justifica seu valor.

**Aceite da fase.** Uma operação inofensiva que escreve um marcador, perde
o retorno e recebe outra chamada equivalente permanece com uma execução. O
modelo recebe o estado do trabalho original e pode usar outra ferramenta.
Falhas repetidas produzem uma resposta final em um número finito de etapas.
Uma sessão ou Location diferente recebe somente o acesso permitido pelos
contratos existentes de consulta e de execução.

### Fase 3 — Prazos por chamada e contrato de `bash`

- [ ] Definir, no caminho de execução e liquidação existente, como a
  ferramenta informa seus prazos efetivos ao runner. Cada prazo tem uma
  fonte autoritativa. Medir duração com relógio monotônico e conservar o
  relógio de eventos para auditoria. Verificar o decurso independente de
  prazos em duas chamadas paralelas, inclusive quando a primeira expira e a
  segunda ainda tem tempo válido.
- [ ] No shell foreground, usar o `timeout` validado em `bash` para execução
  do processo. Preservar o padrão de 120.000 ms e o máximo de 600.000 ms.
  Aguardar a finalização limitada do processo, a captura disponível e a
  entrega do resultado próprio de timeout. Testar término próximo ao limite,
  saída parcial, ausência de saída, saída contínua e cancelamento concorrente.
  [Ferramenta `bash`](../../../packages/core/src/tool/bash.ts)
- [ ] No shell background, manter `timeout` como espera interativa e
  `deadline` como limite absoluto do supervisor. Uma espera curta devolve
  o ID e o estado observado. O fim da espera deixa o processo sob a mesma
  propriedade, com consulta e cancelamento pelo caminho suportado. Exercitar
  as corridas entre admissão, expiração, resultado inline e entrega do ID.
  [Plano 17](closed/17-POSITRONIC_V2_BACKGROUND_SHELL_PLAN.md) · [Supervisor](../../../packages/core/src/shell-supervisor.ts)
- [ ] Manter um limite de segurança com cancelamento observável para
  ferramentas sem prazo declarado e etapas que deixam de responder. Separar
  o término do prazo do término da limpeza. Verificar quais adapters
  conseguem interromper o trabalho e quais só conseguem parar de aguardá-lo.
  Nestes últimos, manter supervisão ou declarar incerteza conforme o domínio.
  Uma extensão que bloqueie o próprio processo exige contenção fora daquele
  processo; o plano cobre os adapters cooperativos do runner.

**Aceite da fase.** Uma execução de `bash` com prazo superior a 120 segundos
alcança seu resultado dentro do prazo próprio. Outra chamada pode expirar no
mesmo turno enquanto ela segue. Para background, o modelo retoma com o ID e
pode consultar o mesmo recibo depois do término da espera.

### Fase 4 — Permissões, perguntas e reconexão

- [ ] Iniciar a espera por decisão humana na publicação do pedido e usar
  um prazo próprio desse serviço. Reaproveitar o limite atual de 120 segundos
  como valor inicial para essa espera e medir o resultado antes de ajustar.
  Após uma confirmação válida, a ferramenta começa seu prazo de execução.
  Ao expirar a decisão, a chamada se encerra e o modelo pode prosseguir com
  o trabalho permitido ou explicar o dado ou acesso de que ainda precisa.
- [ ] Preservar `permission.v2.canceled` e a corrida de resposta, recusa e
  cancelamento coberta pela 0050. Acrescentar o desfecho equivalente ao
  ciclo de `question`, com distinção entre expiração, resposta e rejeição
  explícita. A lista da autoridade, o evento e o estado consumido pela TUI
  precisam concordar sobre o pedido terminal.
  [Issue 0050](../issues/closed/0050-tool-timeout-leaves-stale-permission-prompt.md) · [Perguntas V2](../../../packages/core/src/question.ts)
- [ ] Reconciliar na TUI por sessão e ID do pedido. Testar evento duplicado,
  evento perdido, resposta tardia com 404, reconexão e um segundo pedido
  ainda válido. A TUI faz a leitura autoritativa quando necessário e libera
  a área de entrada assim que a última pendência aplicável sai. Preservar a
  possibilidade de o usuário enviar uma nova mensagem após a continuação.

**Aceite da fase.** Aprovação no fim da janela dá à ferramenta seu prazo de
execução completo. Expiração deixa a tarefa avançar sem conceder acesso. Uma
resposta tardia tem desfecho explícito e o cancelamento de um pedido preserva
outras pendências válidas.

### Fase 5 — Delegações e MCP

- [ ] Em `task` síncrono, respeitar o prazo de espera e a política existente
  sobre pedido de cancelamento da filha. Em `task_wait`, respeitar o prazo de
  observação e preservar a execução da filha. Em modo background, devolver
  o vínculo durável após a admissão. Qualificar a entrega do desfecho pelo
  vínculo original junto do orçamento da tarefa pai.
  [Plano 19](closed/19-POSITRONIC_V2_BACKGROUND_SUBAGENTS_PLAN.md) · [Ferramentas de delegação](../../../packages/core/src/tool/delegation.ts)
- [ ] Para MCP, preservar a configuração efetiva de timeout por servidor ou
  ferramenta. Integrar prazos de inatividade e total com progresso e
  cancelamento do pedido local. Usar servidores de fixture para provar
  progresso válido, expiração por inatividade, expiração total apesar do
  progresso e perda do transporte a meio de uma chamada. Um servidor remoto
  pode ter aceitado o trabalho antes de perder a resposta; usar recibo ou
  consulta oferecida pelo serviço e declarar incerteza quando houver somente
  evidência de cancelamento local.
  [Política de prazos MCP](../../../packages/positronic-mcp-docker/src/request-policy.ts) · [Transporte](../../../packages/opencode/src/mcp/request.ts)

**Aceite da fase.** `task_wait` expira e devolve o estado observado sem
interromper a filha. Uma chamada MCP com progresso segue até o limite total
da política efetiva. Se ela expirar, a próxima requisição ao modelo recebe
o desfecho e os meios de reconciliação oferecidos pela ferramenta.

### Fase 6 — Qualificação e registro

- [ ] Executar os testes focados e `bun typecheck` nos diretórios dos packages
  afetados com Bun 1.4.2. Cobrir inicialmente runner, shell, supervisor,
  permissão, pergunta, delegação, MCP e TUI nos respectivos pontos de entrada.
  Reusar os resultados que continuem válidos no artefato e no ambiente sob
  teste. Registrar a suíte, o SHA, o binário e o limite de cada prova.
- [ ] Rodar `opencode serve` com provider controlado, HOME e projeto
  descartáveis. Inspecionar a segunda requisição HTTP real, a persistência
  de ambos os resultados, o estado da TUI aberta e a reabertura após
  desconexão. Repetir com histórico do schema anterior e com queda da
  autoridade depois da admissão de um job. Conferir recuperação e ausência
  de replay da operação original.
- [ ] Confirmar compatibilidade das projeções e dos consumidores de eventos.
  Se houver mudança em Protocol ou no HttpApi público do Server, regenerar
  o cliente em `packages/client`. Se o SDK JS legado consumir um contrato
  alterado, regenerá-lo pelo script do package. Para fontes incorporadas,
  regenerar e verificar o catálogo, executar as verificações de arquitetura
  pertinentes e registrar a ADR da família segundo a ADR 0001. Atualizar a
  documentação de contrato apenas para as superfícies que mudarem.
  [ADR 0001](../decisions/0001-fork-strategy.md)
- [ ] Registrar quantidade de timeouts por fase, proporção de continuação
  após timeout quando aplicável, tempo até a próxima requisição e quantidade
  de operações com resultado incerto. Registrar eventos e medidas sem texto
  de comandos, argumentos sensíveis, conteúdo de arquivos ou credenciais.
  Usar a linha de base histórica abaixo e identificar separadamente as
  amostras de fixture e de operação real.
- [ ] Quando a ativação estiver no escopo, identificar a autoridade em
  execução e seguir o procedimento correspondente do repositório. Qualificar
  a candidata isolada antes do corte. Reconciliar sessões, pendências e jobs,
  preservar um escritor por HOME, backup e retorno testado, e exercitar o
  fluxo na TUI recém-aberta depois da ativação. Conferir health, versão,
  recibos e MCPs configurados. Para ambiente de checkout, usar HOME isolado.
  Para instalação nativa ou OCI, vincular o resultado ao artefato identificado.
  [ADR 0057](../decisions/0057-native-agent-runtime.md) · [Recuperação OCI](../../../docs/legacy/docker-p6-recovery.md)

### Critérios para encerrar a implementação

- [ ] Uma falha de prazo local vira resultado da chamada e o modelo segue
  no mesmo trabalho sem intervenção do usuário, preservando os sucessos das
  chamadas paralelas.
- [ ] O prazo efetivo de `bash`, permissões, perguntas, delegações e MCP é
  verificável no caminho normal. Os limites de segurança continuam a liberar
  o runner nos cenários de trava cobertos pelo contrato.
- [ ] Recuperação usa o ID original. A repetição da operação incerta exige
  reconciliação, e falhas em sequência podem terminar em uma resposta útil.
- [ ] TUI e servidor concordam sobre o estado da sessão e as pendências
  mesmo após resposta tardia ou conexão restabelecida.
- [ ] A evidência distingue checkout, fixture e instalação, com os limites
  do que foi efetivamente qualificado. O escopo da instalação depende da
  autorização operacional e fica registrado neste plano.

## Registro de execução

- **2027-01-02.** Bill aprovou a sequência que prioriza a continuação após
  timeout e pediu o plano detalhado. O diagnóstico e o protótipo cobrem o
  checkout e as fixtures descritos a seguir. O plano ainda não foi executado
  no código do produto.

## Evidência da investigação

A investigação de 2027-01-02 identificou a origem de `Tool execution timed
out`, o ponto em que o turno parava e o destino dos processos que a sessão
já havia iniciado.

### Origem do erro

O runner V2 inicia as ferramentas locais assim que recebe cada chamada. Ao terminar o stream do provedor, espera o conjunto de chamadas pendentes por mais **120.000 ms**. A publicação de progresso registra atividade e deixa o temporizador correr. Ao vencer o prazo, o runner cancela as execuções ainda aguardadas, publica `session.next.tool.failed` para as chamadas pendentes e `session.next.step.failed` para o turno. Essa saída retorna `needsContinuation: false`. Entradas já admitidas ainda podem ser promovidas e iniciar um novo turno. [Runner V2](../../../packages/core/src/session/runner/llm.ts#L105) · [Espera e encerramento](../../../packages/core/src/session/runner/llm.ts#L414)

O limite entrou em `6324d637c3` para liberar sessões presas por ferramentas que nunca retornavam, no contexto da issue 0043. O `bash` já anunciava 120.000 ms por padrão e até 600.000 ms. Seu temporizador começa após a resolução do diretório, autorização e preparação do processo. Com os dois limites em 120.000 ms, o tempo de preparação e finalização pode fazer o runner vencer a corrida. Com um prazo solicitado maior, a ferramenta pode executar corretamente e ainda assim ser interrompida antes de retornar. A opção de fixture apenas encurta o limite do runner. [Plano 11](closed/11-POSITRONIC_ISSUE_0043_TOOL_TURN_AND_SESSION_LIST_PLAN.md) · [Contrato e execução de `bash`](../../../packages/core/src/tool/bash.ts#L29)

### Frequência e impacto observados

A análise leu `opencode-local.db` em modo somente leitura, sob `~/.positronic/runtime/data/opencode/`. Contou as mensagens de assistente com `error.message` exatamente igual a `Tool execution timed out` e vinculou cada ferramenta aos eventos pelo ID da sessão, mensagem e chamada. As datas usam UTC−03:00 e a tabela agrupa pela criação da mensagem. O denominador é de mensagens de assistente projetadas no V2, incluindo os turnos que terminam em erro.

| Data | Mensagens de assistente | Com a mensagem de timeout |
| --- | ---: | ---: |
| 2026-12-26 | 578 | 5 |
| 2026-12-27 | 7 | 0 |
| 2026-12-28 | 608 | 8 |
| 2026-12-30 | 900 | 25 |
| 2026-12-31 | 771 | 4 |
| 2027-01-01 | 577 | 30 |
| Total | 3.441 | 72 (2,1%) |

- Os 72 turnos afetaram 11 das 20 sessões V2 com mensagens de assistente no período, distribuídas por cinco diretórios. Em 1º de janeiro foram 30 de 577 turnos (5,2%), com 29 ocorrências na mesma sessão. O histórico mostra 49 turnos afetados com MiniMax, 19 com xAI e quatro com Kimi. Esses totais descrevem os erros observados por provedor, sem o volume de uso necessário para comparar taxas entre eles.
- Houve 73 ferramentas afetadas em 72 turnos, sendo 59 `bash`, nove `read`, três `question`, um `edit` e um `write`. Todos os casos correspondiam a chamadas locais da sessão principal. Da chamada em `session.next.tool.called` à falha, os tempos foram de 120.004 a 123.014 ms, com mediana de 120.014 ms. Em 67 casos, a próxima mensagem projetada naquela sessão era uma entrada de usuário.
- Em 47 das 59 chamadas de `bash`, o timeout ocorreu antes do valor solicitado à ferramenta, que variava de 130.000 a 600.000 ms. As outras 12 usaram 120.000 ms, por parâmetro explícito ou default. Dezenove chamadas afetadas publicaram progresso e 39 usavam comandos com `sleep`, `wait` ou `while`, um indicador de que parte do volume vinha de esperas feitas pelo agente. Em 1º de janeiro, às 16:05:48.993, um `bash` com prazo solicitado de 180.000 ms falhou após 120.026 ms. A última atualização de saída havia sido registrada 14 ms antes.
- Dez chamadas afetadas usaram `background: true` com `deadline`. A correlação pelo ID original e pela sessão encontrou os dez recibos em `~/.positronic/runtime/tmp/opencode/shell-jobs/`. Os processos terminaram entre 19 s e 18 min 5 s depois da falha exibida no turno. Oito terminaram com código zero e dois ficaram em `error`. O turno perdeu o resultado com o identificador do job, mas o supervisor manteve o processo e o recibo. Nenhum dos dez recibos tinha outro recibo na mesma sessão com o mesmo hash de comando. A comparação cobre lançamentos com texto idêntico e recibo ainda presente. [Supervisor](../../../packages/core/src/shell-supervisor.ts#L232) · [Guia do shell em segundo plano](../guides/background-shell.md)
- Os 11 `read`/`edit`/`write` afetados apontavam para fora do diretório da sessão. A autorização de diretório externo é um ponto de espera reproduzido. O histórico persistido confirma caminho e timeout, e a confirmação da espera exige o evento ao vivo ou a lista de pendências da autoridade. As três chamadas `question` também chegaram ao limite.
- O histórico local contém dois casos anteriores de `read`, de 14 e 15 de dezembro. A base OCI histórica contém cinco casos separados, quatro `read` e um `question`. A distribuição recente de `bash` pertence à base local.

### Reprodução e escopo

O lançador de `~/.local/bin/positronic` apontava para `positronic-dev.sh`, que executa `packages/opencode/src/index.ts`. O arquivo de configuração nativa estava pausado para desenvolvimento. Na coleta de 2 de janeiro, `positronic-broker-native.service` estava em `failed`, `positronic-docker.service` estava inativo e os contêineres ativos eram do Percival e de MCPs. A evidência histórica é do banco local. O SHA exato de cada execução histórica permanece desconhecido. A fixture usou o checkout `32eaeb4b9934` e Bun 1.4.2.

A fixture reaproveitou o servidor de provedor controlado do Plano 29. Ela abriu um `opencode serve` em loopback, com projeto, HOME, SQLite e portas descartáveis. Os comandos de shell só escreviam marcadores na fixture. [Harness reaproveitado](../../tests/tui-harmonization-baseline.py)

| Ensaio | Resultado observado |
| --- | --- |
| Prazo padrão do runner e `bash` com `timeout: 180000` | A execução foreground publicou progresso até 7.996 ms antes da falha. O runner encerrou o turno aos 120.006 ms. |
| Prazo padrão do runner e `bash` background com `timeout: 180000` | O runner encerrou o turno aos 120.009 ms. O supervisor gravou `completed` após 123.004 ms de execução. |
| Prazo de fixture de 2.500 ms e `bash` foreground com `timeout: 20000` | O turno falhou aos 2.505 ms com progresso publicado 294 ms antes. |
| Prazo de fixture de 2.500 ms e `bash` background com `timeout: 7000` | A espera falhou aos 2.518 ms. O job gravou `completed` após 3.507 ms de execução. |
| Prazo de fixture de 2.500 ms e `bash` background com espera de 350 ms | O resultado trouxe o ID e `running`. O job completou e a sessão fez a chamada seguinte ao provedor. |
| Prazo de fixture de 2.500 ms e timeout próprio do shell de 350 ms | O resultado trouxe `structured.timeout: true` e a sessão fez a chamada seguinte ao provedor. |
| Leitura aguardando permissão e pergunta sem resposta | Ambos os turnos falharam pelo prazo do runner. As listas do servidor esvaziaram. O SSE enviou `permission.v2.canceled` e nenhum terminal para a pergunta. Uma resposta tardia à pergunta recebeu HTTP 404. |

Cada turno encerrado pelo runner fez uma única chamada ao provedor de fixture. O caso da pergunta comprova a diferença entre a lista da autoridade e os eventos que a TUI recebe. A persistência de uma pergunta na tela depende do estado e da reconciliação da TUI e ficou fora desse ensaio.

Com Bun 1.4.2, passaram sete testes focados de runner e permissão e 32 testes de `bash`, supervisor e delegação. Os checks rodaram em `packages/core` e a investigação deixou a implantação e as sessões reais intactas.

Evidência temporária desta coleta em `/tmp/positronic-settlement-study-yl9ubo4a` para o prazo padrão e `/tmp/positronic-settlement-study-8fco51pw` para a matriz com prazo reduzido. A fixture separa os dois ensaios pelo argumento `--production` em `/tmp/positronic-timeout-fixture.py`.

### Opções avaliadas e ensaio de continuação

| Opção | Resultado ou consequência |
| --- | --- |
| Aumentar o limite fixo do runner | Reduz o corte prematuro das ferramentas cujo prazo passa a caber no limite. Prolonga a espera por ferramentas travadas e por decisões humanas. No ensaio com dez minutos, o runner continuou a fazer uma única chamada ao modelo, encerrando a tarefa assim que o novo prazo venceu. |
| Entregar o timeout como resultado da ferramenta | O runner grava a falha pelo ID original da chamada, preserva os resultados já recebidos e recarrega o histórico para a próxima chamada ao modelo. Mantém a latência de recuperação da configuração atual. No ensaio de duas ferramentas em paralelo, o segundo pedido levou tanto o erro da chamada bloqueada quanto o sucesso da outra. O agente produziu a resposta final sem um novo prompt. |
| Adotar prazos por chamada e por etapa, com resultado de timeout | O prazo de cada ferramenta passa a refletir seu contrato. Comandos longos, aprovações, observação de uma delegação e pedidos MCP têm donos e limites diferentes. Um comando gerenciado pode devolver seu ID cedo e manter o prazo do supervisor. A validação deve cobrir as corridas entre o prazo da ferramenta, cancelamento e gravação do resultado. |

O protótipo da segunda opção reaproveitou a projeção existente de `Tool.Failed`
e o caminho normal de continuação. Ele fechou a etapa com `Step.Ended` após
gravar o timeout da ferramenta. O relógio de teste comparou o comportamento
em 120 e 600 segundos simulados e confirmou a continuação com o teto original
de 120 segundos. Passaram 112 testes do runner e da permissão V2 em Bun 1.4.2,
incluindo interrupção manual, recusa explícita e falha do provedor, e
`bun typecheck` em `packages/core`. O experimento está em
`/tmp/positronic-timeout-continuation-k1P0wj` e vale para a cópia isolada.

Enquanto essas fases estiverem pendentes, `bash` com `background: true`,
`deadline` adequado ao trabalho e uma espera interativa curta, por exemplo
5.000 ms, permite ao job devolver o ID. O dono pode acompanhar o resultado
com `shell_job`. Uma chamada background que já falhou pede reconciliação
pelo ID original antes de qualquer reenvio.
