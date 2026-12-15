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

- [ ] Usar o harness do Plano 30 com servidor, TUI, banco e provedor de fixture sob Bun 1.4.2. Registrar SHA e versão do artefato que atende à tela. Usar marcadores sintéticos no resumo anterior, trecho resumido, cauda, mensagens V1 e atualizações do contexto de sistema. [Harness](../../tests/tui_harmonization_phase6.py)
- [ ] Correlacionar resposta HTTP, eventos, projeção e janela do próximo turno. Reproduzir como defeitos o aceite de saída curta fora do template, a falta de indicador numa chamada lenta e a omissão de um resumo concluído na tela, inclusive após reabertura e Page Up.
- [ ] Reproduzir a reconciliação incorreta com mais de 50 mensagens, resposta HTTP perdida após a publicação e outra compactação ocorrendo entre as leituras. Validar também a falha da primeira consulta.
- [ ] Fixar como controles os comportamentos que já funcionam. Conferir a seleção de janela V2 em sessão mista, o resumo anterior e a cauda, o cancelamento antes da publicação, o 409 por posse concorrente e a recusa sem chamada ao modelo quando faltar material elegível. Reusar evidência existente quando o contrato e o caminho exercitado forem os mesmos.

**Entrega.** Regressões que falham pelo mecanismo esperado e controles que registram as garantias atuais.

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
