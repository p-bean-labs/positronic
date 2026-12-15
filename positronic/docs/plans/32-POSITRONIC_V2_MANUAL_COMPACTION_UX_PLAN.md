# Plano 32 — Compactação manual V2: integridade do resumo e feedback na TUI

**Proposto em 2026-12-15.** Validar a saída do resumidor antes de avançar a fronteira de contexto e mostrar o início, o andamento e o resultado da compactação manual na TUI.

O Plano 30 separou a compactação V2 da rota legada e provou em fixture que a janela correta chega ao provedor e que o próximo turno usa o resumo e a cauda. A mesma fixture registrou que a TUI deixou de exibir o divisor. Na investigação posterior, três registros manuais tinham resumos de 2.139, 38 e 5.220 caracteres. As capturas mostravam mensagens de falha e de ausência de material, mas as respostas HTTP históricas estão indisponíveis. O comprimento de 38 caracteres justifica um caso de regressão. Seu tamanho, por si só, é insuficiente para determinar o conteúdo, o motivo do término ou qual tentativa gerou cada aviso. [Plano 30](30-POSITRONIC_ISSUES_0049_0052_PLAN.md)

O escopo é o comando manual V2 em `opencode serve`, incluindo `/compact`, `/summarize` e o atalho equivalente. A posse continua exclusiva por sessão, com o runner da Location efetiva e a mesma janela que o próximo turno consumiria. A compactação automática e o fluxo V1 entram como controles de regressão.

## Diagnóstico no checkout

| Área | Fato verificado | Implicação para o plano |
| --- | --- | --- |
| Saída do resumidor | `requestSummary` trata erros do stream e rejeita texto em branco. Um texto não vazio pode chegar a `Compaction.Ended` sem satisfazer o template. O LLM já oferece `Finish.reason`, que esse consumidor ignora. | Validar a estrutura e o término da chamada manual antes de publicar a fronteira. [Resumidor](../../../packages/core/src/session/compaction.ts#L247) · [Eventos do LLM](../../../packages/llm/src/schema/events.ts#L183) |
| Fronteira V2 | `Started` é durável, `Delta` é transitório e só `Ended` projeta a mensagem de compactação. `latestCompaction` escolhe a última linha de tipo `compaction`, sem filtro de estado. | Projetar o ciclo de vida fora das linhas que o leitor trata como fronteira. [Eventos](../../../packages/schema/src/session-event.ts#L467) · [Projetor](../../../packages/core/src/session/message-updater.ts#L389) · [Leitor](../../../packages/core/src/session/history.ts#L35) |
| TUI | A ação aguarda o POST e limpa o diálogo após o 204. O contexto `data` guarda `Ended`, mas a tela usa o `sync`. Seu adaptador de mensagens descarta tipos diferentes de `user` e `assistant`, inclusive na paginação. O divisor existente lê uma parte de compactação legada. | Ligar o ciclo de vida à tela efetivamente usada e fazer o histórico paginado renderizar mensagens de compactação V2. [Ação e divisor](../../../packages/tui/src/routes/session/index.tsx#L817) · [Contexto data](../../../packages/tui/src/context/data.tsx#L489) · [Adaptador de histórico](../../../packages/tui/src/context/sync.tsx#L115) |
| Resposta perdida | A TUI compara IDs de compactação em duas consultas ascendentes, limitadas à primeira página de 50 por padrão. Pode perder uma publicação fora da página ou atribuir à sua solicitação a compactação de outra origem. A falha na consulta inicial ainda vira um conjunto vazio. | Consultar o resultado exato pelo ID da intenção. [Heurística da TUI](../../../packages/tui/src/routes/session/index.tsx#L831) · [Lista de mensagens](../../../packages/server/src/handlers/session.ts#L376) |

### Referência do OpenCode

A cópia local em `~/Work/opencode-dev/` declara a versão 2.5.1 e está sem metadados Git. Nessa cópia, o inbox admite entradas de controle de compactação, o atualizador representa execução e desfecho como mensagens, e a TUI tem linhas dedicadas para fila e operação. Usar como referência o renderer e a distinção entre andamento e resultado. O Positronic mantém o POST síncrono e a recusa de sessão ocupada. Adotar fila mudaria tanto a ordem de execução quanto o significado da resposta HTTP. Se houver incorporação de código, identificar a origem por SHA e seguir a ADR 0001. [Estratégia de incorporação](../decisions/0001-fork-strategy.md)

## Fase 0 — Reproduzir os defeitos e fixar os controles

- [x] Usar o harness do Plano 30 com servidor, TUI, banco e provedor de fixture sob Bun 1.4.2. Registrar SHA e versão do artefato que atende à tela. Usar marcadores sintéticos no resumo anterior, trecho resumido, cauda, mensagens V1 e atualizações do contexto de sistema. [Harness](../../tests/tui_harmonization_phase6.py)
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
| O resumidor recusa um resumo de 38 caracteres fora do template | [Validação do resumo](../../../packages/core/test/session-compaction-validation-0032.test.ts) | Resumo no template aceito e publicado; resumo anterior e cauda fora da cabeça; erro do provedor; resumo em branco; posse perdida; sessão sem material elegível |
| Uma compactação V2 concluída vira linha da transcrição | [Tela da compactação](../../../packages/tui/test/routes/session-compaction-0032.test.tsx) | Turnos de usuário e assistente preservados; a compactação nunca vira turno fictício |

### Limites

- A prova é do checkout. Não houve release nativa candidata, e a versão reportada pela autoridade é `local`.
- O defeito da reconciliação com outra origem usa respostas de fixture para as duas leituras da reconciliação, porque a corrida real entre leituras não é determinística. A fronteira publicada por outra origem é real, do mesmo banco e da mesma autoridade.
- A omissão da tela é observada por reconstrução do viewport a partir das escritas de cursor do cliente. O fluxo bruto de bytes perde caracteres que um quadro seguinte sobrescreve, e por isso não serve para ler a tela.
- O defeito do indicador é observado com o provedor aberto e sem resposta final. O tempo de espera do provedor da fixture é de 30 segundos.
- A fase não observa a qualidade do resumo: o validador do template é matéria da Fase 1.

## Fase 1 — Validar a saída manual

- [ ] Alinhar o validador ao `SUMMARY_TEMPLATE`. Exigir a hierarquia e ordem de `Objective`, `Important Details`, `Work State` com `Completed`, `Active` e `Blocked`, `Next Move` e `Relevant Files`. Exigir objetivo preenchido e aceitar `(none)` nos campos em que o template o permite. Aceitar resumo conciso e variações equivalentes de Markdown. Reconhecer uma cerca externa, se suportada, sem contar cabeçalhos de trechos de código internos como seções.
- [ ] Rejeitar cancelamento, erro no stream e término conhecido por limite de saída, filtro ou estado incompatível com resumo. Definir, com fixtures das rotas suportadas, quando um término ausente ou `unknown` é aceitável. Distinguir esse caso de um protocolo que deveria ter enviado o evento terminal, mas perdeu a conexão. Cobrir um template completo seguido de `length` e outro seguido de erro.
- [ ] Rejeitar seções ausentes, placeholders do template, texto solto de 38 caracteres e a saída de falso histórico vazio reproduzida com entrada não vazia. O validador verifica forma e término. A preservação de fatos no resumo e no próximo turno é verificada com marcadores em fixtures representativas.
- [ ] Aplicar a validação ao caminho `manual` antes de `Ended`, pois o resumidor também atende ao fluxo automático e à recuperação por estouro. Dar à saída inválida um motivo tipado distinto de falha do provedor, cancelamento, falta de material e orçamento insuficiente. Manter o resumo anterior, a época e a fronteira quando a tentativa falhar. Fixar regressões da compactação automática e da recuperação por estouro, inclusive com provedores que reportam finalização de formas diferentes.

**Entrega.** Validação do Core coberta, com o próximo turno inalterado nas tentativas inválidas e livre para continuar com um resumo válido e conciso.

## Fase 2 — Registrar a operação sem alterar a janela do runner

- [ ] Manter o POST síncrono e o 204 como confirmação de conclusão. Acrescentar uma identidade de intenção opcional para clientes atuais e uma leitura de resultado por sessão e operação. O cliente novo gera e guarda o ID, a sessão e a autoridade de destino antes do envio. O servidor gera um ID quando o cliente antigo não fornece um. Distinguir esse ID durável do token de posse do coordenador e do ID da mensagem de fronteira.
- [ ] Reservar a identidade e registrar a decisão de admissão sob a autoridade da sessão. Um pedido repetido para a mesma sessão e parâmetros consulta o resultado original, inclusive uma recusa registrada. Sessão ou parâmetros conflitantes devolvem conflito. Uma operação em andamento pode ser consultada como `running` e a repetição do POST recebe um conflito tipado como operação em curso. O POST só retorna 204 quando houver conclusão. Distinguir sessão ausente, operação ausente e servidor sem contrato de consulta.
- [ ] Projetar `running`, `completed`, `failed` e `cancelled` em um registro de operação separado da fronteira. Guardar escopo da sessão e da autoridade, timestamps, causa tipada sem texto bruto do provedor e referência à mensagem concluída. Recusas antes da posse continuam sem linha de compactação na transcrição. Reter o recibo mínimo durante a vida da sessão e removê-lo ao excluir a sessão.
- [ ] Fazer a transição para `completed` e a publicação da única mensagem de fronteira serem atômicas. Verificar posse e cancelamento no ponto de commit, sem intervalo em que um dono removido ainda possa publicar. Usar eventos versionados para reproduzir o resultado no replay. `Ended` histórico continua produzindo sua fronteira e `Started` histórico sem identidade de operação não cria recibo `running`. Estado de progresso e saídas inválidas ficam fora de `latestCompaction`, da remontagem do resumo anterior e do corpo enviado ao modelo.
- [ ] Preservar a aquisição exclusiva por Session ID, a recusa de filha em delegação ativa e a resolução da Location no momento da execução. Validar limites da leitura, undo e mudanças de Location concorrentes. Manter prompts admitidos no inbox e seus wakes elegíveis para o dreno depois da compactação. Provar paralelismo entre sessões diferentes e a preservação do orçamento de passos.
- [ ] Usar a interrupção associada ao dono atual. Cancelamento antes do commit deixa uma operação terminal sem fronteira nova. Interrupção tardia conserva a conclusão e não atinge o próximo turno. Especificar o que acontece se o transporte encerrar o handler e testar esse caso separadamente da interrupção explícita.
- [ ] Ao recuperar a autoridade após crash, marcar como interrompidos os registros `running` cujo dono desapareceu, sem nova chamada ao provedor. Executar essa recuperação após confirmar a posse exclusiva do banco e antes de admitir nova execução para a sessão. Se o commit final já ocorreu, devolver a conclusão. Cobrir DB antigo e replay de eventos antigos, sem revalidar retroativamente resumos publicados.
- [ ] Atualizar os contratos de Schema, Protocol e Server afetados. Gerar os clientes com `bun run generate` em `packages/client` e usar o gerador do SDK legado quando a superfície dele mudar. Registrar a decisão de storage na ADR de contexto aplicável. Para alterações em fontes incorporadas, atualizar a ADR da família, regenerar e verificar o catálogo e executar a checagem de arquitetura.

**Entrega.** A operação tem uma identidade consultável e um único desfecho. Apenas o commit de um resumo válido muda a fronteira.

## Fase 3 — Mostrar a operação na tela em uso

- [ ] Integrar a linha de compactação à rota real de sessão e às fontes ativa e paginada do `sync`. Renderizar estado e resumo de forma explícita, com chave estável. Fazer o histórico exibir compactações V2 já concluídas sem converter a linha em mensagem fictícia do usuário ou do assistente. Verificar agrupamento, navegação, ações de mensagem e renderização do divisor V1.
- [ ] Mostrar a intenção imediatamente ao enviar e o spinner após admissão, com alternativa estática para animações desativadas. Atualizar o rascunho durante o stream e identificá-lo como parcial. Apresentar a conclusão na linha e marcar a fronteira somente após o commit. Mostrar falha ou cancelamento com causa visível e remover texto parcial da linha terminal.
- [ ] Dar mensagens acionáveis para falta de material novo, sessão ocupada, delegação, modelo indisponível, janela ou orçamento incompatível, resposta inválida e falha do provedor. Tratar perda de transporte como resultado pendente de reconciliação.
- [ ] Vincular atualizações, avisos e efeitos sobre diálogos à sessão e à intenção que os originaram. Preservar viewport, foco, seleção, rascunho do compositor e leitura paginada durante eventos, navegação entre sessões e crescimento do resumo.

**Entrega.** Na TUI, é possível distinguir envio, execução, conclusão, recusa, falha e cancelamento, inclusive ao reabrir uma sessão.

## Fase 4 — Reconciliar resposta, eventos e snapshots

- [ ] Remover a inferência baseada na diferença entre páginas de mensagens. Ao perder HTTP, consultar a operação original na mesma autoridade pelo ID guardado. Enquanto a leitura estiver indisponível, apresentar estado desconhecido e evitar reenvio automático. Um resultado de operação ausente em uma sessão existente permite retry explícito com o mesmo ID, pois a reserva no servidor impede dupla admissão mesmo se a primeira requisição ainda chegar. Após tentativa terminal, nova execução exige nova ação explícita e nova identidade.
- [ ] Entregar progresso transitório por operação, com revisão ou offset que permita ignorar duplicatas e detectar lacunas. Limitar frequência e tamanho das atualizações e evitar gravação em disco por delta. Ao reconectar durante execução, reconstruir o estado a partir do resultado consultável e retomar o texto via atualização cumulativa ou snapshot de progresso. Se o rascunho estiver indisponível, mostrar apenas o estado em andamento até a próxima atualização utilizável.
- [ ] Reconciliar snapshot, SSE e paginação pela mesma identidade. Uma transição terminal prevalece sobre eventos atrasados de início ou progresso. O evento terminal substitui o rascunho pelo resumo completo ou pela falha. Uma mensagem histórica de fronteira e o recibo da mesma conclusão renderizam uma única linha.
- [ ] Verificar cliente antigo com servidor novo e cliente novo com servidor antigo. A ausência do contrato de consulta no servidor antigo limita a confirmação após perda de resposta. Usar a rota legada somente após confirmar que a sessão é V1. Falha de consulta da operação, recusa V2 e versão incompatível deixam a operação sujeita às regras de reconciliação do V2.

**Entrega.** O cliente converge para o desfecho registrado em presença de eventos fora de ordem, reconexão, resposta perdida e comandos repetidos.

## Fase 5 — Provar o fluxo integrado

- [ ] Rodar as regressões focadas e `bun typecheck` nos diretórios dos pacotes afetados com Bun 1.4.2. Atualizar o harness existente para observar o fluxo de `/compact`, `/summarize` e do atalho na TUI do checkout. Conferir chamadas reais recebidas pelo provedor de fixture, eventos, recibo, paginação e a requisição do primeiro turno depois de cada desfecho relevante.
- [ ] Exercitar dois envios com o mesmo ID, duas intenções concorrentes, outro Session ID em paralelo, prompt admitido durante compactação, troca de Location, cancelamento antes e depois do ponto de commit e falha do dreno seguinte. A chamada do resumo tem resultado próprio, independente do desfecho do dreno.
- [ ] Injetar perda de resposta antes da admissão, depois da admissão e depois do commit. Cobrir também perda de SSE, replay fora de ordem, reconexão em andamento e restart com operação órfã. Contar chamadas ao provedor, fronteiras, recibos e linhas no transcript.
- [ ] Exercitar sessão V2, mista e V1 confirmada, histórico acima de uma página, resumo anterior com cauda, sessão vazia e sessão já compactada sem material novo. Provar que sessão mista conserva histórico legível e usa apenas a janela V2 na chamada de resumo. Conferir o controle automático estimado e de recuperação por estouro.
- [ ] Registrar neste plano o SHA, os comandos, resultados e limites da fixture. Atualizar a referência pública de comandos se seu contrato mudar. Qualificação instalada exige autorização no escopo da release e usa o procedimento correspondente ao runtime identificado.

## Critérios de conclusão

- Resumo inválido, truncado ou somente parcial gera causa observável e preserva a fronteira anterior. Resumo válido e conciso pode ser aceito.
- Uma tentativa concluída produz uma única fronteira e uma única linha de desfecho. O próximo pedido V2 leva o resumo aceito, a cauda e o contexto de sistema aplicável. O trecho antigo continua disponível na transcrição paginada.
- A TUI exibe andamento e resultado na sessão correta em uso normal, ao paginar e ao reconectar. Uma conclusão recuperada pela consulta exata independe de em qual página a mensagem apareceu.
- Falha, cancelamento e respostas incertas deixam a operação reconciliável. Retry exato e recuperação pós-crash não repetem uma chamada ao provedor que já foi iniciada nem duplicam uma fronteira.
- As verificações focadas passam e o registro explicita quais resultados se aplicam ao checkout, à fixture e à release, conforme verificado.

## Registro de revisão

- **Revisão documental no checkout `58b8f7396e`.** Confirmados no código o descarte de mensagens de compactação V2 pelo adaptador da tela, a seleção de fronteira só pelo tipo da linha e a limitação da heurística de reconciliação à primeira página. Fixadas as decisões de manter o POST síncrono e separar o registro da operação da fronteira. As fases acima seguem pendentes de execução.
- **Fase 0 executada no checkout `cf832051af21e192ee8419898a49c123967adfd5`.** Harness novo `positronic/tests/plan32_phase0.py`, acionado pela flag `--plan32` do harness do Plano 30, com servidor, TUI, banco e provedor de fixture sob Bun 1.4.2 e marcadores sintéticos `plan32-previous-summary`, `plan32-head`, `plan32-tail`, `plan32-system` e `plan32-v1`. Os doze cenários passaram e a evidência ficou em `/tmp/positronic-plan29-7ukk4j9e`. Defeitos reproduzidos: o resumidor aceitou uma saída de 38 caracteres fora do template e a fronteira `manual` a publicou; a tela não mostrou indicador durante a chamada lenta; a fronteira concluída não apareceu na sessão viva, na reaberta nem na página antiga; a reconciliação perdeu a fronteira fora da primeira página de 50, atribuiu a fronteira de outra origem e transformou a falha 500 da primeira consulta em conjunto vazio. Controles fixados: seleção de janela V2 em sessão mista, correlação de resposta, eventos, projeção e próximo turno, resumo anterior com cauda, reconciliação de resposta perdida dentro da primeira página, cancelamento antes da publicação, 409 por posse concorrente e recusa sem chamada ao modelo quando falta material elegível. Regressões automatizadas com marcador `failing`: `packages/core/test/session-compaction-validation-0032.test.ts` (7 testes) e `packages/tui/test/routes/session-compaction-0032.test.tsx` (4 testes). Verificado com Bun 1.4.2: `packages/core` com 1281 testes e 10 falhas pré-existentes, idênticas às 10 da árvore sem a regressão nova (1274 testes); `packages/tui` com 993 testes, 992 passando, 1 ignorado e nenhuma falha; `bun typecheck` limpo em `core` e `tui`. Nenhum código de produção mudou, então o SDK e o catálogo do fork não foram regenerados. Limites: a prova é do checkout, sem release nativa candidata; a corrida entre as duas leituras da reconciliação é reproduzida por respostas de fixture, porque a corrida real não é determinística; a omissão da tela é lida por reconstrução do viewport a partir das escritas de cursor, porque o fluxo bruto de bytes perde caracteres sobrescritos; o defeito do indicador é observado com o provedor aberto e a espera de 30 segundos da fixture. As Fases 1 a 5 seguem pendentes de execução.
