# Plano 17 — Negociação do protocolo MCP por servidor


**ENCERRADO POR DECISÃO EM 2026-11-25 — NÃO EXECUTAR.** Adicionar negociação optante por servidor e fallback legado para o piloto de eventos. O cliente do checkout tem SDK pinado com patch local, descoberta e tratamento de falhas próprios. O upstream sondou `server/discover` e previu reabertura do transporte para servidores legados que encerram ou deixam a sonda expirar. A versão negociada e as extensões anunciadas são propriedades da conexão em uso. [OpenCode PR #65282](https://github.com/anomalyco/opencode/pull/65282) · [SHA bda12b51d7f3](https://github.com/anomalyco/opencode/commit/bda12b51d7f32c5876f6d79366feb9b6637f5eb9) · [SEP-3415](https://modelcontextprotocol.io/seps/3415-events-extension)

## Avaliação de relevância e custo

O ganho direto é habilitar a descoberta da extensão de eventos na conexão MCP, requisito técnico para o piloto de eventos push do [Plano 18](18-POSITRONIC_MCP_PUSH_EVENTS_PLAN.md). Para os servidores MCP usados atualmente como ferramentas, o benefício imediato é diagnóstico da revisão e das extensões negociadas; ainda não foi identificado neste levantamento um produtor, imagem e evento concreto que justifiquem habilitar a negociação.

A infraestrutura Docker First do Positronic controla aquisição, ownership, holders e encerramento dos servidores gerenciados. O transporte `ManagedStdioTransport` fecha também a execução adquirida e, quando não há outros holders, isso pode iniciar o cleanup do container. Portanto, copiar diretamente o fallback do OpenCode, que pode reabrir ou recriar o transporte após uma sonda incompatível, pode encerrar e recriar uma execução saudável, afetar outros holders, consumir tentativas de reconexão e aumentar o tempo de startup. A adaptação precisa demonstrar que troca de conexão preserva o ownership e o container conforme o ciclo de vida do broker.

O escopo atual prevê opt-in por servidor, o que limita a exposição durante um piloto. A implementação deve começar somente após selecionar um produtor e comprovar sua compatibilidade pela conexão real. A primeira prova deve cobrir stdio gerenciado, fallback legado, holders concorrentes e orçamento de reconexão; HTTP permanece condicionado à necessidade do produtor escolhido. Até haver esse caso concreto e evidência de que a negociação cabe no contrato de ownership, a relação benefício/custo favorece manter o plano em revisão.

Executar em paralelo com o [Plano 15 ativo (originalmente 16)](../closed/15-POSITRONIC_SCHEDULE_V2_TARGETS_PLAN.md). A conexão com o produtor é requisito do [Plano 18](18-POSITRONIC_MCP_PUSH_EVENTS_PLAN.md). O [Plano 5](../05-POSITRONIC_F6_0_EXECUTION_PLAN.md) fornece o contexto de gestão e as evidências reutilizáveis de stdio. Escolher um produtor pelo valor do evento e pela compatibilidade confirmada. Uma fixture versionada permite avançar enquanto a imagem ou o endpoint real está sendo escolhido.

## Contrato

- Configuração efetiva por servidor, com modo legado para registros existentes e `auto` explícito para sondar. Manter uma única fonte para a preferência, ligada à configuração e revisão de cada tipo de servidor. Status relata modo configurado, revisão negociada e resultado da descoberta.
- Restringir a sonda ao orçamento de startup e contabilizar tentativas no limite de reconexão existente. Uma resposta de incompatibilidade ou encerramento atribuível à sonda permite fallback limitado. Erros de autorização, configuração e falhas efetivas continuam com diagnóstico próprio.
- Conservar ownership, holders e o container saudável sempre que for preciso reabrir exec dentro dele. Liberar transporte e listeners da tentativa anterior antes da próxima. Garantir que uma resposta tardia seja ignorada após troca de conexão ou desativação.

## Implementação

1. Reproduzir baseline com fixture moderna e legada, contando conexões, execs e containers e medindo handshake e descoberta. Verificar o contrato upstream por SHA, o SDK fixado e o patch local. Comparar adaptar o transport/client existente e atualizar a dependência. Escolher a menor mudança compatível com ferramentas, OAuth, cancelamento e o lockfile.
2. Introduzir a configuração nos schemas dos caminhos local, remoto e gerenciado aplicáveis. Validar persistência, revisão e valores herdados. Expor a revisão e extensões pelo cliente MCP para consumo por conexão.
3. Integrar sonda e fallback ao stdio e HTTP disponíveis. No gerenciado, reaproveitar aquisição e ownership da execução por Location e reconciliar erros com os limites já implementados. Para HTTP, exercitar sessão, headers e autenticação do transporte existente.
4. Expor modo e diagnóstico pelas interfaces MCP que já gerenciam o servidor. Registrar na ADR de ownership ou na ADR da integração a fronteira entre conexão, execução e container. Manter logs de sonda livres de credenciais.

[Cliente MCP](../../../../packages/opencode/src/mcp/index.ts) · [Stdio gerenciado](../../../../packages/opencode/src/mcp/managed-stdio.ts) · [Execução gerenciada](../../../../packages/positronic-mcp-docker/src/execution.ts) · [ADR 0046](../../decisions/0046-mcp-execution-ownership.md)

## Verificação e recuperação

- Exercitar servidor moderno, legado que responde, legado silencioso, saída durante a sonda, autenticação recusada e perda de conexão após anúncio da extensão. Testar dois holders de um container global, desativação durante fallback e retorno ao modo legado.
- Confirmar handshake, descoberta e uma chamada segura pela mesma conexão. Na fixture, conferir ausência de processos órfãos ou novo container para o mesmo owner saudável, tentativas limitadas e latência comparada ao baseline. A revisão `2026-07-28` e a extensão da fixture real ficam demonstradas antes do piloto push.
- Rodar regressões MCP de transporte, lifecycle, autenticação e stdio nos packages efetivamente tocados. Manter o opt-in por servidor durante o piloto. Qualquer avaliação de padrão global usa o conjunto representativo dos MCPs em uso e a latência e estabilidade observadas.

## Registro de execução

Pendente. Registrar SDK e patch, matriz de transportes, revisão do produtor e medições de readiness e ownership.
