# Issue 0052 — Runner V2 compacta prematuramente o contexto do Grok 4.7

| Campo | Valor |
| --- | --- |
| Status | **Aberta** — causa identificada no runner V2 e correlacionada com o histórico persistido |
| Prioridade | Alta — compactações repetidas reduzem o histórico disponível e geram chamadas adicionais ao provedor |
| Owner e decisor | Bill Kopp |
| Aberta em | 2026-12-14 |
| Componentes | Runner V2, compactação automática, limites do catálogo de modelos |

## Relato e evidência

Em 14/12/2026, ao usar `xai/grok-4.7` com autenticação OAuth, o uso de contexto na TUI parecia estabilizar perto de 50 mil tokens. A xAI documenta uma janela de 500 mil tokens para o modelo. O cache local do catálogo, incluindo cópias anteriores ao incidente, registra `limit.context = 500000` e `limit.output = 500000`. [Ficha técnica do Grok 4.7](https://docs.grok.com/developers/models/grok-4.7)

A leitura em modo somente leitura da tabela `session_message` em `~/.positronic/runtime/data/opencode/opencode-local.db`, para a sessão `ses_5a79cad4a6c248b3b316c73201e975b6`, mostrou:

- 68 das 79 respostas V2 do Grok 4.7 foram imediatamente precedidas por um registro de compactação automática.
- Oito respostas ultrapassaram 50 mil tokens de entrada, incluindo leituras do cache. O maior valor registrado foi 85.395 tokens.
- No trecho final com o Grok 4.7, após compactações sucessivas, o uso de entrada ficou em torno de 40–42 mil tokens.

A TUI calcula o uso com base na última resposta do assistente com saída, somando entrada, saída, raciocínio e cache. Quando o catálogo fornece o contexto máximo, a TUI usa esse valor como denominador do percentual. [Indicador de contexto da TUI](../../../packages/tui/src/component/prompt/index.tsx#L303)

A mesma sessão também apresentou o resumo vazio da [issue 0049](0049-compaction-publishes-false-empty-history-summary.md), produzido pelo comando de compactação manual no caminho legado.

## Causa

1. A resolução do modelo V2 copia os limites de contexto e saída do catálogo para a rota. O caminho xAI usa a credencial para autenticação e mantém esses limites. [Limites da rota](../../../packages/core/src/session/runner/model.ts#L102) · [Rota xAI](../../../packages/core/src/session/runner/model.ts#L177)
2. Antes de cada turno, o runner estima o tamanho de sistema, mensagens e definições de ferramentas. Ele usa o limite de saída do catálogo como reserva para decidir se deve compactar. A fórmula é `context - max(output, buffer)`. Com os dois limites em 500 mil e o buffer padrão de 20 mil, o orçamento de entrada fica em zero. Qualquer estimativa positiva pode disparar uma tentativa quando a compactação automática está habilitada. [Estimativa e chamada do runner](../../../packages/core/src/session/runner/llm.ts#L298) · [Gatilho de compactação](../../../packages/core/src/session/compaction.ts#L282)
3. A requisição normal do V2 omite o orçamento explícito de geração. O serializador só envia `max_output_tokens` quando recebe `generation.maxTokens`. A reserva de 500 mil usada no cálculo local fica, portanto, desvinculada do orçamento do turno. A tentativa ainda depende de conteúdo elegível e de um resumo bem-sucedido para alterar o histórico, o que explica por que a sessão conseguiu ultrapassar 50 mil tokens mesmo com o gatilho prematuro. [Requisição normal](../../../packages/core/src/session/runner/llm.ts#L316) · [Serialização da saída](../../../packages/llm/src/protocols/openai-responses.ts#L493) · [Execução da compactação](../../../packages/core/src/session/compaction.ts#L225)

O cache local contém a mesma combinação de limites para `xai/grok-4.5` e `xai/grok-4.6`. O defeito pode ocorrer com qualquer modelo que deixe o orçamento calculado próximo de zero. A evidência de execução desta issue se refere ao Grok 4.7 via OAuth.

## Proposta de correção

Usar no cálculo de compactação o orçamento efetivo de saída do turno V2. Resolver esse valor a partir da configuração explícita ou de um padrão definido para o runner, respeitar os limites aplicáveis do modelo e aplicar o mesmo orçamento na requisição quando o protocolo o suportar. Preservar o buffer configurado e a recuperação existente quando o provedor reporta estouro real de contexto.

Adicionar um teste no runner V2 com um modelo de fixture que declare 500 mil tokens tanto para contexto quanto para saída. Abaixo do orçamento efetivo, a primeira chamada deve ser o turno normal e não deve haver evento de compactação. Acima do limiar, a compactação deve ocorrer uma vez e o runner deve reconstruir a requisição com o histórico compactado. Conferir no corpo HTTP o orçamento de saída usado pelo cálculo.

## Verificação da investigação

Os três testes existentes de `test/session-compaction.test.ts` passaram no pacote Core com Bun 1.4.2. Eles cobrem a montagem do prompt de resumo. O diagnóstico do gatilho vem da fórmula no checkout e da sequência persistida da sessão. A investigação não executou nova chamada à xAI nem capturou os corpos HTTP dos turnos históricos.
