# Plano 17 — Shell V2 após a espera interativa

**PRIORITÁRIO · revisão de 2026-11-26 · Fases 1 a 7 no checkout.** Pilotar um
build ou teste longo que continua depois do limite de espera interativa e
pode ser consultado ou cancelado pelo dono. O `bash` V2 já resolve a
Location, verifica permissão e limita execução e saída. O Core tem um
`BackgroundJob` só na memória do processo. Observação persistente, dono do
comando e recuperação ainda não existem.
[OpenCode PR #63699](https://github.com/anomalyco/opencode/pull/63699) ·
[SHA b80a3891a471](https://github.com/anomalyco/opencode/commit/b80a3891a471f3e67ed35b4530a0a0ca1cadf194)

O plano qualifica o supervisor de processos e o primeiro consumidor, o
`bash` V2. O contrato identifica o dono. No piloto o dono é uma sessão. Uma
ocorrência de agenda entra só como tipo reservado, para o
[Plano 18](18-POSITRONIC_SCHEDULE_FIXED_SHELL_PLAN.md) ligar agenda e run
depois. Cada consumidor verifica a própria autorização. O
[Plano 19](19-POSITRONIC_V2_BACKGROUND_SUBAGENTS_PLAN.md) pode reusar as
distinções de estado e de entrega que sirvam a sessões; o ciclo de vida da
filha continua com o coordenador V2. O
[Plano 23](23-POSITRONIC_TUI_ACTIVITY_PANEL_PLAN.md) consome as operações quando
estiverem disponíveis e qualificadas para o cliente.

## Entregas e dependências

- [x] **Revisão do plano.** Conferir o checkout, o que os Planos 15 e 16
  entregaram e o estado real de `bash`, `AppProcess` e `BackgroundJob`.
- [x] **Fase 1 — Medir o processo e a unit.** Sem produto novo. Fixture com
  processo real, filhos e o texto da unit versionada.
- [x] **Fase 2 — Recibo durável de intenção e dono.** Sem spawn ainda ligado
  ao `bash`.
- [x] **Fase 3 — Supervisor que sobrevive à espera.** Processo, prazo absoluto,
  cancelamento e coleta de descendentes ficam no servidor.
- [x] **Fase 4 — `bash` V2 com espera limitada optante.** Chamadas atuais
  mantêm o `timeout` como limite de execução.
- [x] **Fase 5 — Consulta, cancelamento e entrega à sessão.** Sem turno novo
  automático.
- [x] **Fase 6 — Queda, stop, shutdown e desligamento.** Não relançar comando.
- [x] **Fase 7 — Contrato documentado e registro de execução.**

A qualificação da release instalada do Plano 15 não bloqueia este plano. A
Fase 5 daquele plano ainda deixa em aberto a leitura por uma versão anterior
instalada. O que este plano precisa do checkout já está lá: recibo V2 por
ocorrência, origem da cadeia e a regra de não repetir trabalho com possível
efeito. O Plano 16 está fechado no checkout e não observa shell em segundo
plano. O Plano 18 espera este supervisor antes de disparar comando fixo. O
Plano 19 pode avançar em paralelo; não compartilha o processo do shell.

Fora de escopo: dispatcher de comando agendado, sessão filha, painel da TUI,
observação HTTP pública, parser de aprovação, PowerShell, mudança de
baseline do OpenCode e rebuild da release nativa. A unit efetiva do host só
entra na Fase 1 como leitura, quando o operador for operar aquele
deployment. O template versionado não prova a unit em execução.

## O que os Planos 15 e 16 entregam

Revisão de 2026-11-26. Fases 1–4 e 6 do Plano 15 estão no checkout. A Fase 5
tem CLI, HTTP, workshop e piloto de fixture; o rollback em versão anterior
instalada continua ação do operador. O Plano 16 fechou as etapas 1–8 no
checkout, com a ADR 0009 emenda 5 e o guia de continuação. A release
instalada não foi reconstruída por esses planos.

| Contrato já no checkout | Uso neste plano |
| --- | --- |
| Recibo V2 da agenda: intenção, admissão, promoção, fechamento e `uncertain`. Repetição idêntica reconcilia; payload diferente conflita. Trabalho com possível efeito não é reexecutado. | O job de shell usa a mesma disciplina. Reservar o ID antes do spawn. Queda depois do spawn vira incerteza, não um segundo lançamento. O Plano 18 guardará esse ID no recibo da ocorrência; este plano não grava agenda. |
| Origem da cadeia: `human`, `schedule` ou ambígua. Grants da agenda valem só na cadeia daquele run. A primeira ferramenta do turno seguinte usa a política da sessão. | O `bash` continua a passar por `PermissionV2` no lançamento. O supervisor guarda que a permissão foi concedida para aquele comando, sessão, agente e tool-call. Consulta posterior não pede de novo e não amplia o que foi concedido. Um turno de agenda não cria um grant permanente de shell. |
| Sessão filha da agenda é outra `sessionID` e não herda o goal do pai. | O dono do shell é a sessão que executou a ferramenta. A filha não observa os jobs do pai por herança. |
| Fronteira de ociosidade do Plano 16: sem `steer` nem `queue`, o adapter pode revisar o goal e admitir uma continuação. Não há detector de trabalho em segundo plano. | Quando o `bash` devolver o handle e o turno terminar, o runner pode publicar `idle` com o processo ainda vivo. A continuação de goal, se o opt-in estiver ligado, pode correr. Este plano não bloqueia essa revisão. O resultado da ferramenta é o sinal que o modelo recebe. Um consumidor futuro pode ler jobs não terminados; isso não entra no piloto. |
| Recuperação de goal: revisão `started` fica incerta; continuação já promovida não é repetida. | O mesmo corte para o processo: intenção sem spawn pode expirar como não lançada; intenção com spawn e sem prova de término fica `uncertain`. |

## Como o código se comporta hoje

Revisão de 2026-11-26 sobre as fontes do checkout.

| Área | Estado no Positronic | Trabalho para este plano |
| --- | --- | --- |
| `bash` V2 | `packages/core/src/tool/bash.ts` resolve o diretório, exige permissão `bash` e, se for o caso, diretório externo, e grava a saída no `ToolOutputStore` da sessão e do tool-call. `timeout` default é 120000 ms e o máximo é 600000 ms. Não há campo de segundo plano. Os TODOs do arquivo pedem status durável, recuperação, ferramentas de consulta do dono e observação HTTP só depois disso. | Separar espera interativa de prazo absoluto num caminho optante. Manter o `timeout` atual como limite que encerra a execução. |
| Fim do timeout | `AppProcess.runToSink` trata o timeout como sucesso com `timedOut`. O spawn é escopado. No POSIX o processo nasce `detached` e, ao soltar o escopo, `CrossSpawnSpawner` sinaliza o grupo (`kill(-pid)`), com `SIGTERM` e `SIGKILL` depois de `forceKillAfter` de 3 s gravado pelo `bash`. A saída parcial volta ao modelo e o processo não permanece. | A espera optante devolve o handle sem soltar o escopo do processo. O prazo absoluto e o cancelamento é que soltam esse escopo. |
| `BackgroundJob` | `packages/core/src/background-job.ts` é um mapa no processo: `running`, `completed`, `error`, `cancelled`. `wait` com timeout não cancela. `cancel` fecha o escopo. Não há dono, Location, PID nem recibo em disco. O comentário do módulo diz que restart perde status e interrompe o trabalho vivo. `packages/opencode/src/background/job.ts` só torna esse mapa local à instância legada. O `task` legado o usa. O `bash` V2 não o usa. | Não promover esse mapa a fonte de verdade. O recibo durável é o contrato. O mapa pode espelhar o que está vivo neste processo, com o mesmo ID reservado. |
| Reinício do mesmo ID | `BackgroundJob.start` com ID já `running` devolve o job existente e não compara o comando. | Recibo durável: a mesma intenção reconcilia; comando, dono ou Location diferentes conflitam. ID em execução não é reaproveitado para outro payload. |
| Interrupção da sessão | O runner falha ferramentas ainda abertas com “Tool execution interrupted” quando o turno é interrompido. Um `bash` que ainda está na espera morre com o fiber da ferramenta. | Depois do handle, o processo deixa de ser filho do fiber da ferramenta. Stop da sessão tem política própria na Fase 6: encerrar os jobs daquela sessão, sem fingir que a ferramenta ainda está aberta. |
| Unit nativa | O template `positronic/systemd/positronic-broker-native.service` é `Type=simple`, `KillMode=mixed`, `TimeoutStopSec=60`, `MemoryMax=5G`. `KillMode=mixed` manda `SIGTERM` ao processo principal e aos que estão no seu cgroup. Isso descreve o arquivo versionado, não a unit efetiva de um host. | Na Fase 1, ler a unit efetiva só se o trabalho for qualificar aquele host. No checkout, testar a coleta de filhos na fixture, sem afirmar o comportamento do serviço instalado. |
| Agenda e goal | Recibos e origem estão nos pacotes citados pelos Planos 15 e 16. Nenhum dos dois grava PID ou job de shell. | O supervisor é um registro novo. Não estender o shard do goal nem a tabela de runs para guardar o processo no piloto. |

## Contrato

- A espera interativa e o prazo máximo absoluto são os dois limites do
  piloto, ambos explícitos. O `timeout` das chamadas V2 existentes continua
  a ser o limite de execução: ao vencer, o processo é encerrado e a saída
  capturada volta inline. Continuação só existe no caminho que pede espera
  limitada. A corrida entre saída natural e fim da espera produz uma
  classificação e um resultado terminal.
- O ID do job é reservado antes do spawn e não muda. O recibo liga esse ID
  a Session ID, Location, tool-call ID, comando e à autorização já
  concedida. Consulta, espera e cancelamento recusam outro dono. O tipo de
  dono aceita sessão no piloto. Agenda e run ficam nomeados no schema e sem
  produtor até o Plano 18. Status e saída limitada podem ser lidos pelo
  dono. Ambiente, segredo e o texto integral do comando não entram em log
  nem no recibo de interface; o comando fica no registro protegido pelo
  mesmo critério dos corpos de agenda.
- Processo, streams e finalização pertencem ao supervisor no servidor. A
  conclusão é um registro durável e idempotente na sessão dona. O piloto
  mostra o resultado. Não chama `SessionExecution.wake` e não admite inbox
  por causa do término.
- Pedido de cancelamento não é término confirmado. Os estados mínimos são
  `reserved`, `running`, `completed`, `error`, `cancelled` e `uncertain`.
  Parada controlada encerra e coleta descendentes dentro do prazo de
  shutdown da fixture. Queda do processo do servidor reconcilia pelo recibo:
  sem prova de spawn, o job não está em execução; com spawn e sem prova de
  término, `uncertain`. Uma execução nova exige intenção nova. Antes de
  sinalizar, o supervisor confere a identidade que ele mesmo lançou. PID
  reutilizado não é alvo.

## Fase 1 — Medir o processo e a unit

Sem mudança de produto. Os testes de fixture provam o que o código faz com
um processo real.

- [x] Estender a cobertura de `AppProcess` e do `bash` com um comando de
  fixture que gera um filho e escreve um marcador. Provar que o timeout de
  `runToSink` encerra o grupo no POSIX e que o marcador deixa de crescer.
- [x] Provar o intervalo entre saída natural e o fim do timeout: um único
  resultado, com código de saída quando o processo termina antes, e
  `timedOut` quando o prazo vence.
- [x] Medir o que `BackgroundJob.cancel` faz com um `Effect` filho e o que
  não faz: não persiste, não conhece PID e some no restart do processo de
  teste.
- [x] Registrar no próprio plano, ao fechar a fase, o comportamento observado
  da coleta de filhos. Citar `KillMode=mixed` e `TimeoutStopSec=60` como
  texto do template. Não tratar isso como medição da unit efetiva.

**Concluída quando** a suíte mostrar encerramento do grupo na fixture POSIX
e o plano descrever o limite do que ainda não foi medido no host.

## Fase 2 — Recibo durável de intenção e dono

Ainda sem ligar o `bash`. O registro sobrevive ao processo de teste.

- [x] Definir o recibo com ID estável, dono, Location, tool-call, hash do
  comando, estado e instantes de reserva, início e término. Transições
  condicionais e monotônicas. Repetir a mesma reserva é idempotente.
  Outro comando ou outro dono no mesmo ID falha.
- [x] Guardar a saída limitada à parte do recibo de interface, reusando o
  teto do `ToolOutputStore`. Não copiar ambiente nem segredo para o recibo
  exposto.
- [x] Fixar retenção: job terminal sai das consultas normais depois do prazo
  definido nesta fase e permanece recuperável pelo ID até o prazo longo.
  Apagar o registro não apaga a mensagem já entregue à sessão.
- [x] Cobrir reserva, conflito, transição ilegal e leitura depois de reabrir
  o armazenamento.

**Concluída quando** dois processos de teste enxergarem o mesmo ID e a
segunda reserva diferente for conflito.

## Fase 3 — Supervisor que sobrevive à espera

O supervisor é o dono do escopo do processo. O `BackgroundJob` em memória
pode indexar os vivos deste processo com o ID do recibo. Não é consulta
após restart.

- [x] Reservar, gravar `running` só depois do spawn aceito e publicar o
  handle. Se o processo terminar antes do fim da espera, devolver o
  resultado inline e gravar o estado terminal uma vez.
- [x] Aplicar o prazo absoluto no supervisor. Ao vencer, sinalizar a
  identidade supervisionada, coletar a saída ainda disponível e gravar
  `error` ou `cancelled` com o motivo de prazo. Não devolver um segundo
  resultado se a saída natural ganhou a corrida.
- [x] Cancelar pelo ID: gravar o pedido, sinalizar, esperar o término
  confirmado e só então gravar `cancelled`. Consulta no meio mostra o
  pedido em aberto.
- [x] Na parada do supervisor de fixture, percorrer os jobs `running`,
  sinalizar e esperar até o prazo curto da fixture. O que não confirmar
  fica `uncertain` com a identidade registrada.

**Concluída quando** um comando de fixture continuar depois que a espera
retornou, responder a cancelamento e não deixar o filho do caso coberto.

## Fase 4 — `bash` V2 com espera limitada optante

- [x] Acrescentar ao input um pedido explícito de espera limitada e o prazo
  absoluto, com teto próprio do piloto. Omitir o pedido preserva o contrato
  atual de `timeout`, inclusive o texto devolvido ao modelo.
- [x] Exigir as mesmas permissões de hoje antes da reserva. A recusa não
  grava job `running`.
- [x] Execução que termina dentro da espera devolve `exit`, saída e
  truncamento como hoje. Execução que passa da espera devolve o ID, o estado
  `running` e o prazo absoluto, sem `exit`.
- [x] Timeout rígido do caminho antigo e prazo absoluto do caminho novo
  interrompem a execução supervisionada. Os dois não ficam ativos juntos
  para a mesma chamada.
- [x] Testar o caminho antigo no `tool-bash.test.ts` para provar que o
  default não deixa processo vivo.

**Concluída quando** a mesma suíte cobrir o inline rápido, o handle e a
ausência de continuação quando o pedido optante falta.

## Fase 5 — Consulta, cancelamento e entrega à sessão

Consumidor do piloto: ferramentas V2 do dono, no mesmo servidor. Sem rota
HTTP nova.

- [x] Oferecer leitura por ID e cancelamento por ID. Os dois conferem sessão
  dona e Location. Outro owner recebe recusa sem vazar saída nem comando.
- [x] No estado terminal, anexar uma vez o resultado à sessão dona, no
  tool-call que lançou o job ou num registro durável ligado a esse call.
  Repetir a entrega não cria outra parte.
- [x] Não acordar o runner e não admitir prompt por causa do término. A
  sessão só volta a agir quando o dono, ou uma entrada já admitida, der o
  próximo passo.
- [x] Documentar no guia curto do piloto os estados e a frase que o operador
  vê quando o estado é `uncertain`: a execução pode ter tido efeito e não
  será relançada.
- [x] Provar concorrência com uma nova entrada da sessão enquanto o job
  segue `running`.

**Concluída quando** o dono ler o resultado depois de reabrir a sessão no
mesmo processo e um segundo dono não ler a saída.

## Fase 6 — Queda, stop, shutdown e desligamento

- [x] Queda simulada antes do spawn: a reserva não vira `running` na
  reabertura. Queda depois do spawn: `uncertain`, sem novo processo.
- [x] Stop da sessão encerra os jobs `running` daquela sessão pela política
  da Fase 3. Job de outra sessão no mesmo servidor permanece.
- [x] Reinício do servidor de fixture não relê PID para sinalizar. Jobs que
  estavam `running` abrem como `uncertain`.
- [x] Desligar o caminho optante: chamadas novas voltam ao `timeout` que
  encerra. Jobs já `running` ainda podem ser lidos e cancelados até o
  término ou a incerteza.
- [x] Rodar de novo `tool-bash.test.ts`, `background-job.test.ts` e os
  testes de processo tocados. Não tratar suíte verde como qualificação da
  release instalada.

**Concluída quando** a fixture mostrar um único terminal por ID e a
recuperação sem prova de término permanecer `uncertain`.

## Fase 7 — Contrato documentado e registro de execução

- [x] Registrar o supervisor no documento de decisão que já descreve a
  execução nativa, ou numa ADR curta da mesma família se o contrato não
  couber num acréscimo. Apontar para este plano como evidência.
- [x] Escrever o guia do operador com espera, prazo, cancelamento, incerteza
  e o fato de a continuação de goal não esperar o job.
- [x] Preencher o registro abaixo com desenho de dono, limites, corridas,
  comportamento medido na Fase 1 e desfechos depois do restart de fixture.
- [x] Deixar explícito o que o Plano 18 já pode referenciar: ID reservado,
  estados e a regra de não relançar. Sem implementar o dispatcher aqui.

**Concluída quando** o guia e o registro baterem com os testes da Fase 6.

## Verificação

Rodar com Bun 1.4.2 a partir do diretório do pacote. Reusar resultado só
enquanto o artefato e o ambiente forem os mesmos.

| Fases | Verificação de partida |
| --- | --- |
| 1 e 3 | `packages/core` — `bun test test/process/process.test.ts test/tool-bash.test.ts` e o teste novo de filhos. |
| 2 e 6 | O teste do recibo no pacote que ficar com o armazenamento, mais a reabertura do diretório de fixture. |
| 4 e 5 | `packages/core` — `bun test test/tool-bash.test.ts test/background-job.test.ts`. Acrescentar o teste de dono cruzado no pacote da ferramenta de consulta. |
| 7 | `bun typecheck` nos pacotes alterados. `check:arch` se o delta mexer em fonte incorporada ou fronteira de pacote. |

Não gerar cliente: o piloto não muda HttpApi pública. Não editar
`src/generated`.

## Síntese para o registro

O contrato está na [ADR 0058](../../decisions/0058-v2-background-shell.md). O guia
do operador está em [background-shell.md](../../guides/background-shell.md).
Nenhum pacote de código mudou nesta fase. `check:arch` não se aplica.

**Dono.** No piloto o dono é a sessão que executou o `bash`, na Location
canônica. O ID é o tool-call, reservado antes do spawn. O tipo `schedule`
está no recibo e não tem produtor. `shell_job` e `shell_job_cancel` recusam
outro dono sem devolver saída nem comando. A permissão `bash` ocorre antes
da reserva.

**Limites.** `timeout` padrão 120000 ms, máximo 600000 ms, encerra o processo
quando o caminho optante não está pedido. `deadline` máximo 30 minutos é o
prazo absoluto só com `background: true`. Saída cortada em 8 MiB. Listagem
esconde terminal depois de 24 h. Leitura por ID até 7 dias.

**Corridas.** Saída natural contra o fim da espera produz uma classificação.
Prazo absoluto contra saída natural produz um terminal. O supervisor grava
esse terminal depois de a saída fechar. A segunda entrega não cria outro
registro. O término não acorda o runner.

**Fase 1.** No POSIX, `runToSink` devolve um resultado. Saída 7 antes do
prazo traz código e `timedOut` falso. Prazo vencido não traz código e marca
`timedOut`. O grupo do `bash` para no `SIGTERM`; o `forceKillAfter` de 3 s
não foi o desfecho da fixture. `BackgroundJob.cancel` só existe no mapa do
processo. O template da unit diz `Type=simple`, `KillMode=mixed`,
`TimeoutStopSec=60`, `MemoryMax=5G`. A unit do host não foi lida.

**Restart de fixture.** `reserved` continua `reserved`, sem marcador.
`running` que o supervisor novo não lançou abre uma vez como `uncertain`,
motivo `restart`, com o PID ainda vivo e sem segundo processo. A segunda
`recover` conserva `completedAt`. `stopSession` cancela só a sessão pedida.
O caminho optante desligado devolve chamadas novas ao `timeout` que encerra
e deixa o job já `running` legível e cancelável.

**Plano 18.** Pode referenciar o ID reservado, os seis estados e a regra de
não relançar. O dispatcher não foi implementado aqui.

## Registro de execução

| Data | Escopo | Resultado |
| --- | --- | --- |
| 2026-11-26 | Revisão do plano contra os Planos 15 e 16 e contra `bash.ts`, `process.ts`, `background-job.ts` e o template da unit nativa. | O `bash` encerra o processo no timeout. O `BackgroundJob` não é durável e não é usado pelo `bash` V2. O Plano 16 não detecta esse trabalho. Implementação ainda não começou. |
| 2026-11-26 | Fase 1 no checkout, Bun 1.4.2, `packages/core`: `test/process/process.test.ts`, `test/tool-bash.test.ts`, `test/background-job.test.ts`. | No POSIX, `runToSink` com timeout devolve um único resultado. Saída 7 antes do prazo: `exitCode` 7 e `timedOut` falso. Prazo vencido: `exitCode` ausente e `timedOut` verdadeiro. Um processo detached que gera filho e os dois escrevem um marcador: ao vencer o timeout o marcador para e o PID do filho não responde. O `bash` V2, com o mesmo `AppProcess`, faz isso pelo `/bin/sh`: o loop em segundo plano e o loop do shell param juntos no timeout de 800 ms, e o `SIGTERM` no grupo basta; o `forceKillAfter` de 3 s não chegou a ser o desfecho dessa fixture. `BackgroundJob.cancel` interrompe o `Effect` filho, grava `cancelled` só naquele mapa, não tem PID e um `make()` novo não vê o ID. O template versionado diz `Type=simple`, `KillMode=mixed`, `TimeoutStopSec=60`, `MemoryMax=5G`. A unit efetiva do host não foi lida. Queda do servidor, reparent de órfão e reutilização de PID continuam por medir. |
| 2026-11-26 | Fase 2 no checkout, Bun 1.4.2, `packages/core` `test/shell-job-receipt.test.ts`. | O recibo vive em `packages/core/src/shell-job-receipt.ts`, num diretório próprio. Não usa o shard do goal nem a tabela de runs. A reserva idêntica devolve o mesmo recibo. Outro comando ou outro dono no mesmo ID conflita, inclusive num segundo processo. Transição só segue `reserved` → `running` ou `uncertain`, e `running` → `completed`, `error`, `cancelled` ou `uncertain`. A saída fica em arquivo separado, cortada em `ToolOutputStore.MAX_STORED_BYTES`. O JSON de interface tem o hash, não o texto do comando. Consulta normal esconde job terminal depois de 24 h. Leitura por ID segue até 7 dias. Apagar o recibo remove só os arquivos daquele ID. O `bash` ainda não grava esse recibo. O dono `schedule` está no tipo e não tem produtor. |
| 2026-11-26 | Fase 3 no checkout, Bun 1.4.2, `packages/core` `test/shell-supervisor.test.ts`. `bun typecheck` em `packages/core`. | `ShellSupervisor` reserva, grava PID e o starttime de `/proc`, e só então marca `running`. Saída 4 dentro da espera devolve um inline `error` com motivo `exit`, uma vez. A espera de 200 ms devolve `running` com o filho ainda a escrever. O cancelamento grava `cancelRequestedAt` enquanto o estado segue `running`, sinaliza o grupo e só depois grava `cancelled`. O marcador para e o filho não responde. O prazo absoluto grava um único `error` com motivo `deadline`. `stop` encerra o job cuja identidade confere (`cancelled`, motivo `shutdown`) e deixa `uncertain` quando o starttime do recibo não confere, sem sinalizar esse PID. `BackgroundJob` espelha o vivo deste processo; um `make()` novo não vê o ID. O `bash` ainda não chama o supervisor. |
| 2026-11-26 | Fase 4 no checkout, Bun 1.4.2, `packages/core` `test/tool-bash.test.ts` e `test/shell-supervisor.test.ts`. `bun typecheck` em `packages/core`. | `background: true` e `deadline` (teto 30 min) pedem a espera. Sem os dois juntos a chamada segue o `timeout` que encerra o processo; o texto antigo de timeout permanece. A permissão `bash` continua antes da reserva: recusa não grava job. `printf` dentro da espera devolve `exit` 0 e a saída. Um loop que passa da espera devolve o ID, `running` e `deadlineAt`, sem `exit`. O marcador segue a crescer depois do retorno. O default com filho continua a matar o grupo no timeout. O supervisor só grava o terminal depois de o stream de saída fechar. Consulta e cancelamento como ferramenta do dono ficam na Fase 5. |
| 2026-11-26 | Fase 5 no checkout, Bun 1.4.2, `packages/core`: `test/tool-bash.test.ts`, `test/shell-job-delivery.test.ts`, `test/shell-job-session.test.ts`, `test/shell-supervisor.test.ts`, `test/background-job.test.ts`. `bun typecheck` em `packages/core`. Guia `positronic/docs/guides/background-shell.md`. | `shell_job` e `shell_job_cancel` leem e cancelam pelo ID no mesmo servidor. Os dois exigem a sessão dona e a mesma Location. Outro dono recebe recusa sem saída e sem comando. O estado terminal grava um `.delivered` ligado ao tool-call; a segunda escrita conserva o arquivo. O término não chama `SessionExecution.wake` e não admite inbox. Uma entrada nova da sessão é admitida com o job ainda `running`, e o wake dessa entrada continua único depois do cancelamento. A frase de `uncertain` está no guia. |
| 2026-11-26 | Fase 6 no checkout, Bun 1.4.2, `packages/core`: `test/shell-supervisor.test.ts`, `test/shell-job-receipt.test.ts`, `test/tool-bash.test.ts`, `test/background-job.test.ts`, `test/process/process.test.ts`. `bun typecheck` em `packages/core`. | `recover` deixa `reserved` como está e não cria o marcador. Um `running` que este supervisor não lançou abre uma vez como `uncertain`, motivo `restart`, com o mesmo PID ainda vivo: não há sinal e não há segundo processo. A segunda abertura conserva o `completedAt`. `stopSession` encerra só a sessão pedida (`cancelled`, motivo `shutdown`) e o job da outra sessão segue `running`. O `bash` chama `recover` ao subir. `ShellBackground.set(false)` manda a chamada nova pelo `timeout` que encerra, sem reserva; o job que já estava `running` ainda é lido e cancelado. Suíte verde não qualifica a release instalada. |
| 2026-11-26 | Fase 7, só documentação. ADR 0058, guia `positronic/docs/guides/background-shell.md`, síntese neste plano e a referência no Plano 18. Sem mudança de pacote, sem `bun typecheck` e sem `check:arch`. | O contrato do supervisor não entrou no corpo da ADR 0057. A ADR 0058, da mesma família, aponta para este plano. O guia cobre espera, prazo, cancelamento, a frase de `uncertain` e o fato de a continuação de goal não esperar o job, nos limites medidos nas Fases 1 e 6. O Plano 18 pode citar ID reservado, estados e a regra de não relançar. O dispatcher não foi implementado. |
| 2026-11-26 | Revisão do código das Fases 1–7 no checkout. Bun 1.4.2, `packages/core`: `test/shell-supervisor.test.ts`, `test/shell-job-receipt.test.ts`, `test/tool-bash.test.ts`, `test/shell-job-delivery.test.ts`, `test/shell-job-session.test.ts`, `test/background-job.test.ts`. `bun typecheck` em `packages/core`. | Um segundo `launch` do mesmo ID e da mesma intenção não cria outro processo: estado já `running` ou terminal devolve o recibo existente, e o código de saída fica no recibo. Falha antes de publicar o vivo fecha o escopo. JSON ou comando incompleto deixa de derrubar a listagem. A release instalada não foi qualificada. |
