# Plano 23 — Ações restritas em Code Mode para automações


**ENCERRADO POR DECISÃO EM 2026-11-25 — NÃO EXECUTAR.** Uma automação de projeto executa um script fixo para avaliar um evento e pode decidir se envia um prompt, com consumo zero de modelo na avaliação. O primeiro caso vem do produtor qualificado no [Plano 18](18-POSITRONIC_MCP_PUSH_EVENTS_PLAN.md). O [Plano 15 ativo (originalmente 16)](../closed/15-POSITRONIC_SCHEDULE_V2_TARGETS_PLAN.md) fornece a admissão e os recibos quando o script decidir enviar. O upstream ampliou o acesso de automações a ferramentas e extensões. O checkout já incorpora um interpretador confinado e ferramentas injetadas por schema. [OpenCode PR #64160](https://github.com/anomalyco/opencode/pull/64160) · [SHA 1f926188acfb](https://github.com/anomalyco/opencode/commit/1f926188acfbb493f34424667e9b87d1f419c539) · [Runtime Code Mode local](../../../../packages/codemode/src/codemode.ts)

## Análise de relevância e risco

Code Mode pode dar às automações filtros e decisões condicionais mais expressivos que os triggers atuais, evitando admitir prompts para eventos irrelevantes. A avaliação seria determinística e sem chamada ao modelo; o modelo só seria acionado quando a decisão aprovada mandar enviar um prompt. O checkout já contém um interpretador confinado e ferramentas injetadas por schema que podem ser avaliados para reuso.

O caso de uso previsto depende de um produtor de eventos qualificado pelo [Plano 18](18-POSITRONIC_MCP_PUSH_EVENTS_PLAN.md), ainda em revisão. Sem produtor, tipo de evento e regra concreta, o benefício permanece hipotético. Antes de implementar, é necessário confirmar que filtros tipados não atendem ao caso e identificar a ação que justifique código configurável.

Código executado automaticamente aumenta a superfície de ataque, ainda que o interpretador seja confinado. Eventos são dados não confiáveis e não podem ser tratados como código ou instruções. O primeiro escopo deve excluir shell, rede arbitrária, filesystem geral, segredos e ferramentas MCP genéricas; ferramentas adicionais precisam de allowlist explícita e autorização em cada chamada. Limites de CPU, memória, tamanho do programa e dados, número de chamadas e concorrência, além de cancelamento efetivo, precisam ser demonstrados no runtime real.

**Avaliação atual:** manter em revisão. Code Mode pode oferecer lógica condicional mais segura e restrita que shell agendado, mas adiciona autorização revisionada para código, schemas, ferramentas e escopo, além de custo de operação e qualificação. Reconsiderar quando houver produtor e fluxo concretos, começando por transformação de dados e, somente se necessário, uma pequena allowlist de ferramentas somente de leitura.

## Contrato

- Vincular revisão a código, projeto, Location, schemas, ferramentas explicitamente permitidas e limites. O evento fornece dados JSON validados a um programa já aprovado. Mudança em código, função, ferramenta ou escopo que afete a autorização invalida a revisão anterior.
- Começar com funções de transformação de dados e uma allowlist pequena de ferramentas de leitura se o caso real precisar. A fronteira do interpretador oferece apenas as funções explicitamente ligadas. Nenhum shell, rede arbitrária, filesystem geral, segredo, ferramenta MCP genérica ou catálogo completo entra no primeiro recorte.
- Impor limites de tempo, tamanho do programa, entrada e saída, quantidade de chamadas, concorrência e operações ou alocação quando necessário para conter um programa pesado. Cancelamento deve interromper script e chamadas em curso ou registrar precisamente o efeito que não pôde ser confirmado. Provar os limites com o runtime real antes de ampliar o catálogo.
- Validar resultado discriminado de descarte ou envio com dados renderizados por template e alvo pré-configurados. Registrar diagnóstico e a versão do programa. Para estado entre execuções, oferecer uma única estrutura JSON limitada por automação e revisão se o caso precisar. Atualizar estado e intenção de entrega de modo atômico no store da automação, com revisão e identidade de run.

## Implementação

1. Selecionar a operação que o filtro tipado do Plano 18 precisa generalizar e escrever exemplos de entrada, descarte e saída. Definir o schema de decisão e o que pode sobreviver entre runs. Fixar limites e orçamento de concorrência antes de integrar a chegada de eventos.
2. Reusar `@opencode-ai/codemode` com catálogo explícito e dados tipados. Verificar o limite de execução do interpretador em computação sem I/O, bem como a propagação de cancelamento às funções disponíveis. Aplicar verificação de autorização na entrada das ferramentas permitidas.
3. Adicionar ação revisionada ao domínio de agenda e ligar a execução ao worker já autorizado. Persistir intenção e resultado com identidade estável. Se houver envio, reusar a identidade e a admissão do Plano 15 ativo (originalmente 16). Oferecer diagnóstico de timeout, cancelamento, erro de entrada, recusa e estado obsoleto.
4. Expor definição, revisão, limites e histórico no fluxo de agenda. Documentar o catálogo permitido, estado, recuperação e expansão futura em ADR aplicável.

[Integração legada](../../../../packages/opencode/src/tool/code-mode.ts) · [ADR 0020](../../decisions/0020-schedule-run-authorization.md)

## Verificação e recuperação

- Testar descarte e envio, dados externos que se parecem com código, chamadas fora da allowlist, revisão alterada, pressão de CPU e dados, saída grande, timeout e corrida com cancelamento. Provar que o filtro opera sem provider.
- Em caso de estado durável, testar dois runs concorrentes, perda do processo no commit e retry com revisão divergente. Interromper entre decisão de enviar e recibo V2. O efeito observável é no máximo uma admissão por intenção.
- Rodar testes focados de `codemode`, agenda e adapter. Desativar a ação, parar o dispatcher daquela execução, conservar definições e recibos e verificar retorno ao filtro tipado por configuração explícita.

## Registro de execução

Pendente. Registrar operação escolhida, limites medidos, ferramentas disponíveis, estado usado e prova da fronteira de execução.
