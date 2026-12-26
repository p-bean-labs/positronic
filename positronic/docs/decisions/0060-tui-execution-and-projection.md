# ADR 0060 — Execução e projeção na TUI

**Aceita em 2026-12-13.** Aplica-se às famílias de composição do runtime,
sessão, HTTP e TUI do [catálogo de incorporação](../../upstream/patches.json).
A [Fase 1 do Plano 29](../plans/closed/29-POSITRONIC_TUI_HARMONIZATION_PLAN.md#fase-1--controle-de-execução-e-projeção)
registra os ensaios.

A autoridade identifica o drain V2 ou o trabalho do runner legado por um
token opaco com vida útil restrita à operação. O cliente usa as rotas
existentes de interrupção e abort com o identificador opcional e verifica
o estado depois da resposta. A TUI arma o atalho na rota da sessão para
continuar disponível quando o compositor perde o foco. A especificação
de compatibilidade está no [contrato HTTP](../../../docs/reference/api.md#targeted-session-interruption).

Undo usa a mensagem visível capturada antes da interrupção. A autoridade
V2 usa o lock de placement para stage e clear e recusa os pedidos enquanto
o drain estiver ativo. As entradas `steer` e `queue` continuam sob controle
do inbox e do runner.

A projeção de ferramentas usa os mesmos IDs de mensagem, parte e chamada
no SSE e na leitura do histórico. O shell V2 em primeiro plano publica
checkpoints com prévia de até 2.048 unidades UTF-16, intervalo mínimo de dois
segundos e limite de 16 checkpoints por chamada. O armazenamento gerenciado
continua dono da captura. A conclusão de uma chamada que entregou um recibo
de trabalho em segundo plano segue o
[Plano 23](../plans/closed/23-POSITRONIC_TUI_ACTIVITY_PANEL_PLAN.md).

Shell e slash do servidor mantêm no compositor o que foi editado durante a
espera. Um resultado incerto exige inspeção da sessão antes de uma nova
submissão pelo usuário. Prompts V2 continuam usando identidade estável
para reconciliar a admissão.

## Transporte de eventos e reconciliação

No attach, a TUI espera atividade em frames SSE por até 45 segundos,
inclusive antes do primeiro handshake. Cada tentativa possui seu próprio
cancelamento. O backoff de 1 a 30 segundos volta ao mínimo após atividade
sustentada. O worker local recebe eventos pelo barramento em RPC e
reconcilia após o descarte da autoridade. A rota da sessão e `/status`
expõem a conexão e a atualidade da leitura.

Quando o worker oferece um listener HTTP, o RPC local e o listener
usam a mesma instância do roteador e o mesmo mapa de Locations. Um
cliente HTTP autenticado pode responder a uma permissão pendente
iniciada pelo RPC. O contexto de operador local é atribuído na entrada
em processo. O HTTP continua sujeito à autenticação e às regras de
autorização das rotas. A preparação dos comandos legados usa o mapa
de Locations ligado ao executor V2 tanto no worker quanto no servidor
dedicado.

Na reconexão, a TUI invalida leituras e cursores anteriores, preserva a
última janela confirmada e revalida primeiro a sessão visível e suas
solicitações pendentes. As demais sessões são revalidadas ao abrir.
As projeções legada e V2 precisam responder para publicar uma nova
janela. A hidratação integra eventos aplicados durante a leitura e as
páginas anteriores exigem que conexão, escopo, sessão e cursores ainda
correspondam à solicitação. Identidades de evento recentes evitam
aplicar o mesmo delta duas vezes. Permissões e perguntas são lidas pela
autoridade que as possui. [Plano 29, Fase 2](../plans/closed/29-POSITRONIC_TUI_HARMONIZATION_PLAN.md#fase-2--transporte-e-reconciliação)

## Histórico, navegação e retenção

A janela ao vivo recebe eventos e continua disponível ao visitar uma
página anterior. A página antiga tem seu próprio checkpoint e o renderer
monta até 30 mensagens por vez. O cliente avança os cursores legado e V2
de acordo com a fronteira cronológica dos dois lotes e guarda o restante
da leitura inicial quando ele depende de um cursor que ainda aponta para
a cauda. Paginar de volta restaura a posição por ID da mensagem e linha
relativa. O comando de última mensagem confirma uma nova leitura da
cauda quando a página visível é histórica. A cópia e a exportação da
sessão percorrem os dois históricos sob demanda. A seleção e os saltos
entre mensagens operam na página montada.

O cache reutiliza até cinco transcrições por recência. O foco, uma
execução conhecida como ativa e solicitações pendentes protegem a
projeção enquanto forem necessários. O descarte invalida mensagens,
partes, cursores e leituras em voo; solicitações e estado de execução
permanecem disponíveis para reidratação. Visitar uma sessão descartada
ou movida relê a autoridade. Os rascunhos ficam em memória por sessão
enquanto o processo está aberto. Exclusão, arquivamento, envio confirmado
e limpeza explícita controlam sua remoção. Fechar ou expulsar uma aba,
ocultar a barra ou limpar o cache preserva os rascunhos acessíveis.
[Plano 29, Fase 3](../plans/closed/29-POSITRONIC_TUI_HARMONIZATION_PLAN.md#fase-3--histórico-navegação-e-retenção)

## Estado compartilhado do compositor e seleção de sessão

Histórico e stash continuam em JSONL no diretório de estado da TUI. Cada
mutação lê, compacta e publica sob o `Flock` do caminho do arquivo. A
fila por caminho preserva a ordem no processo e o rename publica o
snapshot completo. As duas listas retêm até 50 entradas. O histórico
deduplica repetições consecutivas. Novas entradas de stash têm um campo
opcional `id` para que remoção e restauração alcancem a entrada escolhida
mesmo depois de uma gravação concorrente. O leitor continua aceitando
entradas antigas sem ID. Processos de releases anteriores que ainda
sobrescrevem o JSONL diretamente ficam fora dessa garantia concorrente.

Em sessão aberta, agente, modelo e variante vêm da projeção V2. Os
seletores usam as operações de troca existentes do servidor. Eventos e
reconexão invalidam leituras anteriores e levam a uma nova leitura da
sessão. O catálogo elegível acompanha a Location confirmada. A
preferência do compositor para novas sessões permanece local. O runner
continua validando a seleção efetiva antes de chamar o provider.
[Plano 29, Fase 4](../plans/closed/29-POSITRONIC_TUI_HARMONIZATION_PLAN.md#fase-4--persistência-e-seleção-entre-clientes)

Antes de gravar o stash, o compositor lê o texto e sincroniza os
extmarks do editor quando o atalho chega antes da notificação de
mudança. Isso preserva a posição dos marcadores de colagem em uma
edição imediatamente seguida de stash.
[Plano 29, Fase 5](../plans/closed/29-POSITRONIC_TUI_HARMONIZATION_PLAN.md#fase-5--renderer-foco-e-entrada)
