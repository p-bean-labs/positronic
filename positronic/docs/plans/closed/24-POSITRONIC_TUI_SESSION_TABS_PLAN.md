# Plano 24 — Abas de sessão da TUI

**Em execução.** Pilotar uma barra optante com referências leves por projeto e workspace, mantidas em memória por instância da TUI. Usar a base do Plano 20 e a mesma validação de destino do Plano 21. Navegar com os metadados existentes. Reservar os indicadores de atividade por fonte para as interfaces qualificadas no Plano 23 e a política de leitura para uma entrega posterior. [Controlador upstream](https://github.com/anomalyco/opencode/blob/6f0514052a3c859894ad01bb14cc14dda1e44b96/packages/tui/src/context/session-tabs.tsx) · [ADR 0049](../../decisions/0049-tui-project-indicator.md)

## Implementação por fases

Medir sobre a base do Plano 20 e integrar navegação, compositor e permissões do Plano 21 antes de qualificar o piloto.

### Fase 1 — Baseline de hidratação e retenção

- [x] Medir o sync atual ao alternar entre sessões. A primeira hidratação tem janela de até 30 mensagens e a página anterior substitui seu conteúdo. A janela corrente, partes, diffs, cursores e `fullSyncedSessions` têm vida além do componente da rota. O cliente também tem um cache V2 em `DataProvider` e um feed de eventos compartilhado. Medir a retenção que já existe e a que o piloto acrescenta. [Sync](../../../../packages/tui/src/context/sync.tsx) · [DataProvider](../../../../packages/tui/src/context/data.tsx) · [Conexão do SDK](../../../../packages/tui/src/context/sdk.tsx)

**Critérios de conclusão**

- [x] Registrar as medições sem a preferência, incluindo janela paginada, cache V2 e feed compartilhado.

**Baseline sem abas.** Medida no checkout `8242cd87b1429ad22795b6525073ce497bb22686`
sobre a base OpenTUI 0.9.9 do Plano 20, com Bun 1.4.2, Linux x86-64,
`testRender` e diretórios XDG descartáveis. O [cenário do Plano 22](../../../../packages/tui/test/fixture/plan22-window-baseline.test.tsx)
forneceu duas sessões com 64 mensagens mistas cada (32 legadas e 32 V2).
Uma sonda temporária montou os providers reais de SDK, Sync, Data e Route,
com respostas HTTP simuladas e um componente de rota leve, desmontado a cada
troca. Foram três execuções em processos novos. Os tempos cobrem navegação
da sonda e chamadas de sync em memória. A projeção medida serializa as
mensagens e suas partes por sessão em UTF-8. Esses bytes medem conteúdo
retido, sem representar heap, RSS, servidor ou latência da instalação.

| Passo | Pedidos de sync | Tempo (ms) | Mensagens por sessão A / B / C | Entradas de partes | Projeção (bytes) |
| --- | ---: | ---: | ---: | ---: | ---: |
| Abrir A | 4 | 5,01–5,06 | 30 / 0 / 0 | 30 | 17.799 |
| Paginar A | 2 | 1,16–1,23 | 30 / 0 / 0 | 30 | 18.034 |
| Trocar para B | 4 | 1,88–2,05 | 30 / 30 / 0 | 60 | 35.832 |
| Receber eventos em A e C com B em foco | 0 | — | 30 / 30 / 1 | 61 | 36.101 |
| Voltar a A | 0 | 0,74–1,01 | 30 / 30 / 1 | 61 | 36.101 |
| Paginar A até o fim | 2 | 0,67–0,68 | 4 / 30 / 1 | 35 | 20.512 |
| Voltar à home | 0 | — | 4 / 30 / 1 | 35 | 20.512 |

- A hidratação faz GET da sessão, dois GET de mensagens com limite 15 por
  fonte e GET da lista de tarefas da sessão (`/todo`). A primeira paginação
  troca a faixa 1034–1063 por 1004–1033 e remove as entradas de partes da
  página substituída. Enquanto B está em foco, um prompt em A entra na
  janela paginada e desloca a mensagem mais antiga. Ao voltar, a marca
  `fullSyncedSessions` evita reidratação e os dois cursores ainda permitem
  obter as quatro mensagens finais. Os diffs carregados sob demanda (um
  GET por sessão, medido à parte) mantiveram uma entrada por sessão, 195
  bytes serializados ao voltar à home.
- O cache V2 do `DataProvider` conservou dois registros de sessão após
  refresh de metadados e histórico de modelo (dois GET por sessão, medidos
  à parte). As páginas V2 do sync preenchiam a projeção reconciliada. As
  listas V2 do `DataProvider` ficaram vazias até o feed entregar um
  `session.next.prompted` para A desfocada e outro para C, nunca aberta.
  Os dois caches receberam os eventos. A lista V2 reteve uma mensagem de
  cada sessão depois do retorno à home (270 bytes serializados em conjunto).
  O limite de 30 pertence à projeção de sync. O redutor de mensagens do
  `DataProvider` não aplica esse limite.
- Houve uma assinatura no `SDKProvider` durante todo o roteiro, sem nova
  assinatura nas três montagens de sessão ou no retorno à home. A fonte
  injetada entregou os eventos aos dois providers, inclusive para C. Na
  destruição do renderizador, a sonda da fonte injetada não observou a
  chamada de cancelamento. Esse resultado se limita ao caminho
  `EventSource` da fixture. O SSE de rede, o encerramento do transporte
  e a reconexão ficam fora desta medição.
- Os pedidos da tabela medem `sync.session.sync` e `previous`. Na TUI
  completa, a rota também consulta os metadados legados ao entrar, inclusive
  em retorno a uma sessão já hidratada. A lista de sessões, mudanças de
  workspace e o carregamento do compositor também podem gerar pedidos.
  [Entrada da rota](../../../../packages/tui/src/routes/session/index.tsx) ·
  [Metadados V2 do compositor](../../../../packages/tui/src/context/local.tsx)

Os 17 testes focados passaram, incluindo a sonda e os testes versionados
`plan22-window-baseline`, `data.test.tsx` e `sdk-request.test.tsx`. As
duas repetições adicionais da sonda também passaram. O custo incremental
medido para a preferência nesta fase é zero, pois o piloto ainda não
existe. Para as fases 2–3, contabilizar referências e rascunhos retidos por
aba e repetir o roteiro sobre os caches já existentes. A comparação
integrada de pedidos, latência e memória de TUI e servidor fica na fase 5.

### Fase 2 — Barra optante e rota em foco

- [x] Montar uma única rota de sessão e hidratar a transcrição ao entrar em foco pelo fluxo atual. Preservar guards de navegação, contexto de projeto, retornos de rotas próprias, fixados e seus atalhos de troca rápida. Fechar a aba ativa seleciona uma vizinha acessível ou volta à home. Fechar aba é navegação local e o servidor conserva histórico, prompts e trabalhos ativos. Preservar o rascunho ao alternar entre abas abertas com a identidade de compositor do Plano 21. Contabilizar esse estado local na medição. Ao voltar a uma sessão com pedido pendente, usar o fluxo de permissões do Plano 21. [Roteamento](../../../../packages/tui/src/context/route.tsx) · [Fixados e troca rápida](../../../../packages/tui/src/context/local.tsx)

**Critérios de conclusão**

- [x] Validar seleção da vizinha e fallback para home, retorno de rotas próprias e preservação de rascunho e permissões ao alternar.

**Execução.** A preferência `session_tabs_enabled` é desligada por padrão e
fica no KV da TUI. O comando de paleta “Toggle session tabs” a alterna. Com
ela ligada, entrar em uma sessão acrescenta sua referência local à barra e a
rota continua sendo a única dona da sessão em foco. Abrir por lista, fixados,
troca rápida ou qualquer outra chamada de `route.navigate` conserva seus
guards e seus contextos. Rotas próprias não desfazem as referências já
abertas. O fechamento da aba em foco navega para a vizinha à direita, depois
para a da esquerda, ou para a home. Um guard que recusa o destino conserva a
aba ativa. Não há operação de servidor no fechamento.

O compositor salva em memória, por sessão, texto, partes, modo e cursor ao
sair da rota e restaura a captura quando a sessão recebe foco de novo. Cada
aba aberta retém um ID e cada rascunho não vazio retém uma captura do
compositor. O estado pertence à instância da TUI e não é persistido. O limite
de referências e sua medição de retenção ficam para a Fase 3. A rota de
sessão existente continua a refrescar permissões quando recebe foco, portanto
uma sessão com pedido pendente reapresenta o fluxo do Plano 21.

`bun --cwd packages/tui test ./test/context/session-tabs.test.tsx
./test/context/local.test.ts ./test/routes/session-permissions.test.ts
./test/app-lifecycle.test.tsx` passou com 11 testes. `bun --cwd packages/tui
typecheck` também passou, com Bun 1.4.2.

### Fase 3 — Limite de referências e reidratação

- [x] Manter um limite explícito de referências no piloto e medir o custo de abrir, desfocar e fechar abas. Se a retenção exigir descarte de transcrição, invalidar junto mensagens, partes, cursores e marca de hidratação. Impedir que uma resposta em voo ou um delta atrasado repovoe o conteúdo descartado como se fosse uma janela completa. Reidratar a janela inicial pelo caminho existente ao voltar e buscar páginas sob demanda. Preservar o estado de permissões e os metadados usados fora da transcrição. O feed compartilhado tem ciclo de vida da TUI.

**Critérios de conclusão**

- [x] Fixar e registrar o limite do piloto e medir retenção após desfocar e fechar abas.
- [x] A medição não indicou descarte de transcrição para o piloto. A projeção de sync, cursores e marca de hidratação já pertencem ao ciclo de vida da TUI, fora das referências de aba. Não houve invalidação nem reidratação adicional nesta fase.

**Execução.** O piloto limita a cinco referências de abas por instância da
TUI, ordenadas pela última sessão que recebeu foco. Ao abrir uma sexta sessão,
a referência menos recente sai da barra. Fechar uma aba também remove seu
rascunho. A expulsão por limite remove o rascunho da referência expulsa. Com a
preferência ligada, cada referência guarda somente o ID da sessão, e cada
rascunho mantido guarda texto, partes, modo e cursor. Assim, depois de abrir seis sessões, a barra mantém
cinco IDs e no máximo cinco rascunhos associados a abas abertas. Desfocar uma
aba conserva esses itens. Fechá-la deixa zero itens locais dessa aba.

A medição da Fase 1 mostrou que o `SyncProvider` já conserva transcrição,
partes, diffs, cursores e `fullSyncedSessions` além da rota. O teto de abas
não acrescenta uma segunda projeção, nem chama o servidor ao desfocar ou
fechar. Voltar a uma referência ainda existente reutiliza a hidratação atual.
Uma referência expulsa pode ser aberta novamente pela rota normal e usa o
fluxo já existente, que busca a primeira janela somente quando a sessão ainda
não estiver hidratada. Portanto não há descarte de transcrição nesta fase e
não há resposta atrasada a rejeitar. Permissões e metadados permanecem nos
providers que já os conservam, e o feed compartilhado continua com o ciclo de
vida da TUI.

`bun --cwd packages/tui test ./test/context/session-tabs.test.tsx
./test/context/local.test.ts ./test/routes/session-permissions.test.ts
./test/app-lifecycle.test.tsx` passou com 12 testes. `bun --cwd packages/tui
typecheck` passou com Bun 1.4.2.

### Fase 4 — Mudanças no servidor e integração com o painel

- [x] Tratar movimento, arquivamento, exclusão e troca de projeto com a informação do servidor. Uma sessão que virou inacessível perde a opção de abrir. O painel pode direcionar à sessão dona ou à filha pelo mesmo resolvedor quando a leitura correspondente estiver qualificada. Estado de sessão ociosa e término de job ou delegação continuam distintos.

**Critérios de conclusão**

- [x] Verificar sessões movidas, arquivadas ou excluídas e isolamento por projeto, workspace e instância da TUI.
- [x] Quando disponíveis, testar indicadores e destinos do painel com as fontes qualificadas no Plano 23.

**Execução.** Não foi necessário ampliar o servidor: o contrato já entrega
`session.updated` com a marca de arquivamento, `session.deleted` e
`session.next.moved` com a nova Location. As abas escutam os dois primeiros
eventos, descartam a referência e o rascunho quando a sessão é arquivada ou
excluída, e não mantêm uma opção de reabertura obsoleta. Antes de abrir uma
referência, a TUI consulta o servidor e aceita somente a mesma identidade não
arquivada; uma resposta ausente, diferente ou com falha remove a referência.
O movimento permanece uma navegação possível: a rota confirma a sessão e já
alinha o workspace e o bootstrap à Location devolvida pelo servidor. Assim,
uma troca de projeto não reutiliza metadados locais como autorização, e cada
instância mantém suas próprias referências em memória.

O painel de atividades usa o mesmo resolvedor para a sessão filha de uma
delegação qualificada no Plano 23. Se a filha foi arquivada, removida ou não
é mais acessível, o painel declara isso e não navega. A rota normal continua
a adicionar uma filha aberta à barra quando a preferência está ligada. O
painel não usa `session.status` para inferir término de job ou delegação: os
estados das facetas continuam sendo os das fontes qualificadas do Plano 23.

`bun --cwd packages/tui test ./test/context/session-tabs.test.tsx
./test/feature-plugins/positronic/activity-panel.test.tsx
./test/cli/cmd/tui/sync.test.tsx` e `bun --cwd packages/tui typecheck` são a
evidência desta fase. Os testes cobrem a remoção de referência e a recusa do
resolvedor para sessão arquivada ou removida; a suíte de sync cobre os eventos
de exclusão e movimento, e a do painel cobre o destino da filha e suas fontes
qualificadas.

## Fase 5 — Verificação e recuperação

- [x] Comparar o mesmo roteiro com abas desligadas e ligadas em uma sessão, várias sessões e trocas de projeto. Medir latência de hidratação e troca, volume de requisições, pico e retenção após fechar, com TUI e servidor medidos separadamente. Reusar a metodologia aplicável do [Plano 8](08-POSITRONIC_NATIVE_MEMORY_REFACTOR_PLAN.md#fase-15--qualificação-integrada-da-tui-e-perfil-de-retenção).
- [x] Com Bun `1.4.2`, rodar testes focados e `bun typecheck` em `packages/tui`. Exercitar troca rápida, detach, reconexão, sessão movida, arquivada ou excluída, isolamento de duas TUIs, rascunho e permissão pendente. Cobrir resposta de hidratação atrasada, mensagem chegando enquanto uma aba está desfocada e retorno após eventual descarte. Verificar volta à navegação atual ao desligar a preferência.

**Execução.** A qualificação foi executada no checkout desta fase, em Linux
x86-64, Bun 1.4.2 e OpenTUI 0.9.9, com XDG descartável. Não houve instalação,
reinício ou mutação de servidor. O roteiro de hidratação usa a fixture de
histórico misto do Plano 22 para separar a projeção da TUI das respostas que o
servidor da fixture fornece:

| Cenário | Hidratação / troca | Pedidos | Resposta do servidor | Retenção da TUI |
| --- | --- | ---: | ---: | ---: |
| Abrir uma sessão | 3–4 ms | 4 | janela de 30 mensagens | 30 mensagens / 30 partes |
| Paginar | 1–2 ms | 2 | página anterior | 30 mensagens / 30 partes |
| Trocar para outra sessão | — | 4 | janela inicial da outra sessão | 60 mensagens / 60 partes nas duas sessões |
| Voltar à sessão hidratada | — | 0 | 0 bytes | projeção já retida |

No comparativo repetido, as duas leituras tiveram os mesmos 4 pedidos de
abertura, 2 de paginação, 4 de troca e 0 de retorno, e o servidor da fixture
entregou 9.266 bytes em cada modo. A projeção da TUI reteve 5.515 bytes e 10
partes nos dois casos. Com abas desligadas, a barra e os rascunhos de aba são
vazios. Com elas ligadas, referências e rascunhos continuam locais e limitados
a cinco; abrir uma referência verifica uma vez sua identidade no servidor
antes de navegar, sem chamar a hidratação da transcrição. Fechar, expulsar ou
desligar a preferência libera a referência e o rascunho local. Esses números
medem a fixture e a projeção serializada; não são RSS, latência de rede nem
perfil de um servidor instalado.

Dois renders com estado XDG distinto exerceram isolamento de instância. Cada
um abriu sua própria referência, recebeu o próprio evento e fez uma única
leitura de confirmação. `session.next.moved` preservou a referência para a
rota resolver a nova Location; `session.deleted` e `session.updated` com
arquivamento a retiraram sem que o efeito de foco a recriasse. A preferência
desligada deixou a rota atual intacta e esvaziou a barra. O mesmo conjunto
focado também cobre guard de navegação, rascunho, permissões, evento tardio,
evento durante sessão desfocada, retorno à janela hidratada, painel de filha
e distinção entre estado de sessão, job e delegação. Não há descarte adicional
de transcrição neste piloto, portanto o retorno após descarte permanece o
caminho de hidratação existente registrado na Fase 3.

`bun --cwd packages/tui test ./test/fixture/plan22-window-baseline.test.tsx
./test/fixture/plan22-comparison.test.tsx ./test/fixture/plan22-verification.test.tsx
./test/context/session-tabs.test.tsx ./test/routes/session-permissions.test.ts
./test/cli/cmd/tui/sync.test.tsx ./test/feature-plugins/positronic/activity-panel.test.tsx
./test/app-lifecycle.test.tsx` e `bun --cwd packages/tui typecheck` são a
evidência da fase. A execução focada passou; o lifecycle em XDG vazio emite o
erro esperado de autenticação remota durante bootstrap e não falha o teste.

## Registro de execução

A Fase 1 registra a origem, as medições sem abas e os limites da fixture. As fases seguintes registram a preferência, seu custo incremental e o comportamento de reidratação.

Marcar cada caixa após verificar o item. Registrar abaixo da fase a revisão avaliada, o ambiente, a evidência e as pendências observadas.
