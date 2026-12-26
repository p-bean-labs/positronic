# Plano 32 — Compactação manual V2: integridade do resumo e feedback na TUI

**Proposto em 2026-12-15.** Validar a saída do resumidor antes de avançar a fronteira de contexto e mostrar o início, o andamento e o resultado da compactação manual na TUI.

O Plano 30 separou a compactação V2 da rota legada e provou em fixture que a janela correta chega ao provedor e que o próximo turno usa o resumo e a cauda. A mesma fixture registrou que a TUI deixou de exibir o divisor. Na investigação posterior, três registros manuais tinham resumos de 2.139, 38 e 5.220 caracteres. As capturas mostravam mensagens de falha e de ausência de material, mas as respostas HTTP históricas estão indisponíveis. O comprimento de 38 caracteres justifica um caso de regressão. Seu tamanho, por si só, é insuficiente para determinar o conteúdo, o motivo do término ou qual tentativa gerou cada aviso. [Plano 30](../30-POSITRONIC_ISSUES_0049_0052_PLAN.md)

O escopo é o comando manual V2 em `opencode serve`, incluindo `/compact`, `/summarize` e o atalho equivalente. A posse continua exclusiva por sessão, com o runner da Location efetiva e a mesma janela que o próximo turno consumiria. A compactação automática e o fluxo V1 entram como controles de regressão.

## Diagnóstico no checkout

| Área | Fato verificado | Implicação para o plano |
| --- | --- | --- |
| Saída do resumidor | `requestSummary` trata erros do stream e rejeita texto em branco. Um texto não vazio pode chegar a `Compaction.Ended` sem satisfazer o template. O LLM já oferece `Finish.reason`, que esse consumidor ignora. | Validar a estrutura e o término da chamada manual antes de publicar a fronteira. [Resumidor](../../../../packages/core/src/session/compaction.ts#L247) · [Eventos do LLM](../../../../packages/llm/src/schema/events.ts#L183) |
| Fronteira V2 | `Started` é durável, `Delta` é transitório e só `Ended` projeta a mensagem de compactação. `latestCompaction` escolhe a última linha de tipo `compaction`, sem filtro de estado. | Projetar o ciclo de vida fora das linhas que o leitor trata como fronteira. [Eventos](../../../../packages/schema/src/session-event.ts#L467) · [Projetor](../../../../packages/core/src/session/message-updater.ts#L389) · [Leitor](../../../../packages/core/src/session/history.ts#L35) |
| TUI | A ação aguarda o POST e limpa o diálogo após o 204. O contexto `data` guarda `Ended`, mas a tela usa o `sync`. Seu adaptador de mensagens descarta tipos diferentes de `user` e `assistant`, inclusive na paginação. O divisor existente lê uma parte de compactação legada. | Ligar o ciclo de vida à tela efetivamente usada e fazer o histórico paginado renderizar mensagens de compactação V2. [Ação e divisor](../../../../packages/tui/src/routes/session/index.tsx#L817) · [Contexto data](../../../../packages/tui/src/context/data.tsx#L489) · [Adaptador de histórico](../../../../packages/tui/src/context/sync.tsx#L115) |
| Resposta perdida | A TUI compara IDs de compactação em duas consultas ascendentes, limitadas à primeira página de 50 por padrão. Pode perder uma publicação fora da página ou atribuir à sua solicitação a compactação de outra origem. A falha na consulta inicial ainda vira um conjunto vazio. | Consultar o resultado exato pelo ID da intenção. [Heurística da TUI](../../../../packages/tui/src/routes/session/index.tsx#L831) · [Lista de mensagens](../../../../packages/server/src/handlers/session.ts#L376) |

### Referência do OpenCode

A cópia local em `~/Work/opencode-dev/` declara a versão 2.5.1 e está sem metadados Git. Nessa cópia, o inbox admite entradas de controle de compactação, o atualizador representa execução e desfecho como mensagens, e a TUI tem linhas dedicadas para fila e operação. Usar como referência o renderer e a distinção entre andamento e resultado. O Positronic mantém o POST síncrono e a recusa de sessão ocupada. Adotar fila mudaria tanto a ordem de execução quanto o significado da resposta HTTP. Se houver incorporação de código, identificar a origem por SHA e seguir a ADR 0001. [Estratégia de incorporação](../../decisions/0001-fork-strategy.md)

## Fase 0 — Reproduzir os defeitos e fixar os controles

- [x] Usar o harness do Plano 30 com servidor, TUI, banco e provedor de fixture sob Bun 1.4.2. Registrar SHA e versão do artefato que atende à tela. Usar marcadores sintéticos no resumo anterior, trecho resumido, cauda, mensagens V1 e atualizações do contexto de sistema. [Harness](../../../tests/tui_harmonization_phase6.py)
- [x] Correlacionar resposta HTTP, eventos, projeção e janela do próximo turno. Reproduzir como defeitos o aceite de saída curta fora do template, a falta de indicador numa chamada lenta e a omissão de um resumo concluído na tela, inclusive após reabertura e Page Up.
- [x] Reproduzir a reconciliação incorreta com mais de 50 mensagens, resposta HTTP perdida após a publicação e outra compactação ocorrendo entre as leituras. Validar também a falha da primeira consulta.
- [x] Fixar como controles os comportamentos que já funcionam. Conferir a seleção de janela V2 em sessão mista, o resumo anterior e a cauda, o cancelamento antes da publicação, o 409 por posse concorrente e a recusa sem chamada ao modelo quando faltar material elegível. Reusar evidência existente quando o contrato e o caminho exercitado forem os mesmos.

**Entrega.** Regressões que falham pelo mecanismo esperado e controles que registram as garantias atuais.

### Baseline registrado

| Item | Valor |
| --- | --- |
| SHA do checkout | `cf832051af21e192ee8419898a49c123967adfd5` |
| Bun | 1.4.2, pin de `packageManager` e do script de build nativo |
| Autoridade | Servida a partir do checkout, sem build de release. `/global/health` reporta a versão `local`. |
| Comando | `python3 positronic/tests/tui-harmonization-baseline.py --bun /home/bill/.bun/bin/bun --plan32` |
| Evidência | `/tmp/positronic-plan29-7ukk4j9e`, com `result.json`, `traffic.json`, `provider-calls.jsonl` e uma transcrição ANSI por cliente |
| Ambiente | HOME, XDG, projeto, SQLite, porta e credenciais descartáveis por ensaio. O provedor é a fixture de chat do Plano 30, que registra ordem, URL e corpo de cada pedido. |

O harness novo é `positronic/tests/plan32_phase0.py`, acionado pela flag `--plan32` do harness do Plano 30. Ele reutiliza o proxy e o provedor existentes e acrescenta três recursos opt-in: a falha de antes da autoridade (`drop-before`), uma sequência de respostas de fixture por rota e leitura, e o registro dos corpos enviados ao provedor. Nenhum outro caminho do harness muda.

A janela V2 é construída com prompts reais, porque a sequência projetada de uma mensagem é a sequência do evento durável que a produziu. Uma fronteira publicada pelo runner fica acima dos turnos que resume, e o turno seguinte consome o resumo e a cauda em vez da cabeça resumida.

### Marcadores sintéticos

| Peça | Marcador | Onde |
| --- | --- | --- |
| Resumo anterior | `plan32-previous-summary` | fronteira publicada pela primeira compactação, lida como `<prior-summary>` |
| Trecho resumido | `plan32-head` | turno de usuário com 40 mil caracteres de preenchimento, acima do orçamento de retenção |
| Cauda | `plan32-tail` | último turno de usuário, retido |
| Atualização de contexto de sistema | `plan32-system` | linha projetada de tipo `system` acima da janela resumida |
| Mensagens V1 | `plan32-v1` | linhas legadas de `message` e `part`, legíveis só pela rota V1 |

### Defeitos reproduzidos

| Defeito | Mecanismo observado | Evidência |
| --- | --- | --- |
| Saída curta fora do template vira fronteira | O resumidor aceita qualquer texto não vazio: o POST devolveu 204 e a fronteira `manual` passou a carregar as 38 caracteres de `the summary skipped the whole template`. | `defect-short-summary` |
| Falta indicador na chamada lenta | Com o provedor aberto, a tela não mostra `compact`, `summar` nem o rascunho do resumo enquanto o POST está em voo. | `defect-no-indicator` |
| Resumo concluído ausente da tela | A fronteira é durável e a projeção a grava, mas o divisor não aparece na sessão viva, na sessão reaberta nem na página antiga. | `defect-omitted-summary` |
| Reconciliação perde a fronteira fora da primeira página | Com 55 mensagens, a fronteira publicada fica fora da página de 50 que a reconciliação lê. O cliente respondeu com o erro, não com a publicação. | `defect-reconciliation-page` |
| Reconciliação atribui a fronteira de outra origem | A leitura de antes da requisição devolveu o conjunto vazio e a de depois devolveu a fronteira de outra origem. O cliente anunciou "published" sem ter publicado nada. | `defect-reconciliation-foreign` |
| Falha da primeira consulta vira conjunto vazio | A primeira leitura devolveu 500 e virou conjunto vazio; a fronteira de outra origem bastou para o cliente afirmar a publicação. | `defect-reconciliation-first-query` |

### Controles fixados

| Controle | Resultado | Evidência |
| --- | --- | --- |
| Seleção de janela V2 em sessão mista | Uma chamada ao provedor, com a cabeça e a atualização de contexto de sistema, sem a cauda e sem o histórico V1. | `control-window` |
| Correlação de resposta, eventos, projeção e próximo turno | POST 204, `session.next.compaction.started.1` e `session.next.compaction.ended.1` duráveis, fronteira `manual` com o resumo e a cauda, e o turno seguinte com o resumo, a cauda e a atualização de sistema, sem a cabeça resumida. | `control-window` |
| Resumo anterior e cauda | A segunda compactação leu o resumo da primeira em `<prior-summary>` e a cauda retida no contexto anterior. | `control-previous-summary` |
| Resposta HTTP perdida dentro da primeira página | O cliente informou a publicação depois de reconciliar. | `control-reconciliation-page` |
| Cancelamento antes da publicação | A interrupção deixou zero fronteiras. | `control-cancel` |
| Posse concorrente | O segundo pedido recebeu 409 e nenhuma chamada ao provedor. | `control-busy` |
| Falta de material elegível | O pedido recebeu 400 e nenhuma chamada ao provedor. | `control-empty` |

### Regressões automatizadas

As regressões marcam com `failing` a asserção do comportamento desejado. O marcador faz o teste passar enquanto o defeito existe e falhar quando a correção chegar, exigindo a remoção do marcador.

| Regressão | Arquivo | Controles no mesmo arquivo |
| --- | --- | --- |
| O resumidor recusa um resumo de 38 caracteres fora do template | [Validação do resumo](../../../../packages/core/test/session-compaction-validation-0032.test.ts) | Resumo no template aceito e publicado; resumo anterior e cauda fora da cabeça; erro do provedor; resumo em branco; posse perdida; sessão sem material elegível |
| Uma compactação V2 concluída vira linha da transcrição | [Tela da compactação](../../../../packages/tui/test/routes/session-compaction-0032.test.tsx) | Turnos de usuário e assistente preservados; a compactação nunca vira turno fictício |

### Limites

- A prova é do checkout. Não houve release nativa candidata, e a versão reportada pela autoridade é `local`.
- O defeito da reconciliação com outra origem usa respostas de fixture para as duas leituras da reconciliação, porque a corrida real entre leituras não é determinística. A fronteira publicada por outra origem é real, do mesmo banco e da mesma autoridade.
- A omissão da tela é observada por reconstrução do viewport a partir das escritas de cursor do cliente. O fluxo bruto de bytes perde caracteres que um quadro seguinte sobrescreve, e por isso não serve para ler a tela.
- O defeito do indicador é observado com o provedor aberto e sem resposta final. O tempo de espera do provedor da fixture é de 30 segundos.
- A fase não observa a qualidade do resumo: o validador do template é matéria da Fase 1.

## Fase 1 — Validar a saída manual

- [x] Alinhar o validador ao `SUMMARY_TEMPLATE`. Exigir a hierarquia e ordem de `Objective`, `Important Details`, `Work State` com `Completed`, `Active` e `Blocked`, `Next Move` e `Relevant Files`. Exigir objetivo preenchido e aceitar `(none)` nos campos em que o template o permite. Aceitar resumo conciso e variações equivalentes de Markdown. Reconhecer uma cerca externa, se suportada, sem contar cabeçalhos de trechos de código internos como seções.
- [x] Rejeitar cancelamento, erro no stream e término conhecido por limite de saída, filtro ou estado incompatível com resumo. Definir, com fixtures das rotas suportadas, quando um término ausente ou `unknown` é aceitável. Distinguir esse caso de um protocolo que deveria ter enviado o evento terminal, mas perdeu a conexão. Cobrir um template completo seguido de `length` e outro seguido de erro.
- [x] Rejeitar seções ausentes, placeholders do template, texto solto de 38 caracteres e a saída de falso histórico vazio reproduzida com entrada não vazia. O validador verifica forma e término. A preservação de fatos no resumo e no próximo turno é verificada com marcadores em fixtures representativas.
- [x] Aplicar a validação ao caminho `manual` antes de `Ended`, pois o resumidor também atende ao fluxo automático e à recuperação por estouro. Dar à saída inválida um motivo tipado distinto de falha do provedor, cancelamento, falta de material e orçamento insuficiente. Manter o resumo anterior, a época e a fronteira quando a tentativa falhar. Fixar regressões da compactação automática e da recuperação por estouro, inclusive com provedores que reportam finalização de formas diferentes.

**Entrega.** Validação do Core coberta, com o próximo turno inalterado nas tentativas inválidas e livre para continuar com um resumo válido e conciso.

O validador vive em `packages/core/src/session/summary.ts`, ao lado do próprio `SUMMARY_TEMPLATE`. As seções exigidas e os placeholders recusados são lidos do template, e não escritos de novo: uma mudança no template não pode deixar o validador conferindo uma forma antiga. O resumidor passou a importar o template de lá, e a requisição enviada ao provedor continua byte a byte igual.

### Regras do validador

| Regra | Comportamento |
| --- | --- |
| Estrutura | `Objective`, `Important Details`, `Work State` com `Completed`, `Active` e `Blocked`, `Next Move` e `Relevant Files`, nesta ordem. Seção ausente, repetida ou fora de ordem é recusada. |
| Hierarquia | As seções de primeiro nível usam o mesmo nível de título; as três seções de `Work State` usam exatamente um nível abaixo. |
| Objetivo | `Objective` precisa de conteúdo real. `(none)` e os placeholders do template são recusados. |
| Seções opcionais | Uma seção que o template não nomeia é tolerada; a leitura ignora o conteúdo dela. |
| Variações | `*`, `+` e `1.` são equivalentes a `-`. Um nível de título diferente do template é aceito se a hierarquia for preservada. |
| Cerca externa | Uma cerca que envolve a resposta inteira é aberta antes da leitura. |
| Bloco de código | Um cabeçalho dentro de um bloco cercado pertence ao bloco e não conta como seção. |
| Placeholders | O texto de orientação entre colchetes é recusado. Um colchete curto, como `[config.json]`, é lido como caminho. |
| Histórico vazio | A janela resumida do caminho manual é sempre não vazia, então o resumo precisa carregar ao menos um fato. Se todas as seções de estado dizem `(none)`, a resposta nega um histórico que existe e é recusada. |

### Término do provedor

O validador separa o fim do turno da forma da resposta. As rotas suportadas emitem o evento terminal `Finish`, e a razão que ele carrega decide.

| Término | Decisão | Fundamento nas rotas suportadas |
| --- | --- | --- |
| `stop` | publica | o provedor confirma o fim do turno |
| `unknown` | publica | o turno terminou, mas o protocolo não mapeou a razão: servidor compatível com OpenAI com `finish_reason` próprio, delta do Anthropic sem `stop_reason`, razão de parada não mapeada no Bedrock ou no Gemini |
| `length` | recusa | a saída foi truncada pelo limite de tokens |
| `content-filter` | recusa | o provedor filtrou a resposta |
| `tool-calls` | recusa | o modelo pediu ferramenta em vez de resumir |
| `error` | recusa | o provedor reportou erro no turno |
| evento terminal ausente | recusa | o fluxo terminou sem o protocolo fechar o turno: a conexão se perdeu antes do evento final |

A distinção pedida pelo plano é essa: `unknown` é um evento terminal que chegou, e o formato da resposta decide se ele serve; a ausência do evento terminal é uma conexão perdida, e a recusa é obrigatória.

### Motivo tipado

A recusa da saída inválida tem um motivo próprio, distinto dos motivos que já existiam.

| Motivo | Origem | Resposta HTTP |
| --- | --- | --- |
| `invalid` | a resposta do provedor não serve como resumo | 400 `InvalidRequestError` com `kind` `invalid` |
| `failed` | erro no stream do provedor | 500 `UnknownError` |
| `canceled` | a operação foi interrompida | 400 `InvalidRequestError` |
| `lost` | a posse da sessão foi perdida | 400 `InvalidRequestError` |
| `empty` | não há material elegível | 400 `InvalidRequestError` |
| `unavailable` | modelo ou orçamento indisponível | 503 `ServiceUnavailableError` |

O motivo mais fino, que distingue forma, término, objetivo e histórico vazio, fica no aviso do Core com a sessão e o término observados. Ele chega à TUI quando a Fase 2 der ao desfecho um registro consultável.

### Escopo da validação

A validação vale para o caminho `manual`, antes de `Ended`. O fluxo automático e a recuperação por estouro seguem publicando a resposta que receberam. A razão é o efeito de uma recusa nesses dois caminhos: sem fronteira nova, a sessão continua crescendo e o próximo turno estoura o contexto, o que é pior do que uma fronteira imperfeita. A recusa é segura no caminho manual, porque o operador pediu a compactação e a sessão não precisa do resumo para continuar. Regressões fixam esse limite nos dois caminhos.

### Regressões automatizadas

| Regressão | Arquivo | O que fixa |
| --- | --- | --- |
| Forma e término do validador | [Validador do resumo](../../../../packages/core/test/session-summary-validation.test.ts) | Estrutura, hierarquia, objetivo, placeholders, histórico vazio, texto solto, cerca externa, bloco de código, variações de Markdown e as seis decisões de término |
| Caminho manual do resumidor | [Validação do resumo](../../../../packages/core/test/session-compaction-validation-0032.test.ts) | Resposta fora do template, truncada e sem evento terminal recusadas com `invalid`; resumo no template publicado; término `unknown` aceito; resumo anterior, época e fronteira preservados na falha; caminho automático e recuperação por estouro seguem publicando |

O marcador `failing` que a Fase 0 deixou na regressão do resumo de 38 caracteres foi removido: a asserção do comportamento desejado passa a ser a asserção normal do teste.

### Fixture

O harness da Fase 0 serve, a partir de agora, uma resposta no template para a compactação, com o marcador do plano dentro das seções de estado. O cenário `defect-short-summary` virou o controle `control-invalid-summary`: a mesma resposta de 38 caracteres é recusada com `400` e `kind` `invalid`, a fronteira publicada antes continua valendo e nenhuma fronteira nova aparece. O cenário novo `control-invalid-termination` termina a resposta do provedor com `length` e registra a mesma recusa sem fronteira.

| Cenário | Resultado observado |
| --- | --- |
| `control-window` | `204`, uma chamada ao provedor, fronteira com o resumo no template, e o turno seguinte com o resumo, a cauda e a atualização de contexto de sistema, sem a cabeça resumida |
| `control-invalid-summary` | `400`, `kind` `invalid`, uma chamada ao provedor, uma fronteira, que é a publicada antes da tentativa |
| `control-invalid-termination` | `400`, `kind` `invalid`, término `length`, uma chamada ao provedor, nenhuma fronteira |

### Limites

- A prova é do checkout, sem release nativa candidata. A versão reportada pela autoridade é `local`.
- A recusa do histórico vazio atinge também a conversa triviais cujo resumo legítimo não carrega nenhum fato. O operador recebe a recusa e pode repetir a compactação.
- O motivo tipado chega à TUI como `invalid`, sem a distinção entre forma e término. A distinção fina depende do registro de operação da Fase 2.
- O caminho automático e a recuperação por estouro seguem sem validação, por decisão de escopo e pelo efeito de uma recusa nesses caminhos.

## Fase 2 — Registrar a operação sem alterar a janela do runner

- [x] Manter o POST síncrono e o 204 como confirmação de conclusão. Acrescentar uma identidade de intenção opcional para clientes atuais e uma leitura de resultado por sessão e operação. O cliente novo gera e guarda o ID, a sessão e a autoridade de destino antes do envio. O servidor gera um ID quando o cliente antigo não fornece um. Distinguir esse ID durável do token de posse do coordenador e do ID da mensagem de fronteira.
- [x] Reservar a identidade e registrar a decisão de admissão sob a autoridade da sessão. Um pedido repetido para a mesma sessão e parâmetros consulta o resultado original, inclusive uma recusa registrada. Sessão ou parâmetros conflitantes devolvem conflito. Uma operação em andamento pode ser consultada como `running` e a repetição do POST recebe um conflito tipado como operação em curso. O POST só retorna 204 quando houver conclusão. Distinguir sessão ausente, operação ausente e servidor sem contrato de consulta.
- [x] Projetar `running`, `completed`, `failed` e `cancelled` em um registro de operação separado da fronteira. Guardar escopo da sessão e da autoridade, timestamps, causa tipada sem texto bruto do provedor e referência à mensagem concluída. Recusas antes da posse continuam sem linha de compactação na transcrição. Reter o recibo mínimo durante a vida da sessão e removê-lo ao excluir a sessão.
- [x] Fazer a transição para `completed` e a publicação da única mensagem de fronteira serem atômicas. Verificar posse e cancelamento no ponto de commit, sem intervalo em que um dono removido ainda possa publicar. Usar eventos versionados para reproduzir o resultado no replay. `Ended` histórico continua produzindo sua fronteira e `Started` histórico sem identidade de operação não cria recibo `running`. Estado de progresso e saídas inválidas ficam fora de `latestCompaction`, da remontagem do resumo anterior e do corpo enviado ao modelo.
- [x] Preservar a aquisição exclusiva por Session ID, a recusa de filha em delegação ativa e a resolução da Location no momento da execução. Validar limites da leitura, undo e mudanças de Location concorrentes. Manter prompts admitidos no inbox e seus wakes elegíveis para o dreno depois da compactação. Provar paralelismo entre sessões diferentes e a preservação do orçamento de passos.
- [x] Usar a interrupção associada ao dono atual. Cancelamento antes do commit deixa uma operação terminal sem fronteira nova. Interrupção tardia conserva a conclusão e não atinge o próximo turno. Especificar o que acontece se o transporte encerrar o handler e testar esse caso separadamente da interrupção explícita.
- [x] Ao recuperar a autoridade após crash, marcar como interrompidos os registros `running` cujo dono desapareceu, sem nova chamada ao provedor. Executar essa recuperação após confirmar a posse exclusiva do banco e antes de admitir nova execução para a sessão. Se o commit final já ocorreu, devolver a conclusão. Cobrir DB antigo e replay de eventos antigos, sem revalidar retroativamente resumos publicados.
- [x] Atualizar os contratos de Schema, Protocol e Server afetados. Gerar os clientes com `bun run generate` em `packages/client` e usar o gerador do SDK legado quando a superfície dele mudar. Registrar a decisão de storage na ADR de contexto aplicável. Para alterações em fontes incorporadas, atualizar a ADR da família, regenerar e verificar o catálogo e executar a checagem de arquitetura.

**Entrega.** A operação tem uma identidade consultável e um único desfecho. Apenas o commit de um resumo válido muda a fronteira.

O recibo vive na tabela nova `session_operation`, com chave estrangeira e
cascata sobre a sessão. A decisão de armazenamento está na ADR 0033.

### Identidade da operação

A sessão tem três identidades, e a fase mantém as três separadas.

| Identidade | Quem a cria | Onde vale | Para que serve |
| --- | --- | --- | --- |
| Identidade da intenção | o cliente, antes do envio; o servidor cria uma quando o cliente antigo não envia | o pedido, o recibo e a leitura | reconciliar um pedido cujo horário se perdeu |
| Token de posse do coordenador | o coordenador do processo | o dreno do processo | interromper o dono atual |
| ID da mensagem de fronteira | o resumidor | a mensagem publicada | identificar a fronteira |

A identidade da intenção é o parâmetro `operationID` do POST de compactação,
opcional para o cliente atual. O cliente novo a cria, guarda com a sessão e a
autoridade de destino, e a envia; o servidor cria uma quando o cliente antigo
não fornece. A leitura do resultado é a rota `GET
/api/session/:sessionID/operation/:operationID`.

### Reserva e repetição

A reserva é a decisão de admissão, e ela acontece antes da exclusão da sessão
e antes da posse do coordenador. É um `INSERT` com conflito ignorado: só o
primeiro pedido vence a identidade.

| Pedido | Resposta |
| --- | --- |
| Mesma identidade, mesma sessão, mesmos parâmetros, operação concluída | 204, sem nova chamada ao provedor |
| Mesma identidade, mesma sessão, mesmos parâmetros, operação recusada | a recusa original, com a causa tipada |
| Mesma identidade, mesma sessão, mesmos parâmetros, operação em andamento | 409 com `kind` `running` |
| Mesma identidade, outra sessão | 409 com `kind` `conflict` |
| Mesma identidade, outros parâmetros | 409 com `kind` `conflict` |

Os parâmetros são o motivo da compactação e o modelo da sessão no momento do
pedido. Trocar o modelo entre duas tentativas com a mesma identidade é, por
isso, um conflito: o pedido original não descreve o pedido repetido.

O POST só devolve 204 quando há conclusão. A leitura distingue três casos: a
sessão ausente responde `SessionNotFoundError`, a operação ausente responde
`OperationNotFoundError` e um servidor sem a rota de consulta não responde
com nenhum dos dois, o que o cliente reconhece pela forma da resposta.

### Desfechos e recibo

O recibo é separado da fronteira: ele não é uma linha da transcrição e uma
recusa antes da posse não produz linha de compactação.

| Estado | Causa | Fronteira |
| --- | --- | --- |
| `running` | a operação foi admitida e não terminou | nenhuma |
| `completed` | sem causa | a mensagem de fronteira, referenciada no recibo |
| `failed` | `busy`, `empty`, `unavailable`, `ambiguous`, `delegated`, `failed`, `lost` ou `invalid` | nenhuma |
| `cancelled` | `canceled` | nenhuma |

O recibo guarda o escopo da sessão e da autoridade, os carimbos de tempo, a
causa tipada sem o texto bruto do provedor e a referência à mensagem
concluída. Ele vive com a sessão e some com ela.

### Atomicidade do commit

A transição para `completed` e a publicação da única mensagem de fronteira
são a mesma transação: o projetor do evento `Compaction.Ended` escreve o
recibo e a mensagem antes do commit do evento. Uma fronteira sem o recibo que
a concluiu não existe, e um recibo sem a fronteira que concluiu também não.

A posse é lida no ponto de commit, imediatamente antes da publicação, e a
publicação é ininterruptível: um dono que perdeu a sessão não publica, e uma
interrupção tardia não desfaz uma fronteira já comprometida.

Os eventos históricos continuam valendo: um `Ended` sem identidade publica a
sua fronteira e não cria recibo, e um `Started` sem identidade de operação
não cria recibo `running`. O estado de progresso e as saídas inválidas ficam
fora de `latestCompaction`, da remontagem do resumo anterior e do corpo
enviado ao modelo.

### Recuperação

A recuperação marca como interrompidos os registros `running` que não são a
operação admitida, sem nova chamada ao provedor. Ela roda depois da posse
exclusiva da sessão e antes da execução. Um commit final já ocorrido
permanece `completed`, e um recibo de uma tentativa abandonada pelo
transporte vira `cancelled` na próxima admissão da sessão.

### Interrupção e transporte

A interrupção explícita usa o dono atual: o pedido sobrevive à interrupção do
dono e escreve o recibo terminal `cancelled`, sem fronteira nova.

O fechamento do transporte é outro caso, e o plano pede que seja especificado
à parte. O transporte encerra o handler, o pedido morre com ele e o dono
morre junto: nenhuma das duas fibras escreve o recibo terminal. A tentativa
abandonada fica `running` até a próxima admissão da sessão, e a recuperação a
marca como interrompida. O cliente que perdeu a resposta descobre o desfecho
pela leitura do recibo, nunca pela resposta perdida.

### Regressões automatizadas

| Regressão | Arquivo | O que fixa |
| --- | --- | --- |
| Ciclo do recibo | [Operação da compactação](../../../../packages/core/test/session-operation-0032.test.ts) | conclusão com a fronteira, escopo e autoridade, repetição idempotente, operação em andamento, conflitos de sessão e de parâmetros, recusa com causa, cancelamento, recuperação do registro abandonado, fronteira histórica sem identidade, remoção com a sessão, sessões independentes e elegibilidade do inbox depois da compactação |
| Interrupção e transporte | [Operação da compactação](../../../../packages/core/test/session-operation-0032.test.ts) | cancelamento explícito deixa a operação terminal sem fronteira; o fechamento do transporte deixa a tentativa abandonada para a recuperação |
| Contrato HTTP | [Cobertura das rotas](../../../../packages/opencode/test/server/httpapi-exercise/index.ts) | a rota da operação responde 404 para sessão ausente e para operação ausente |
| Identidade do cliente | [Intenção da operação](../../../../packages/tui/test/routes/session-operation-0032.test.ts) | a identidade criada pelo cliente carrega a sessão e a autoridade, e cada intenção tem a sua |

### Fixture

O harness ganhou o cenário `control-operation`, que usa a TUI do checkout: o
cliente cria a identidade, a envia no POST, e o cenário lê o recibo pela
rota nova.

| Verificação | Resultado observado |
| --- | --- |
| Identidade no pedido | o POST do cliente leva `operationID=op_...` |
| Recibo | `200`, estado `completed`, com a referência da mensagem de fronteira e o carimbo de conclusão |
| Repetição | o POST repetido com a mesma identidade responde `204` e não chama o provedor |
| Conflito de sessão | a mesma identidade em outra sessão responde `409` com `kind` `conflict` |
| Operação em andamento | a mesma identidade durante a execução responde `409` com `kind` `running` |

### Limites

- A prova é do checkout, sem release nativa candidata. A versão reportada pela autoridade é `local`.
- A recuperação pressupõe a posse exclusiva do banco, como a instalação Native. Dois autores sobre o mesmo banco ao mesmo tempo não são um cenário qualificado.
- O fechamento do transporte deixa a tentativa abandonada como `running` até a próxima admissão da sessão. O cliente que perdeu a resposta lê `running` nesse intervalo.
- A mudança de modelo entre duas tentativas com a mesma identidade é um conflito. O cliente que quer um resumo com outro modelo precisa de uma identidade nova.
- A tela ainda não mostra a operação: a Fase 3 trata a linha, o indicador e a reconciliação.

## Fase 3 — Mostrar a operação na tela em uso

- [x] Integrar a linha de compactação à rota real de sessão e às fontes ativa e paginada do `sync`. Renderizar estado e resumo de forma explícita, com chave estável. Fazer o histórico exibir compactações V2 já concluídas sem converter a linha em mensagem fictícia do usuário ou do assistente. Verificar agrupamento, navegação, ações de mensagem e renderização do divisor V1.
- [x] Mostrar a intenção imediatamente ao enviar e o spinner após admissão, com alternativa estática para animações desativadas. Atualizar o rascunho durante o stream e identificá-lo como parcial. Apresentar a conclusão na linha e marcar a fronteira somente após o commit. Mostrar falha ou cancelamento com causa visível e remover texto parcial da linha terminal.
- [x] Dar mensagens acionáveis para falta de material novo, sessão ocupada, delegação, modelo indisponível, janela ou orçamento incompatível, resposta inválida e falha do provedor. Tratar perda de transporte como resultado pendente de reconciliação.
- [x] Vincular atualizações, avisos e efeitos sobre diálogos à sessão e à intenção que os originaram. Preservar viewport, foco, seleção, rascunho do compositor e leitura paginada durante eventos, navegação entre sessões e crescimento do resumo.

**Entrega.** Na TUI, é possível distinguir envio, execução, conclusão, recusa, falha e cancelamento, inclusive ao reabrir uma sessão.

A linha da compactação é uma linha do transcript, e não um turno da
conversa. Ela carrega o estado da operação e o corpo correspondente: o
resumo aceito, o rascunho parcial ou a causa tipada da recusa.

### A linha da compactação

| Elemento | Decisão |
| --- | --- |
| Identidade | a identidade da intenção do operador (`op_…`) quando a operação tem uma; a identidade da mensagem de fronteira quando a compactação é automática |
| Estado | `intent`, `running`, `completed`, `failed`, `cancelled`, `pending` |
| Corpo | o resumo aceito, o rascunho do stream marcado como parcial, ou a causa tipada com a ação que o operador pode tomar |
| Chave | a identidade da linha, estável do envio ao desfecho |

Os seis estados não são verbos da interface: `intent` é a linha que
aparece quando o pedido sai, antes de a autoridade admitir a operação;
`running` é a execução, com o rascunho do provedor; `completed` é a
fronteira publicada; `failed` e `cancelled` são os desfechos terminais
com causa visível; `pending` é o desfecho desconhecido, quando o
transporte perde a resposta. A linha terminal não conserva texto parcial:
o desfecho substitui o rascunho.

### As fontes da linha

A linha chega por duas fontes, e as duas produzem a mesma linha.

| Fonte | Caminho |
| --- | --- |
| Ativa | `session.next.compaction.started`, `.delta`, `.ended`, `.failed` e `.cancelled`, tratados no `sync` |
| Paginada | a mensagem de compactação da lista V2, adaptada pelo `sync` sem virar turno de usuário nem de assistente |

A adaptação da fonte paginada devolve uma linha com a parte de compactação
que a rota V1 já produz, e a rota de sessão a renderiza com
`CompactionLine`. A linha não entra no agrupamento, porque não é parte de
uma mensagem de assistente, e a divisor da rota V1 continua como estava: ele
pertence a uma mensagem de usuário, e a linha V2 é uma linha própria.

### Causas e mensagens

A autoridade devolve a causa tipada da recusa, e a linha a transforma em uma
ação.

| Causa | Mensagem |
| --- | --- |
| `empty` | não há material novo para resumir |
| `busy` | a sessão está ocupada; a espera pelo turno atual |
| `delegated` | a sessão tem trabalho delegado; a compactação é do dono do trabalho |
| `unavailable` | nenhum modelo pode resumir a sessão |
| `ambiguous` | a janela da sessão não está disponível |
| `invalid` | o resumo não seguiu o template e nenhuma fronteira foi publicada |
| `failed` | o provedor falhou ao escrever o resumo |
| `canceled` | a compactação foi cancelada antes da publicação |
| `lost` | a sessão mudou de dono antes da publicação |
| `conflict` | a identidade do pedido pertence a outra tentativa |

O conflito de posse e o de delegação devolviam a mesma resposta na Fase 2.
O servidor agora nomeia a causa no campo `kind` do conflito, o que torna a
mensagem acionável sem mudar o contrato do protocolo.

### Perda de transporte

A inferência que comparava a página de mensagens antes e depois do pedido
saiu: ela perdia uma fronteira fora da primeira página, atribuía a
publicação de outra origem a este pedido e aceitava qualquer fronteira
quando a primeira leitura falhava. A perda de transporte deixa a linha
`pending`, e a linha é resolvida pelo evento `Compaction.Ended`, que
chega pelo fluxo de eventos mesmo quando a resposta HTTP se perde. A
reconciliação conclusiva, que consulta o recibo da operação pelo ID
guardado, é o escopo da Fase 4.

### Regressões automatizadas

| Regressão | Arquivo | O que fixa |
| --- | --- | --- |
| Ciclo da linha | [Linha da compactação](../../../../packages/tui/test/routes/session-compaction-line-0032.test.tsx) | a fonte ativa vira uma linha só, o rascunho cresce e some no desfecho, a recusa carrega a causa e a intenção aparece antes da admissão |
| Fontes da linha | [Linha da compactação](../../../../packages/tui/test/routes/session-compaction-line-0032.test.tsx) | a página paginada conserva a fronteira fora da primeira página |
| Tela da linha | [Linha da compactação](../../../../packages/tui/test/routes/session-compaction-line-0032.test.tsx) | a execução mostra o rascunho como parcial, a conclusão mostra o resumo e a recusa mostra a causa |
| Mensagens acionáveis | [Linha da compactação](../../../../packages/tui/test/routes/session-compaction-line-0032.test.tsx) | cada causa tem uma mensagem, e a recusa da autoridade carrega o seu tipo |
| Linha no histórico | [Tela da compactação](../../../../packages/tui/test/routes/session-compaction-0032.test.tsx) | a compactação V2 concluída vira linha do transcript e aparece na página paginada, sem virar turno de usuário nem de assistente |

Os dois marcadores `failing` que a Fase 0 deixou na regressão da tela
foram removidos: a linha chega ao transcript.

### Fixture

O harness da Fase 0 ganhou dois controles no lugar dos defeitos que a fase
corrige: `control-indicator`, que observa a execução com o rascunho
parcial, e `control-summary`, que observa a fronteira na sessão viva e na
sessão reaberta. Os quatro cenários de reconciliação deixaram de inferir o
desfecho pela diferença de páginas e passaram a observar a linha.

| Cenário | Resultado observado |
| --- | --- |
| `control-indicator` | a execução aparece com o rótulo do estado e o rascunho parcial, e a fronteira é publicada ao fim |
| `control-summary` | a fronteira e o resumo aparecem na sessão viva e na sessão reaberta |
| `control-reconciliation-lost-response` | a resposta perdida não esconde a fronteira, e o cliente não declara uma publicação que não provou |
| `control-reconciliation-outside-page` | a fronteira fora da primeira página ainda chega ao transcript |
| `control-reconciliation-foreign` | a fronteira de outra origem não é atribuída a este pedido, e a linha fica pendente |
| `control-reconciliation-first-query` | a leitura que falha não vira uma declaração sobre este pedido |

### Limites

- A prova é do checkout, sem release nativa candidata. A versão reportada
  pela autoridade é `local`.
- A linha de uma recusa e a linha pendente vivem no store vivo da sessão.
  Elas não têm registro durável, porque a recusa não publica fronteira, e
  por isso não sobrevivem à reabertura da sessão.
- A linha pendente só é resolvida por um evento. A reconciliação que consulta
  o recibo da operação é o escopo da Fase 4.
- A recuperação pós-crash marca o recibo como cancelado, e o cancelamento
  recuperado não é publicado como evento. Um cliente que sobreviveu ao
  fechamento do transporte mantém a linha pendente até a reconciliação.
- A causa da recusa chega ao servidor como o campo `kind` do erro. Um
  servidor anterior à Fase 3 nomeia a sessão ocupada e a delegação da mesma
  forma, e a TUI mostra a mensagem genérica do erro.

## Fase 4 — Reconciliar resposta, eventos e snapshots

- [x] Remover a inferência baseada na diferença entre páginas de mensagens. Ao perder HTTP, consultar a operação original na mesma autoridade pelo ID guardado. Enquanto a leitura estiver indisponível, apresentar estado desconhecido e evitar reenvio automático. Um resultado de operação ausente em uma sessão existente permite retry explícito com o mesmo ID, pois a reserva no servidor impede dupla admissão mesmo se a primeira requisição ainda chegar. Após tentativa terminal, nova execução exige nova ação explícita e nova identidade.
- [x] Entregar progresso transitório por operação, com revisão ou offset que permita ignorar duplicatas e detectar lacunas. Limitar frequência e tamanho das atualizações e evitar gravação em disco por delta. Ao reconectar durante execução, reconstruir o estado a partir do resultado consultável e retomar o texto via atualização cumulativa ou snapshot de progresso. Se o rascunho estiver indisponível, mostrar apenas o estado em andamento até a próxima atualização utilizável.
- [x] Reconciliar snapshot, SSE e paginação pela mesma identidade. Uma transição terminal prevalece sobre eventos atrasados de início ou progresso. O evento terminal substitui o rascunho pelo resumo completo ou pela falha. Uma mensagem histórica de fronteira e o recibo da mesma conclusão renderizam uma única linha.
- [x] Verificar cliente antigo com servidor novo e cliente novo com servidor antigo. A ausência do contrato de consulta no servidor antigo limita a confirmação após perda de resposta. Usar a rota legada somente após confirmar que a sessão é V1. Falha de consulta da operação, recusa V2 e versão incompatível deixam a operação sujeita às regras de reconciliação do V2.

**Entrega.** O cliente converge para o desfecho registrado em presença de eventos fora de ordem, reconexão, resposta perdida e comandos repetidos.

### A reconciliação pelo recibo

A inferência por diferença de páginas já tinha saído na Fase 3. O que a
Fase 4 acrescenta é a consulta do recibo da operação original na mesma
autoridade, pela identidade que o cliente guardou antes de o pedido sair. O
recibo é a autoridade do desfecho: o estado da operação, a causa da recusa
e a fronteira que uma conclusão publicou.

| Situação | Desfecho da linha |
| --- | --- |
| Resposta perdida, recibo `completed` | a linha conclui com o resumo aceito, lido da fronteira que o recibo nomeia |
| Resposta perdida, recibo `failed` | a linha conclui com a causa tipada do recibo |
| Resposta perdida, recibo `cancelled` | a linha conclui como cancelada |
| Resposta perdida, recibo `running` | a linha volta ao estado em andamento, com o texto que a autoridade publicou até ali |
| Resposta perdida, recibo ausente em sessão existente | a linha fica pendente e a identidade fica retentável |
| Leitura do recibo indisponível | a linha fica pendente, sem afirmar nada sobre a operação |
| Sessão ausente | a linha é removida e o cliente avisa que a sessão não existe |

Enquanto a leitura do recibo não responde, a linha mostra estado desconhecido
e o cliente não reenvia o pedido. Uma leitura que falha não diz nada sobre
a operação, e afirmar o contrário seria inventar um desfecho. O reenvio é
explícito: quando a autoridade confirma que nunca admitiu a intenção, a mesma
identidade fica retentável e o operador repete a compactação com ela. A
reserva da autoridade impede a dupla admissão mesmo se a primeira requisição
ainda chegar depois.

Uma tentativa que chegou a um desfecho gasta a identidade: a recusa e a
conclusão limpam a intenção guardada, e a próxima execução exige nova ação
explícita e nova identidade.

### O progresso transitório

O progresso do provedor é transiente e nunca é gravado em disco. A
autoridade o publica em atualizações limitadas, com revisão e deslocamento:
uma atualização por 100 ms ou por 4 000 caracteres, o que primeiro
aparecer. Cada atualização carrega a revisão da operação e o número de
caracteres publicados, o que permite ao cliente ignorar uma duplicata e
reconhecer uma lacuna. O texto publicado fica na memória do processo que
executa a compactação, e o recibo o serve enquanto a execução está viva. Uma
lacuna e uma reconexão durante a execução recuperam esse texto pelo recibo, e
o cliente mostra apenas o estado em andamento quando o texto não está
disponível.

### A convergência das três fontes

A mesma identidade liga o snapshot, o evento e a paginação. A linha terminal
prevalece sobre um início ou um progresso atrasado, e o evento terminal
substitui o rascunho pelo resumo completo ou pela falha. A mensagem histórica
da fronteira e o recibo da mesma conclusão renderizam uma única linha: a
página paginada conserva a identidade da intenção que a produziu, e a
reconciliação conclui a linha com o resumo aceito, em uma única mudança, para
ao mostrar uma conclusão sem o texto que a concluiu.

### Clientes e servidores de versões diferentes

O servidor cria a identidade quando o cliente antigo não envia uma, e a rota
do recibo é opcional para o cliente: um cliente antigo continua recebendo a
mesma resposta e o mesmo evento. Um cliente novo com um servidor antigo não
encontra a rota do recibo, e a perda de resposta fica sem confirmação. A rota
legada do resumo só é usada depois de confirmar que a sessão é V1, e a falha
da consulta da operação deixa a operação sujeita às regras de reconciliação
do V2.

### Regressões automatizadas

| Regressão | Arquivo | O que fixa |
| --- | --- | --- |
| Progresso da autoridade | [Operação da sessão](../../../../packages/core/test/session-operation-0032.test.ts) | a revisão e o deslocamento de cada atualização, o limite de frequência e de tamanho, e o progresso vivo servido sem ir ao disco |
| Reconciliação da linha | [Reconciliação da compactação](../../../../packages/tui/test/routes/session-compaction-reconcile-0032.test.tsx) | o desfecho do recibo, a causa da recusa, o texto em andamento, a espera de uma leitura que falha, o servidor sem a rota, a linha única entre o recibo e a fronteira, a conclusão que chega com o resumo, a duplicata ignorada, a lacuna e o terminal que prevalece |

### Fixture

O harness da Fase 0 deixou de inferir o desfecho pela diferença de páginas. O
cenário `control-reconciliation-lost-response` observa o recibo que o cliente
consulta, a fronteira que ele lê e o resumo que ele mostra, e espera pelo
resumo na tela, porque o cliente converge por leituras. Os cenários
`control-reconciliation-foreign` e `control-reconciliation-first-query`
passaram a observar a linha pendente e a espera da reconciliação. O proxy do
harness passou a aceitar faults e fixtures por prefixo, para alcançar a rota
do recibo, cuja identidade é aleatória.

### Limites

- A prova é do checkout, sem release nativa candidata. A versão reportada pela autoridade é `local`.
- O progresso vivo vive na memória do processo que executa a compactação. Um cliente que se reconecta a outro processo recebe o recibo sem o texto em andamento e mostra apenas o estado.
- A conclusão da reconciliação depende de a fronteira nomeada pelo recibo ainda existir. Uma fronteira removida deixa a linha concluída sem o resumo aceito.
- O recibo não distingue uma conclusão sem fronteira de uma fronteira que o cliente não conseguiu ler.
- A rota legada do resumo não tem recibo: a perda de resposta de uma sessão V1 continua sem confirmação.

## Fase 5 — Provar o fluxo integrado

- [x] Rodar as regressões focadas e `bun typecheck` nos diretórios dos pacotes afetados com Bun 1.4.2. Atualizar o harness existente para observar o fluxo de `/compact`, `/summarize` e do atalho na TUI do checkout. Conferir chamadas reais recebidas pelo provedor de fixture, eventos, recibo, paginação e a requisição do primeiro turno depois de cada desfecho relevante.
- [x] Exercitar dois envios com o mesmo ID, duas intenções concorrentes, outro Session ID em paralelo, prompt admitido durante compactação, troca de Location, cancelamento antes e depois do ponto de commit e falha do dreno seguinte. A chamada do resumo tem resultado próprio, independente do desfecho do dreno.
- [x] Injetar perda de resposta antes da admissão, depois da admissão e depois do commit. Cobrir também perda de SSE, replay fora de ordem, reconexão em andamento e restart com operação órfã. Contar chamadas ao provedor, fronteiras, recibos e linhas no transcript.
- [x] Exercitar sessão V2, mista e V1 confirmada, histórico acima de uma página, resumo anterior com cauda, sessão vazia e sessão já compactada sem material novo. Provar que sessão mista conserva histórico legível e usa apenas a janela V2 na chamada de resumo. Conferir o controle automático estimado e de recuperação por estouro.
- [x] Registrar neste plano o SHA, os comandos, resultados e limites da fixture. Atualizar a referência pública de comandos se o contrato mudar. Qualificação instalada exige autorização no escopo da release e usa o procedimento correspondente ao runtime identificado.

### Baseline registrado

| Item | Valor |
| --- | --- |
| SHA do checkout | `f4c0118dfd` com as mudanças da Fase 5 na árvore de trabalho |
| Bun | 1.4.2, pin de `packageManager` e do script de build nativo |
| Autoridade | Servida a partir do checkout, sem build de release. `/global/health` reporta a versão `local`. |
| Comando | `python3 positronic/tests/tui-harmonization-baseline.py --bun /home/bill/.bun/bin/bun --plan32` |
| Evidência | `/tmp/positronic-plan29-txkhbq08`, com `result.json`, `traffic.json`, `provider-calls.jsonl` e uma transcrição ANSI por cliente |
| Cenários | Trinta e três: os catorze das fases anteriores e os dezenove da Fase 5 |

O harness existente foi estendido, sem criar uma fixture paralela. O provedor de fixture passou a servir uma fila de cenários, para que duas compactações em paralelo tenham uma resposta cada. O proxy ganhou três recursos: a falha `detach`, que entrega o pedido à autoridade e fecha a conexão do cliente sem responder; o adiamento de eventos, que entrega o evento terminal antes dos eventos que o precedem; e o reinício da autoridade, que mata o processo e o sobe de novo na mesma porta e no mesmo banco, para produzir uma operação órfã.

### Defeito reproduzido e corrigido

| Defeito | Mecanismo observado | Correção | Evidência |
| --- | --- | --- | --- |
| A sessão V1 confirmada nunca era resumida | A rota V2 recusa com 400 e `kind` `empty` a sessão cuja história vive na projeção legada, e o cliente só consultava a rota legada depois de um 404. O pedido terminava sem chamada ao provedor, sem resumo e sem fronteira. | O cliente consulta a rota legada quando a rota V2 recusa com `empty` ou com 404, e a rota legada recusa a sessão que roda na projeção V2. A decisão ficou em `compactionNeedsLegacy`, com regressão própria, e a referência pública de `/compact` foi atualizada. | `control-v1-session` |

### Controles fixados

| Controle | Resultado | Evidência |
| --- | --- | --- |
| As três superfícies | `/compact`, `/summarize` e o atalho `<leader>c` usaram uma identidade cada, uma chamada ao provedor cada, três recibos concluídos e três fronteiras. | `control-command-surface` |
| Repetição com a mesma identidade | A segunda requisição devolveu o resultado original, sem nova chamada ao provedor, com um recibo e uma fronteira. | `control-duplicate-identity` |
| Duas intenções concorrentes | A segunda recebeu 409 com `kind` `busy`, não chegou ao provedor, e o recibo da recusa traz a causa `busy`. | `control-concurrent-intents` |
| Outro Session ID em paralelo | As duas sessões compactaram ao mesmo tempo, com duas chamadas ao provedor, um recibo e uma fronteira cada. | `control-parallel-session` |
| Prompt admitido durante a compactação | O prompt foi admitido enquanto a compactação possuía a sessão e rodou depois dela; a chamada do resumo veio primeiro. | `control-prompt-during-compaction` |
| Troca de Location | O pedido que carregava a Location de outro projeto resumiu a janela da própria sessão, com uma fronteira e um recibo. | `control-location-swap` |
| Cancelamento antes do ponto de commit | A interrupção anterior à publicação não deixou fronteira e o pedido foi recusado sem resumo. | `control-cancel` |
| Cancelamento depois do ponto de commit | A interrupção posterior deixou a fronteira e o recibo concluído, e nenhum evento de cancelamento. | `control-cancel-after-commit` |
| Falha do dreno seguinte | O resumo manteve o próprio resultado e a fronteira quando o turno seguinte falhou no provedor. | `control-drain-failure` |
| Perda de resposta antes da admissão | Nenhuma chamada ao provedor, nenhuma fronteira e nenhum recibo; o cliente anunciou que a autoridade não tem registro da intenção. | `control-loss-before-admission` |
| Perda de resposta depois da admissão | O recibo ficou `running` enquanto a operação corria e chegou a `completed` com uma fronteira e uma chamada ao provedor; o turno seguinte consumiu o resumo recuperado. | `control-loss-after-admission` |
| Perda de resposta depois do commit | O recibo nomeou a fronteira, a linha mostrou o resumo aceito e o turno seguinte consumiu o resumo; o cliente não afirmou uma publicação que não podia provar. | `control-loss-after-commit` |
| Perda de SSE | O reconnect leu a fronteira da história, e a linha ficou uma só, com o resumo aceito. | `control-sse-loss` |
| Replay fora de ordem | O evento terminal chegou antes do início e do progresso, e a linha continuou concluída, com uma fronteira e um recibo. | `control-out-of-order` |
| Reconnect em andamento | O reconnect repetiu nem o pedido nem a chamada ao provedor, e a fronteira foi publicada uma vez. | `control-reconnect-in-progress` |
| Restart com operação órfã | O registro que o processo morto deixou ficou `running`, e a admissão seguinte o fechou como `canceled`, sem nova chamada ao provedor para ele. | `control-restart-orphan` |
| Sessão V1 confirmada | A rota legada resumiu a sessão e publicou o resumo na projeção legada, e a rota V2 não publicou fronteira. | `control-v1-session` |
| Sessão mista | O resumo leu só a janela V2, e as mensagens legadas continuaram legíveis pela rota legada. | `control-mixed-session` |
| Sessão vazia | A rota V2 recusou com 400 e `kind` `empty`, a rota legada recusou com o mesmo motivo e a linha conservou a recusa, sem chamada ao provedor. | `control-empty-line` |
| Sessão já compactada sem material novo | O pedido recebeu 400 com `kind` `empty` e nenhuma chamada ao provedor, e a fronteira anterior ficou. | `control-compacted-no-material` |
| Histórico acima de uma página | Com 55 mensagens, a fronteira publicada ficou fora da primeira página lida e a transcrição mostrou a compactação mesmo assim. | `control-reconciliation-outside-page` |

### Regressões automatizadas

| Regressão | Casos | O que fixa |
| --- | --- | --- |
| `packages/core/test/session-operation-0032.test.ts` | 20 | A segunda intenção é recusada com a causa `busy` e o recibo a carrega; o resultado do resumo sobrevive à falha do dreno que vem depois. |
| `packages/core/test/session-compaction-budget-0052.test.ts` | 18 | O controle automático estimado não compacta abaixo do limiar, compacta acima dele, e a recuperação por estouro reconstrói o turno com o resumo e a cauda. |
| `packages/tui/test/util/compaction-legacy-0032.test.ts` | 3 | A decisão de pedir a rota legada depois de um 404 ou de uma recusa `empty`, e a recusa que pertence à rota V2. |
| `packages/tui/test/routes/session-compaction-surface-0032.test.tsx` | 2 | O atalho da compactação está ligado ao comando da compactação, e o leader tem um valor padrão. |

### Verificação

| Verificação | Resultado |
| --- | --- |
| `packages/core` com `bun test` | 1326 testes, 1317 passando e as mesmas 9 falhas pré-existentes |
| `packages/tui` com `bun test` | 1025 testes, 1024 passando, 1 ignorado e nenhuma falha |
| `bun typecheck` em `core` e `tui` | Limpo |
| `bun run check:arch` | Verde depois da regeneração do catálogo do fork |
| `bun run docs:capabilities:check` | Verde |

### Limites

- A prova é do checkout, sem release nativa candidata. A qualificação instalada exige autorização no escopo da release e usa o procedimento do runtime identificado.
- A perda de resposta, a perda de SSE, o replay fora de ordem e o restart são injetados pelo proxy e pelo reinício da autoridade, não por uma falha de rede real.
- O reinício mata a autoridade sem chance de fechar os registros que ela possuía, para produzir a operação órfã.
- A contagem das linhas do transcript é lida do viewport, e por isso só enxerga as linhas que a TUI pintou na tela.
- O histórico legado das sessões mista e V1 foi semeado direto no banco, e não por uma sessão que a rota legada criou.
- A sessão já compactada sem material novo só é recusada quando não sobra nenhuma atualização de sistema retida; com uma, a atualização retida ainda é material e a compactação roda de novo.
- O resumo da rota legada não tem recibo: o cliente não confirma o desfecho da rota legada com a mesma autoridade do recibo da operação V2.

### Revisão do código das fases 0 a 5

A revisão de todo o código criado ou modificado pelas fases 0 a 5 procurou defeitos no produto, na prova e na documentação. O que segue é o que a revisão encontrou, o que ela corrigiu e o que ela não cobre.

#### Defeitos do produto corrigidos

| Defeito | Onde | Correção |
| --- | --- | --- |
| O recibo ficava `running` quando o processo não possuía a sessão | `packages/core/src/session.ts` | A recusa publica o evento `Compaction.Failed` com a causa `unavailable`, e o recibo termina como `failed` em vez de esperar a próxima admissão da sessão. |
| O diálogo do comando não era fechado nas recusas | `packages/tui/src/routes/session/index.tsx` | O `dialog.clear()` passou para o `finally` do comando, e toda recusa fecha o diálogo. |
| Um delta de uma execução que começou antes do cliente mascarava a lacuna | `packages/tui/src/context/sync.tsx` | Uma revisão acima da primeira, sem linha observada, pede o texto inteiro à autoridade em vez de mostrar um rascunho que começa no meio. |
| A leitura do token de posse do dreno não tinha uso | `packages/core/src/session/operation.ts` | A leitura morta saiu, e o texto da recuperação passou a descrever o contrato real: a sessão tem um dono exclusivo, e todo outro registro em execução pertence a uma tentativa que não corre mais. |
| A documentação da linha dizia que a recusa não deixa linha | `packages/tui/src/util/compaction.ts` | O texto passou a dizer que a recusa não deixa fronteira durável, e que a linha vive na sessão aberta e não sobrevive à reabertura. |
| Treze asserções de tipo desnecessárias no validador | `packages/core/src/session/summary.ts` | As asserções que o lint marca como inúteis saíram. |

#### Prova corrigida

| Prova | Antes | Agora |
| --- | --- | --- |
| Os eventos atrasados | O teste esperava um tempo que já valia, então os eventos atrasados nunca eram aplicados e a garantia de que o desfecho terminal prevalece não era provada. | O teste espera o tempo que os eventos atrasados carregam, e a linha continua concluída. |
| As mensagens de recusa | Bastava ter mais de vinte caracteres e um ponto final, e uma frase genérica passaria. | Cada causa tem uma mensagem própria, e a mensagem nomeia o assunto da sua causa. |
| A revisão e o deslocamento do progresso | Uma única peça tornava as asserções verdadeiras para qualquer implementação. | A resposta chega em quarenta peças, e a revisão e o deslocamento acumulados são observados. |
| As duas sessões em paralelo | O cenário contava recibos e fronteiras, sem dizer qual resumo foi para qual sessão. | As duas fronteiras carregam marcadores diferentes, e nenhum resumo atravessa a sessão. |
| A recusa por sessão ocupada | A falha da primeira compactação sumia dentro de uma thread. | A thread reporta a falha, e o cenário falha com ela. |
| A afirmação de publicação | O cenário procurava uma frase que o cliente nunca escreve, e podia acusar uma causa legítima. | O cenário afirma a leitura do recibo, ou a ausência do anúncio de desfecho. |
| O provedor de fixture | A fila descartava a resposta que estava preparada. | A fila serve a primeira, e a resposta preparada espera a chamada seguinte. |
| O proxy de eventos | Os eventos adiados de uma conexão podiam ser enviados a outra, e o enquadramento dependia de LF e perdia o último bloco. | Os adiados pertencem à conexão que os recebeu, o proxy aceita CRLF e escreve o bloco que falta. |
| Os clientes do harness | Os clientes de todos os cenários ficavam vivos até o fim da corrida. | Cada cenário fecha os seus clientes. |
| A semente da regressão de validação | A semente não podia rodar de novo. | A semente apaga a janela anterior antes de semear. |

#### Limites da revisão

- A revisão leu o código e conferiu as verificações, mas ela não instalou release nativa: a prova continua sendo do checkout.
- O fluxo do comando na rota de sessão não tem regressão unitária própria: a prova vem do harness, que exercita as três superfícies contra a TUI do checkout.
- A recusa da rota legada mostra a mensagem da recusa do V2, e o contrato público da rota legada ainda não declara o motivo tipado da recusa, então a distinção fina entre as recusas do legado não chega ao cliente.
- As asserções de tipo inúteis que sobraram em arquivos anteriores ao plano não foram tocadas.

## Critérios de conclusão

- Resumo inválido, truncado ou somente parcial gera causa observável e preserva a fronteira anterior. Resumo válido e conciso pode ser aceito.
- Uma tentativa concluída produz uma única fronteira e uma única linha de desfecho. O próximo pedido V2 leva o resumo aceito, a cauda e o contexto de sistema aplicável. O trecho antigo continua disponível na transcrição paginada.
- A TUI exibe andamento e resultado na sessão correta em uso normal, ao paginar e ao reconectar. Uma conclusão recuperada pela consulta exata independe de em qual página a mensagem apareceu.
- Falha, cancelamento e respostas incertas deixam a operação reconciliável. Retry exato e recuperação pós-crash não repetem uma chamada ao provedor que já foi iniciada nem duplicam uma fronteira.
- A sessão V1 confirmada é resumida pela rota legada, e uma sessão V2 sem material conserva na linha a recusa da rota V2.
- As verificações focadas passam e o registro explicita quais resultados se aplicam ao checkout, à fixture e à release, conforme verificado.

## Registro de revisão

- **Revisão documental no checkout `58b8f7396e`.** Confirmados no código o descarte de mensagens de compactação V2 pelo adaptador da tela, a seleção de fronteira só pelo tipo da linha e a limitação da heurística de reconciliação à primeira página. Fixadas as decisões de manter o POST síncrono e separar o registro da operação da fronteira. As fases acima seguem pendentes de execução.
- **Fase 0 executada no checkout `cf832051af21e192ee8419898a49c123967adfd5`.** Harness novo `positronic/tests/plan32_phase0.py`, acionado pela flag `--plan32` do harness do Plano 30, com servidor, TUI, banco e provedor de fixture sob Bun 1.4.2 e marcadores sintéticos `plan32-previous-summary`, `plan32-head`, `plan32-tail`, `plan32-system` e `plan32-v1`. Os doze cenários passaram e a evidência ficou em `/tmp/positronic-plan29-7ukk4j9e`. Defeitos reproduzidos: o resumidor aceitou uma saída de 38 caracteres fora do template e a fronteira `manual` a publicou; a tela não mostrou indicador durante a chamada lenta; a fronteira concluída não apareceu na sessão viva, na reaberta nem na página antiga; a reconciliação perdeu a fronteira fora da primeira página de 50, atribuiu a fronteira de outra origem e transformou a falha 500 da primeira consulta em conjunto vazio. Controles fixados: seleção de janela V2 em sessão mista, correlação de resposta, eventos, projeção e próximo turno, resumo anterior com cauda, reconciliação de resposta perdida dentro da primeira página, cancelamento antes da publicação, 409 por posse concorrente e recusa sem chamada ao modelo quando falta material elegível. Regressões automatizadas com marcador `failing`: `packages/core/test/session-compaction-validation-0032.test.ts` (7 testes) e `packages/tui/test/routes/session-compaction-0032.test.tsx` (4 testes). Verificado com Bun 1.4.2: `packages/core` com 1281 testes e 10 falhas pré-existentes, idênticas às 10 da árvore sem a regressão nova (1274 testes); `packages/tui` com 993 testes, 992 passando, 1 ignorado e nenhuma falha; `bun typecheck` limpo em `core` e `tui`. Nenhum código de produção mudou, então o SDK e o catálogo do fork não foram regenerados. Limites: a prova é do checkout, sem release nativa candidata; a corrida entre as duas leituras da reconciliação é reproduzida por respostas de fixture, porque a corrida real não é determinística; a omissão da tela é lida por reconstrução do viewport a partir das escritas de cursor, porque o fluxo bruto de bytes perde caracteres sobrescritos; o defeito do indicador é observado com o provedor aberto e a espera de 30 segundos da fixture. As Fases 1 a 5 seguem pendentes de execução.
- **Fase 1 executada no checkout `95836c6e5bdf85f79f70ebe4c61e777affc9fd10`.** Validador novo em `packages/core/src/session/summary.ts`, com o `SUMMARY_TEMPLATE` movido para lá e as seções exigidas e os placeholders recusados lidos do próprio template; o texto entregue ao provedor continua byte a byte igual. O caminho `manual` valida a resposta antes de `Ended`: forma, hierarquia, objetivo, placeholders, histórico vazio e término. Termo aceito: `stop` e `unknown`; recusados: `length`, `content-filter`, `tool-calls`, `error` e a ausência do evento terminal, que é a conexão perdida. Motivo novo e tipado `invalid`, com 400 e `kind` `invalid` na rota HTTP, distinto de `failed`, `canceled`, `empty` e `unavailable`. O marcador `failing` da regressão da Fase 0 foi removido. Regressões: `packages/core/test/session-summary-validation.test.ts` (19 testes) e `packages/core/test/session-compaction-validation-0032.test.ts` (13 testes); a fixture da regressão de 0049 em `packages/core/test/session-compaction-budget-0052.test.ts` passou a servir um resumo no template, porque o texto solto que ela usava deixou de ser uma resposta aceitável. Fixture: o harness serve um resumo no template e tem os cenários `control-invalid-summary` e `control-invalid-termination`; os treze cenários passaram e a evidência ficou em `/tmp/positronic-plan29-yrp9jpjv`. Verificado com Bun 1.4.2: `packages/core` com 1306 testes, 1296 passando e as mesmas 10 falhas pré-existentes; `packages/tui` com 993 testes, 992 passando, 1 ignorado e nenhuma falha; `bun typecheck` limpo em `core`, `server` e `tui`; `check:arch` e `docs:capabilities:check` verdes. O catálogo do fork foi regenerado, porque a regressão de 0049 é fonte incorporada, e a ADR 0033 registra a mudança. Limites: a recusa do histórico vazio alcança a conversa triviais; o motivo chega à TUI como `invalid`, sem a distinção fina entre forma e término; o caminho automático e a recuperação por estouro seguem sem validação, por decisão de escopo. As Fases 2 a 5 seguem pendentes de execução.
- **Fase 3 executada no checkout `e9853532089066148960923f531e1dfa39bf89c6`.** A compactação manual ganhou uma linha própria no transcript da TUI, e a linha não é um turno de usuário nem de assistente. O modelo da linha está em `packages/tui/src/util/compaction.ts` (identidade, estado, causa, mensagem acionável, casamento e fusão das linhas), o renderizador em `packages/tui/src/routes/session/compaction-line.tsx`, e a integração nas fontes ativa e paginada do `sync` está em `packages/tui/src/context/sync.tsx`. Os estados da linha são `intent`, `running`, `completed`, `failed`, `cancelled` e `pending`. A fonte ativa trata `session.next.compaction.started`, `.delta`, `.ended`, `.failed` e `.cancelled`; a fonte paginada adapta a mensagem de compactação da lista V2, com a parte de compactação que a rota V1 já produz, e a fronteira concluída aparece na página paginada, fora da primeira página. A intenção aparece quando o pedido sai, antes da admissão da autoridade; o rascunho do provedor é mostrado e nomeado como parcial; a linha terminal não conserva texto parcial; a recusa mostra a causa tipada com a ação que o operador pode tomar. O servidor passou a nomear a causa no campo `kind` do conflito, o que separa a sessão ocupada da delegação sem mudar o contrato do protocolo. A inferência que comparava a página de mensagens antes e depois do pedido saiu: a perda de transporte deixa a linha pendente, e o evento `Compaction.Ended` a resolve quando chega. A regressões: `packages/tui/test/routes/session-compaction-line-0032.test.tsx` (10 testes) e os dois marcadores `failing` de `packages/tui/test/routes/session-compaction-0032.test.tsx` foram removidos. Fixture: o harness da Fase 0 trocou os defeitos `defect-no-indicator` e `defect-omitted-summary` pelos controles `control-indicator` e `control-summary`, e os quatro cenários de reconciliação passaram a observar a linha em vez da inferência; os catorze cenários passaram e a evidência ficou em `/tmp/positronic-plan29-pz9ypkl_`. Verificado com Bun 1.4.2: `bun typecheck` limpo em `tui` e `server`; `packages/tui` com 1006 testes, 1005 passando, 1 ignorado e nenhuma falha. Limites: a prova é do checkout, sem release nativa candidata; a linha de uma recusa e a linha pendente vivem no store vivo da sessão e não sobrevivem à reabertura; a linha pendente só é resolvida por um evento, e a reconciliação que consulta o recibo da operação é o escopo da Fase 4; o cancelamento recuperado pela recuperação pós-crash não é publicado como evento. As Fases 4 e 5 seguem pendentes de execução.
- **Fase 2 executada no checkout `20dbec847667f1c963ef07790c6a2826b30ba02e`.** A compactação manual ganhou identidade durável de intenção e recibo consultável. O contrato novo está em `packages/schema/src/session-operation.ts` (identidade, estado, causa e parâmetros), a reserva e as transições em `packages/core/src/session/operation.ts`, e o armazenamento na tabela nova `session_operation`, com migração `20261215202845_session_operation` e chave estrangeira com cascata. O POST de compactação aceita o parâmetro opcional `operationID`; a leitura do resultado é a rota nova `GET /api/session/:sessionID/operation/:operationID`. O servidor cria a identidade quando o cliente antigo não envia. A repetição com a mesma identidade e os mesmos parâmetros devolve o resultado original sem nova chamada ao provedor; outra sessão ou outros parâmetros devolvem 409 com `kind` `conflict`; uma operação em andamento devolve 409 com `kind` `running`. O `ConflictError` do protocolo ganhou o campo opcional `kind`, e o erro novo `OperationNotFoundError` distingue a operação ausente da sessão ausente. A transição para `completed` e a publicação da única mensagem de fronteira são a mesma transação, porque o projetor de `Compaction.Ended` escreve o recibo e a mensagem; a posse é lida no ponto de commit e a publicação é ininterruptível. Eventos `Compaction.Failed` e `Compaction.Cancelled` projetam as recusas e o cancelamento sem linha de compactação. O `Started` e o `Ended` históricos sem identidade continuam produzindo a fronteira e não criam recibo. A recuperação marca como interrompidos os registros `running` que não são a operação admitida, sem nova chamada ao provedor. O cliente da TUI cria a identidade, guarda com a sessão e a autoridade, e a envia no pedido; a rota nova do SDK legado e o cliente tipado foram regenerados. Regressões: `packages/core/test/session-operation-0032.test.ts` (15 testes), `packages/tui/test/routes/session-operation-0032.test.ts` (3 testes) e dois cenários novos na cobertura de rotas do pacote `opencode`. Fixture: o cenário `control-operation` do harness dirigiu a TUI do checkout e provou a identidade no pedido, o recibo concluído, a repetição sem nova chamada, o conflito de sessão e o conflito de operação em andamento. Verificado com Bun 1.4.2: `bun typecheck` limpo em `core`, `server`, `protocol` e `tui`; `check:arch` e `docs:capabilities:check` verdes; o catálogo do fork foi regenerado e verificado, e a ADR 0033 registra a decisão de armazenamento. Limites: a recuperação pressupõe a posse exclusiva do banco; o fechamento do transporte deixa a tentativa abandonada como `running` até a próxima admissão da sessão; a mudança de modelo entre duas tentativas com a mesma identidade é um conflito; a tela ainda não mostra a operação, que é o escopo da Fase 3. As Fases 3 a 5 seguem pendentes de execução.

- **Fase 4 executada no checkout `a04a82f4c7228d20f3f518511a79cf439cf74193`.** A reconciliação da compactação manual passou a consultar o recibo da operação original na mesma autoridade, pela identidade que o cliente guarda antes de o pedido sair. O recibo é a autoridade do desfecho: o estado da operação, a causa da recusa e a fronteira que uma conclusão publicou. Enquanto a leitura não responde, a linha mostra estado desconhecido e o cliente não reenvia o pedido; uma autoridade que confirma que nunca admitiu a intenção deixa a mesma identidade retentável, para um retry explícito; uma tentativa terminal gasta a identidade, e a próxima execução exige nova ação e nova identidade. O progresso do provedor passou a ser transitório: a autoridade o publica em atualizações limitadas por 100 ms e por 4 000 caracteres, cada uma com a revisão da operação e o número de caracteres publicados, e o texto publicado vive na memória do processo, nunca no disco, e o recibo o serve enquanto a execução está viva. O cliente ignora a duplicata, reconhece a lacuna e reconstrói o texto a partir do recibo. A linha terminal prevalece sobre o início ou o progresso atrasados, e o evento terminal substitui o rascunho pelo resumo completo ou pela falha; a fronteira histórica e o recibo da mesma conclusão renderizam uma única linha, e a reconciliação conclui a linha com o resumo aceito em uma única mudança, para não mostrar uma conclusão sem o texto que a concluiu. A rota legada do resumo só é usada depois de confirmar que a sessão é V1, e a falha da consulta da operação deixa a operação sujeita às regras de reconciliação do V2. O contrato novo está em `packages/schema/src/session-operation.ts` (o progresso vivo do recibo) e `packages/schema/src/session-event.ts` (a revisão, o deslocamento e a admissão no evento de delta), o registro vivo em `packages/core/src/session/operation.ts`, a publicação limitada em `packages/core/src/session/compaction.ts`, o recibo em `packages/core/src/session.ts`, e o modelo da linha em `packages/tui/src/util/compaction.ts` com a classificação do recibo em `packages/tui/src/util/compaction-reconcile.ts`. As regressões: `packages/core/test/session-operation-0032.test.ts` (18 testes) e `packages/tui/test/routes/session-compaction-reconcile-0032.test.tsx` (14 testes). Fixture: os cenários de reconciliação do harness passaram a observar o recibo e a linha pendente, e o proxy aceita faults e fixtures por prefixo para alcançar a rota do recibo, de identidade aleatória; os catorze cenários passaram e a evidência ficou em `/tmp/positronic-plan29-7b7_r7jm`. Verificado com Bun 1.4.2: `bun typecheck` limpo em `schema`, `core`, `server`, `protocol`, `client`, `sdk/js` e `tui`; `packages/tui` com 1020 testes, 1019 passando, 1 ignorado e nenhuma falha; `packages/core` com 1324 testes, 1315 passando e as mesmas 9 falhas pré-existentes; `check:arch` e `docs:capabilities:check` verdes; o catálogo do fork foi regenerado e verificado, e a ADR 0033 registra a decisão. Limites: a prova é do checkout, sem release nativa candidata; o progresso vivo vive na memória do processo que executa a compactação, e um cliente que reconecta a outro processo mostra apenas o estado; a conclusão depende de a fronteira nomeada pelo recibo ainda existir; o recibo não distingue uma conclusão sem fronteira de uma fronteira ilegível; a rota legada do resumo não tem recibo, e a perda de resposta de uma sessão V1 continua sem confirmação. A Fase 5 segue pendente de execução.

- **Fase 5 executada no checkout `f4c0118dfdf3a3cc55ae246f5f396b35f03cfff4`.** O harness existente foi estendido com dezenove cenários da Fase 5 e com três recursos que a prova precisava: a fila de cenários do provedor de fixture, para que duas compactações em paralelo tenham uma resposta cada; a falha `detach` do proxy, que entrega o pedido à autoridade e fecha a conexão do cliente sem responder; o adiamento de eventos, que entrega o evento terminal antes dos eventos que o precedem; e o reinício da autoridade, que mata o processo e o sobe de novo na mesma porta e no mesmo banco. Os trinta e três cenários passaram e a evidência ficou em `/tmp/positronic-plan29-txkhbq08`. A prova encontrou um defeito: a sessão V1 confirmada nunca era resumida, porque a rota V2 recusa com 400 e `kind` `empty` a sessão cuja história vive na projeção legada, e o cliente só consultava a rota legada depois de um 404, que a rota V2 nunca devolve para uma sessão que existe. O cliente passou a consultar a rota legada quando a rota V2 recusa com `empty` ou com 404; a recusa da rota legada devolve a recusa da rota V2 para a linha, e a linha do V2 com material nenhum continua mostrando a causa `empty`. A decisão ficou em `compactionNeedsLegacy`, com regressão própria, e a referência pública de `/compact` foi atualizada. Regressões: `packages/core/test/session-operation-0032.test.ts` (20 testes, com a segunda intenção recusada com a causa `busy` e o resultado do resumo sobrevendo à falha do dreno que vem depois), `packages/tui/test/util/compaction-legacy-0032.test.ts` (3 testes) e `packages/tui/test/routes/session-compaction-surface-0032.test.tsx` (2 testes); o controle automático estimado e a recuperação por estouro ficaram confirmados por `packages/core/test/session-compaction-budget-0052.test.ts` (18 testes). Verificado com Bun 1.4.2: `bun typecheck` limpo em `core` e `tui`; `packages/core` com 1326 testes, 1317 passando e as mesmas 9 falhas pré-existentes; `packages/tui` com 1025 testes, 1024 passando, 1 ignorado e nenhuma falha; `check:arch` e `docs:capabilities:check` verdes; o catálogo do fork foi regenerado e verificado, e a ADR 0033 registra a decisão. Limites: a prova é do checkout, sem release nativa candidata; as perdas, o adiamento e o restart são injetados pelo proxy e pelo reinício da autoridade; a contagem das linhas do transcript é lida do viewport; o histórico legado das sessões mista e V1 foi semeado direto no banco; a sessão já compactada sem material novo só é recusada quando não sobra nenhuma atualização de sistema retida; o resumo da rota legada não tem recibo. O plano 32 fica concluído.

- **Revisão do código das fases 0 a 5 executada no checkout `745c6f529496bb3386b5bbb576d5692420fdd252` com as correções da revisão na árvore de trabalho.** A revisão de todo o código criado ou modificado pelas fases 0 a 5 leu o produto, a prova e a documentação, e corrigiu seis defeitos do produto: o recibo de uma operação que o processo não consegue executar ficava `running` até a próxima admissão da sessão, mesmo com a autoridade conhecendo a recusa, e agora termina como `failed` com a causa `unavailable`; o comando da compactação pulava o fechamento do diálogo em toda recusa; um delta de uma execução que começou antes do cliente mascarava a lacuna e mostrava um rascunho que começa no meio, e agora pede o texto inteiro à autoridade; o texto da recuperação descrevia um contrato que o código não implementava; a leitura do token de posse do dreno não tinha uso; e a documentação da linha dizia que a recusa não deixa linha, quando a recusa não deixa fronteira durável. As treze asserções de tipo que o lint marca como inúteis no validador saíram. A prova foi corrigida onde podia passar pelo motivo errado: o teste dos eventos atrasados agora espera o momento que os eventos carregam, e a garantia de que o desfecho terminal prevalece fica provada; cada causa tem uma mensagem própria, e a mensagem nomeia o assunto da sua causa; a revisão e o deslocamento do progresso são observados com um resumo que chega em quarenta peças; as duas sessões em paralelo provam que cada uma guarda o seu resumo; a recusa por sessão ocupada não engole mais a falha da primeira compactação; a afirmação de publicação confere a leitura do recibo ou a ausência do anúncio de desfecho, em vez de uma frase que o cliente nunca escreve; o provedor de fixture não descarta mais a resposta preparada quando a fila é servida; o proxy guarda os eventos adiados da conexão que os recebeu e aceita o enquadramento CRLF; os clientes do harness fecham com o seu cenário; e a semente da regressão de validação pode rodar de novo. Verificado com Bun 1.4.2: `bun typecheck` limpo em `core` e `tui`; `packages/core` com 1329 testes, 1320 passando e as mesmas 9 falhas pré-existentes; `packages/tui` com 1025 testes, 1024 passando, 1 ignorado e nenhuma falha; o harness completo com os trinta e três cenários, com a evidência em `/tmp/positronic-plan29-4d_9loz_`; `check:arch` e `docs:capabilities:check` verdes; o catálogo do fork regenerado e verificado, e a ADR 0033 registra a revisão. Limites: a revisão não instalou release nativa, e a prova continua sendo do checkout; o fluxo do comando na rota de sessão continua sem regressão unitária própria, e a prova dele vem do harness; a recusa da rota legada mostra a mensagem da recusa do V2, porque o contrato público da rota legada ainda não declara o motivo tipado da recusa.
