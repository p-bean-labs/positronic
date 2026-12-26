# Issue 0049 — Compactação manual publica resumo falso de histórico vazio

| Campo | Valor |
| --- | --- |
| Status | **Aberta** — causa confirmada no incidente e reproduzida por HTTP em fixture isolada |
| Prioridade | Alta — o comando pode gravar um resumo enganoso ou parcial em uma sessão V2 ou mista |
| Owner e decisor | Bill Kopp |
| Aberta em | 2026-12-14 |
| Componentes | TUI, rota legada de compactação, histórico das sessões V2 |
| Contexto | [Plano 29 — Harmonização da TUI com o OpenCode](../plans/closed/29-POSITRONIC_TUI_HARMONIZATION_PLAN.md) |

## Relato e identificação

Em 14/12/2026, uma sessão relatada como tendo mais de 50 mil tokens exibiu “The conversation history is empty, so there is no prior context to summarize.” em uma parte de raciocínio. A parte de texto gravada continha as seções `Objective`, `Important Details`, `Work State` (`Completed`, `Active`, `Blocked`), `Next Move` e `Relevant Files`, todas preenchidas com `(none)`. O rodapé indicava `▣ Compaction · Grok 4.7 · 2.0s · 1.8K tokens`, com `Thought: 282ms`. O relato inicial atribuiu a saída à compactação automática. A identificação abaixo usa o registro persistido, pois as capturas de tela anexadas ao relato inicial estavam ilegíveis.

A leitura em modo somente leitura de `~/.positronic/runtime/data/opencode/opencode-local.db` identificou a sessão `ses_5a79cad4a6c248b3b316c73201e975b6` e a resposta `msg_274cdf44c001Mwt84bNEaW2AC5`. A parte de raciocínio durou 282 ms. Da criação do marcador à conclusão da resposta passaram 1.986 ms. O recibo soma 1.752 tokens, com 468 de entrada sem cache, 1.152 lidos do cache, 63 de saída e 69 de raciocínio. A TUI arredonda essa soma para 1.8K no rodapé. [Cálculo do rodapé](../../../packages/tui/src/routes/session/index.tsx#L1792)

| Hora local (UTC−03) | Evidência persistida |
| --- | --- |
| 10:45:37 | O V2 concluiu uma compactação automática. O evento `session.next.compaction.ended.1` de sequência 695 guardou 13.761 caracteres de resumo e 2.226 de histórico recente. |
| 10:46:23 | Foi criado o primeiro registro legado da sessão, um marcador de compactação com `auto: false`. Até esse ponto, havia 71 registros no histórico V2, sendo 6 de usuário, 38 de assistente e 27 de compactação. O histórico legado tinha zero mensagens anteriores. |
| 10:46:24–25 | O loop legado chamou `xai/grok-4.7` com `agent=compaction` pelo AI SDK e gravou uma resposta com `summary: true` e `finish: "stop"`. O log local `~/.positronic/runtime/data/opencode/log/opencode.log` registra a chamada e o ID da resposta nas linhas 530371–530378. |
| 10:49:18 | O V2 voltou a produzir seu próprio resumo, no evento de sequência 718, com 13.852 caracteres de resumo e 4.095 de histórico recente. |

O registro da sessão tem versão `local`, e o mesmo processo carregou o perfil de desenvolvimento deste checkout. O log histórico registra a chamada ao modelo e o runner, mas o corpo HTTP e a ação exata no cliente não foram capturados. O marcador `auto: false` estabelece que a operação foi manual.

## Causa

1. O compositor da TUI envia os turnos normais a `POST /api/session/:sessionID/prompt`. A ação **Compact session**, disponível como `/compact` e `/summarize`, chama `POST /session/:sessionID/summarize`, que cria um marcador legado e executa `promptSvc.loop` para o mesmo ID. A rota pública V2 para compactação manual já existe, mas responde `503 ServiceUnavailableError` porque `Session.compact` retorna `OperationUnavailableError`. [Compositor V2](../../../packages/tui/src/component/prompt/index.tsx#L1270) · [Ação da TUI](../../../packages/tui/src/routes/session/index.tsx#L817) · [Handler legado](../../../packages/opencode/src/server/routes/instance/httpapi/handlers/session.ts#L288) · [Serviço V2](../../../packages/core/src/session.ts#L614)
2. O loop legado usa `MessageV2.filterCompactedEffect`. Apesar do nome, esse leitor consulta `MessageTable`, que corresponde à tabela `message` legada. A projeção V2, incluindo seu resumo anterior, fica em `session_message`. No incidente, a janela legada continha apenas o marcador recém-criado. `processCompaction` retira esse marcador antes de chamar `select`, que recebe `[]` e devolve `head: []`. As mensagens V2 já estavam fora da janela quando o seletor foi chamado. [Loop legado](../../../packages/opencode/src/session/prompt.ts#L1206) · [Leitura legada](../../../packages/opencode/src/session/message-v2.ts#L435) · [Leitura V2](../../../packages/core/src/session/history.ts#L175) · [Seleção e montagem legadas](../../../packages/opencode/src/session/compaction.ts#L358)
3. O fluxo legado chama o modelo e grava a resposta mesmo quando a conversa serializada fica vazia e não há resumo anterior. O template compartilhado continua emitindo `<conversation>\n\n</conversation>`. A preparação da requisição legada acrescenta o prompt de sistema do agente `compaction`, mesmo quando recebe `system: []` do chamador. A resposta volta como mensagem legada, que a TUI exibe junto ao histórico V2 da sessão. [Template](../../../packages/core/src/session/compaction.ts#L209) · [Preparação do LLM](../../../packages/opencode/src/session/llm/request.ts#L57) · [Chamada e conclusão legadas](../../../packages/opencode/src/session/compaction.ts#L393) · [Histórico da TUI](../../../packages/tui/src/context/sync.tsx#L537)

O seletor legado devolve toda a entrada quando a faixa recente começa no índice zero. Neste caso, a entrada já chegou vazia. A hipótese de plugin é dispensável para explicar o incidente. O caminho padrão reproduziu o erro com o provedor local, e a busca nas configurações e nos plugins locais examinados não encontrou os hooks de substituição de prompt ou de transformação da janela. O runner automático V2 lê sua própria projeção e recusa uma primeira compactação sem conteúdo selecionado. A ocorrência não alterou a fronteira da projeção V2. [Seleção legada](../../../packages/opencode/src/session/compaction.ts#L223) · [Proteção no V2](../../../packages/core/src/session/compaction.ts#L225)

## Reprodução isolada

No checkout `8520d8b376`, com Bun 1.4.2, a fixture HTTP em SQLite em memória inseriu uma mensagem V2 de 208.032 caracteres e chamou a rota legada de resumo. Um provedor HTTP local capturou o corpo enviado pelo AI SDK. A mensagem de usuário continha `<conversation>\n\n</conversation>` e omitia o texto da mensagem V2. A rota retornou 200 e gravou a resposta controlada como resumo legado. A leitura V2 devolveu a mensagem original intacta. O controle, com uma mensagem legada no lugar da V2, enviou o texto ao mesmo provedor pela mesma rota. O teste temporário passou com 13 asserções.

Os testes existentes de compactação legada passaram (55, com um já desabilitado), assim como os três testes do prompt compartilhado no Core e o teste HTTP que confirma o 503 da compactação manual V2. [Suite legada](../../../packages/opencode/test/session/compaction.test.ts) · [Testes do Core](../../../packages/core/test/session-compaction.test.ts) · [Teste HTTP do V2](../../../packages/opencode/test/server/httpapi-session.test.ts#L650)

## Proposta de resolução

1. **Impedir resumos falsos na rota atual.** Se a sessão tem histórico durável e o runner selecionado não consegue ler a janela que precisa resumir, retornar um erro explícito antes da chamada ao modelo. Preservar a fronteira de compactação e não gravar resumo. Enquanto a compactação manual V2 estiver indisponível, a TUI deve informar essa condição e evitar a rota legada para sessões V2.
2. **Implementar a compactação manual V2 com o mesmo leitor da automática.** A operação deve usar a janela que o V2 usaria no próximo turno, incluindo o resumo anterior e o histórico recente quando existirem. Em sessões mistas, o servidor deve definir quais entradas pertencem a essa janela. A presença de mensagens legadas, por si só, é insuficiente para selecionar o runner.
3. **Verificar a requisição ao provedor e a projeção do próximo turno.** Exercitar a rota HTTP com sessões legadas, V2 e mistas. Capturar o corpo enviado ao provedor, conferir o contexto enviado e confirmar que o transcript original permanece disponível. Para uma janela indisponível, exigir zero chamadas ao modelo e zero resumos gravados.
4. **Registrar recusas para diagnosticar reincidências.** Incluir no log estruturado o ID da sessão, o runner, o tamanho da janela e o motivo da recusa. Manter o conteúdo da conversa fora desse registro.

**Critério de aceite.** Se a sessão tem histórico, a compactação manual entrega ao modelo a janela correta ou informa que não conseguiu obtê-la, sem publicar um resumo.

## Critérios de resolução

- [x] Identificar o caminho que gravou o resumo falso e demonstrar onde o histórico fica fora da requisição.
- [ ] Fazer a ação de compactação manual respeitar o runner e a projeção de cada sessão. Em sessões mistas, definir quais entradas compõem a janela e garantir que a operação não resuma apenas as mensagens legadas por acidente.
- [ ] Quando a operação não puder obter histórico resumível, sinalizar o motivo sem chamar o modelo com uma conversa vazia e sem gravar um resumo que possa ser tomado como válido.
- [ ] Cobrir a rota manual e o conteúdo recebido pelo provedor com sessões V2, legadas e mistas. Verificar que o histórico durável é preservado e que o próximo turno vê a projeção esperada.
