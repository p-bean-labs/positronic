# Plano 18 — Comandos fixos de shell agendados

**Encerrado no checkout em 2026-12-26.** Executar um comando fixo aprovado por
horário, intervalo ou cron, sem chamada ao modelo. O primeiro cenário gera um
relatório determinístico numa Location de fixture. A execução usa o supervisor
e os recibos do Plano 17. A agenda reusa a autorização e o histórico de
`/schedule`, com o contrato de recibos da primeira entrega do Plano 15.
[Plano 15](15-POSITRONIC_SCHEDULE_V2_TARGETS_PLAN.md) ·
[Plano 16](16-POSITRONIC_V2_GOAL_CONTINUATION_PLAN.md) ·
[Plano 17](17-POSITRONIC_V2_BACKGROUND_SHELL_PLAN.md) ·
[ADR 0020](../../decisions/0020-schedule-run-authorization.md) ·
[ADR 0058](../../decisions/0058-v2-background-shell.md) ·
[Guia](../../guides/fixed-shell.md) ·
[OpenCode PR #65186](https://github.com/anomalyco/opencode/pull/65186) ·
[Ajustes upstream #65217](https://github.com/anomalyco/opencode/pull/65217) ·
[SHA b7f0b90dc03c](https://github.com/anomalyco/opencode/commit/b7f0b90dc03cd2c1ecc594c8160b91027d916a33)

O risco é a autoridade do comando. Mesmo fixo, ele corre com o usuário do
serviço e pode alcançar arquivos, rede e, no ambiente nativo, o Docker Engine.
A aprovação cobre a revisão exata. Qualquer alteração que mude a execução
invalida essa aprovação. Política e identidade do diretório são conferidas de
novo imediatamente antes do spawn. Um resultado ambíguo depois de queda fica
incerto e não é relançado.

## Entregas e dependências

- [x] **Revisão do plano.** Conferir os Planos 15, 16 e 17 no checkout e o
  estado real de agenda, dispatcher e supervisor.
- [x] **Etapa 1 — Ação discriminada, formato e fingerprint.** Sem spawn.
  Definições atuais de prompt continuam válidas e com o mesmo fingerprint.
- [x] **Etapa 2 — Aprovação sem grants de sessão.** Comando, shell, projeto,
  Location, diretório canônico e prazo entram na revisão. Segredos ficam fora
  do histórico.
- [x] **Etapa 3 — Um slot e a intenção antes do spawn.** Claim da ocorrência,
  sobreposição pulada e reserva do job com dono `schedule`.
- [x] **Etapa 4 — Lançamento pelo supervisor.** Política e identidade do
  diretório na hora do spawn. Sem admissão de prompt e sem chamada ao modelo.
- [x] **Etapa 5 — Desfecho, cancelamento e incerteza.** Prazo, saída truncada,
  código de saída e slot bloqueado enquanto o processo ou a sua presença
  forem incertos.
- [x] **Etapa 6 — CLI, TUI e histórico.** Autorização obsoleta, revogação,
  sobreposição, timeout e incerteza no fluxo que já existe.
- [x] **Etapa 7 — Contrato, desativação e registro.** ADR de autorização, guia
  curto e a prova de que desligar a ação não apaga definição nem histórico.

Fora de escopo: substituição do comando a partir de eventos, prompts ou
respostas; sessão filha; painel novo da TUI; observação HTTP pública do job;
parser novo de aprovação; PowerShell; mudança de baseline do OpenCode;
rebuild da release nativa; detector de trabalho em segundo plano no Plano 16.
A qualificação da release instalada do Plano 15 não bloqueia este plano.

## O que os planos anteriores entregam

Revisão de 2026-11-26 sobre os planos e o checkout.

| Contrato já no checkout | Uso neste plano |
| --- | --- |
| Plano 15, Fases 1–4 e 6. A Fase 5 tem CLI, HTTP, workshop e piloto de fixture; o rollback em versão anterior instalada continua ação do operador. | Reusar claim, lease, recibo por ocorrência e a regra de não repetir trabalho com possível efeito. A ação de hoje é prompt: `wake_session`, `run_skill` ou `notify_only`, com `prompt` obrigatório. |
| Fingerprint v1 preservado. Alvo V2 acrescenta `authorizationVersion: 2`. `authorizationState` devolve `grants-absent` quando não há grants, mesmo com fingerprint corrente. | O comando fixo não exige grants de ferramentas de sessão. A ausência de grants não pode ser lida como recusa dessa ação. Mudar de prompt para comando fixo muda o fingerprint e invalida a aprovação anterior. |
| Recibo V2 com `action: "wake_session"`. Dispatcher reclama ocorrências devidas, retoma runs abertos e, se o trigger ficar incerto, grava incerteza e desliga o replay. | O run de comando fixo guarda o ID do job de shell. O dispatcher não acorda sessão nem admite inbox para essa ação. |
| Plano 16 fechado. A continuação de goal não espera job de shell e não observa a agenda como produtor de processo. | Esta ação não promove mensagem e não chama o modelo, então não abre fronteira de ociosidade. Não herda grants da cadeia de um run de prompt. |
| ADR 0058 e Plano 17, Fases 1–7. ID reservado antes do spawn. Estados `reserved`, `running`, `completed`, `error`, `cancelled`, `uncertain`. `reserved` não vira `running` na reabertura. `running` sem prova de término abre como `uncertain` e não é sinalizado nem relançado. | O Plano 18 é o primeiro produtor do dono `{ type: "schedule", scheduleID, runID }`. Não redefine o ciclo do processo. |
| `ShellSupervisor.launch` exige diretório do recibo, Location, `toolCallID`, comando, espera e prazo. A entrega terminal grava um artefato ligado ao tool-call da sessão e não acorda o runner. `stopSession` só encerra jobs daquela sessão. Saída cortada em 8 MiB. Listagem esconde terminal depois de 24 h. Leitura por ID até 7 dias. Prazo absoluto do `bash` optante: no máximo 30 minutos. | O ID estável da ocorrência ocupa o lugar do tool-call. A entrega de sessão não roda para dono `schedule`. O prazo aprovado cabe no teto que o supervisor já aplica. Cancelar é pelo ID do job, conferindo agenda e run. |

## Como o código se comporta hoje

Revisão de 2026-11-26 sobre as fontes do checkout.

| Área | Estado no Positronic | Trabalho para este plano |
| --- | --- | --- |
| Definição | `packages/positronic-schedule/src/schema.ts` exige `prompt` com tamanho mínimo 1. Não há ação de shell, diretório, shell efetivo nem prazo de processo. O recibo só aceita `action: "wake_session"`. | Acrescentar a ação de forma aditiva. Definição sem o campo novo continua prompt. |
| Fingerprint | `authorization.ts` inclui kind, trigger, prompt, tempo, projeto, sessão, alvo, skill e grants. Não inclui comando, diretório nem prazo de processo. | Incluir os campos que mudam a execução. Não alterar o digest das definições que continuam prompt. |
| Autorização | Sem grants, o estado é `grants-absent`. Fingerprint diferente ou invalidação V2 é `approval-stale`. | Aprovação própria da ação fixa, válida sem grants de sessão, obsoleta quando o digest muda. |
| Dispatcher | `dispatcher.ts` faz claim, recupera run aberto e delega a `trigger` ou `recover`. Incerteza desliga o replay. Não há ramo de shell. | Um ramo que reserva o job e chama o supervisor. Sobreposição vira ocorrência `skipped`, com motivo, sem segundo spawn. |
| Supervisor | `shell-job-receipt.ts` já nomeia o dono `schedule` e não tem produtor. `shell-supervisor.ts` compara a intenção no segundo `launch` do mesmo ID. Queda depois do spawn fica `uncertain`. | Produzir esse dono. Não relançar ID incerto. Enquanto a presença do processo for incerta, a agenda não abre outro slot. |
| Entrega | `ShellJobDelivery.attach` grava o terminal na sessão dona. Consulta e cancelamento de ferramenta exigem a sessão. | Histórico da agenda mostra estado, código e recorte. Não anexar o resultado a uma sessão e não admitir prompt. |
| Política | `policy-decision.ts` já recusa ou pula o run de prompt. ADR 0055 continua a descrever o alcance do usuário nativo sobre o Engine. | A mesma decisão de política, aplicada ao comando fixo imediatamente antes do spawn. A aprovação não amplia o usuário do processo. |

## Contrato

- A ação é discriminada. Prompt permanece o default das definições atuais.
  A ação fixa guarda o comando literal, o shell efetivo, o projeto, a
  Location, o diretório canônico e o prazo. Não há substituição a partir de
  eventos, prompts ou respostas. Ambiente e valores de configuração que mudem
  a execução entram na revisão. Segredo não entra no histórico nem no JSON de
  interface; o comando fica no registro protegido pelo mesmo critério dos
  corpos de agenda. O recibo de interface leva o hash.
- A aprovação é o fingerprint dessa revisão, no fluxo que já existe, mesmo
  sem grants de ferramentas de sessão. Alteração que mude a execução invalida
  a aprovação. A política aplicável continua a decidir o lançamento. Identidade
  do diretório é conferida de novo imediatamente antes do spawn. Caminho
  trocado ou symlink que passe a apontar para outro inode recusa o lançamento
  daquela ocorrência. O processo tem a autoridade do usuário nativo, nos
  termos da política, incluindo o que esse usuário alcança no Engine, na rede
  e no disco.
- Há um único slot ativo por agenda. A intenção do run é persistida antes do
  spawn. O ID do job é estável para aquela ocorrência e é reservado antes do
  spawn, com dono `schedule` e o `runID`. Sobreposição é ocorrência pulada,
  com motivo, e não cria outro job. Cancelamento pedido conserva o slot até
  o supervisor confirmar que o processo parou.
- Os estados do processo continuam os da ADR 0058. O run da agenda observa
  esse recibo: código de saída, recorte de saída e estado terminal. Prazo
  rígido cancela pelo supervisor. Run interrompido com possível efeito e sem
  desfecho comprovável fica `uncertain` e conserva o recibo. Se a presença do
  processo continuar incerta, a agenda não lança de novo até o slot ser
  reconciliado. Reconciliar é por ID de run e de job. Não há replay automático.
- Contagem de admissões de prompt e de chamadas ao modelo para esta ação é
  zero. O término não chama `SessionExecution.wake`.

## Etapa 1 — Ação discriminada, formato e fingerprint

Sem spawn e sem mudança de dispatcher.

- [x] Estender schema, codec Markdown e validação com a ação de comando fixo
  ao lado da ação de prompt. Ausência do campo continua prompt. `prompt`
  deixa de ser obrigatório só na ação fixa; o comando literal passa a ser
  obrigatório nela.
- [x] Versionar o fingerprint como o Plano 15 versionou o alvo V2. Definição
  de prompt sem os campos novos produz o mesmo digest de hoje.
- [x] Incluir no digest da ação fixa comando, shell, projeto, Location,
  diretório canônico e prazo. Não incluir segredo nem ambiente não aprovado.
- [x] Cobrir leitura de definição antiga, rejeição de comando vazio e conflito
  entre ação de prompt e campos de shell.

**Concluída quando** uma definição de prompt já gravada preservar fingerprint
e uma definição fixa inválida falhar antes de qualquer run.

## Etapa 2 — Aprovação sem grants de sessão

- [x] Registrar o fingerprint da ação fixa no fluxo de aprovação existente.
  Estado corrente sem lista de grants de sessão. `approval-stale` quando o
  digest deixa de bater.
- [x] Exibir comando, shell, projeto, Location, diretório e prazo na edição e
  na autorização que já existem. A edição que mude qualquer um desses campos
  invalida a aprovação aplicável.
- [x] Documentar o alcance: o processo corre como o usuário do serviço. A
  decisão registrada autoriza o comando com essa autoridade nos termos da
  política, incluindo ADR 0055 quando o Engine estiver acessível a esse
  usuário.
- [x] Fixar a regra do diretório: a aprovação guarda o caminho canônico e a
  identidade observada. A Etapa 4 recusa a ocorrência se essa identidade
  mudar.

**Concluída quando** a ação fixa puder ficar aprovada sem grants e uma edição
do comando marcar a aprovação como obsoleta.

## Etapa 3 — Um slot e a intenção antes do spawn

Ainda sem processo. A reserva do recibo de shell pode existir; o spawn fica
na Etapa 4.

- [x] No dispatcher, reconhecer a ação fixa. Claim da ocorrência continua a
  ser o do Plano 15. Uma agenda que já tem run não terminal não abre outra
  ocorrência: o resultado é `skipped`, com motivo de sobreposição.
- [x] Persistir a intenção do run, com o ID do job derivado da ocorrência,
  antes de chamar o supervisor. Repetir a mesma intenção reconcilia. Outro
  comando, outro dono ou outra Location no mesmo ID conflita.
- [x] Reservar com dono `{ type: "schedule", scheduleID, runID }`. Reserva sem
  spawn permanece `reserved` na reabertura, como na ADR 0058.
- [x] Provar duas ocorrências simultâneas: um claim e um skip, sem segundo
  recibo de shell.

**Concluída quando** a sobreposição não criar job e a reserva sobreviver a
reabrir o diretório sem virar `running`.

## Etapa 4 — Lançamento pelo supervisor

- [x] Imediatamente antes do spawn, reler política, revogação, aprovação
  corrente e a identidade do diretório. Falha nessa leitura não spawna e
  fecha a ocorrência como bloqueada ou pulada, com o motivo já usado pela
  agenda.
- [x] Chamar `ShellSupervisor.launch` com o ID reservado, a Location de
  fixture, o comando literal e o prazo aprovado dentro do teto do supervisor.
  O lugar de `toolCallID` é o ID estável da ocorrência, não um tool-call de
  sessão.
- [x] Não anexar entrega de sessão, não admitir `session_input` e não chamar
  o modelo. O piloto é um comando inofensivo cujo efeito local é fácil de
  contar, numa Location de fixture.
- [x] Saída natural dentro da espera devolve o terminal inline no run. Saída
  que passa da espera deixa o job `running` e o run observável pelo ID.

**Concluída quando** a fixture mostrar exatamente um efeito local e zero
admissões de prompt.

## Etapa 5 — Desfecho, cancelamento e incerteza

- [x] Mapear `completed` e `error` do job para o desfecho do run, com código
  de saída e recorte no teto já usado pelo `ToolOutputStore`. `cancelled`
  conserva o motivo.
- [x] Prazo rígido usa o cancelamento do supervisor. O slot só libera depois
  do estado terminal. Descendentes entram na coleta que o Plano 17 já mede.
- [x] Queda antes do spawn: a reserva não vira `running` e a ocorrência pode
  ser reconciliada sem efeito. Queda depois do spawn: `uncertain`, recibo
  conservado, sem segundo processo e sem sinal a um PID relido.
- [x] Presença incerta bloqueia novo lançamento daquela agenda até o slot ser
  reconciliado por ID de run e de job. Resposta perdida do dispatcher segue
  a mesma regra de incerteza que já desliga o replay.
- [x] Desligar a ação: ocorrências novas são recusadas; job já reservado ou
  `running` continua reconciliável e cancelável; definição e histórico
  permanecem.

**Concluída quando** a fixture mostrar um único terminal por ID e a recuperação
sem prova de término permanecer `uncertain`, com a agenda sem novo spawn.

## Etapa 6 — CLI, TUI e histórico

- [x] Mostrar a ação, os parâmetros de execução e o estado da aprovação nas
  superfícies de agenda que já editam e autorizam.
- [x] No histórico do run, mostrar sobreposição, revogação, timeout, código,
  recorte e incerteza. Autorização obsoleta aparece antes de qualquer
  tentativa de spawn.
- [x] Cancelar pelo fluxo existente, encaminhando o ID do job ao supervisor e
  só então fechando o slot.
- [x] Cobrir a troca de ação de prompt para comando fixo: o fingerprint
  anterior é recusado e não há admissão residual.

**Concluída quando** as superfícies existentes distinguirem aprovação
obsoleta, skip por sobreposição e run incerto sem criar um painel novo.

## Etapa 7 — Contrato, desativação e registro

- [x] Atualizar a ADR 0020 com a ação fixa, a aprovação sem grants de sessão
  e a regra de não relançar. Apontar a ADR 0058 para o ciclo do processo e
  a ADR 0055 para o alcance do usuário.
- [x] Escrever o guia curto do operador: comando literal, prazo, cancelamento,
  incerteza e a frase já fixada na ADR 0058 quando o estado for `uncertain`.
- [x] Rodar as suítes focadas abaixo com Bun 1.4.2, a partir de cada pacote.
- [x] Preencher o registro com comando de fixture, fingerprint, política
  efetiva e os resultados de concorrência e recuperação.

**Concluída quando** o guia, a ADR e o registro baterem com os testes da
Etapa 5.

## Verificação

Rodar com Bun 1.4.2 a partir do diretório do pacote. Reusar resultado só
enquanto o artefato e o ambiente forem os mesmos.

| Etapas | Verificação de partida |
| --- | --- |
| 1 e 2 | `packages/positronic-schedule` — testes de schema, fingerprint e autorização. Uma definição de prompt gravada antes da mudança conserva o digest. |
| 3 e 5 | Testes do dispatcher e do recibo de shell: claim único, skip de sobreposição, reserva sem spawn, `uncertain` após reabertura. |
| 4 | Fixture com efeito local contável, Location isolada, mais `packages/core` `test/shell-supervisor.test.ts` no que o lançamento reusar. |
| 6 | Testes de CLI de agenda e o render do workshop que já cobre o destino V2. |
| 7 | `bun typecheck` nos pacotes alterados. `check:arch` se o delta mexer em fonte incorporada ou fronteira de pacote. |

Não gerar cliente enquanto a HttpApi pública não mudar. Não editar
`src/generated`. Suíte verde não qualifica a release instalada.

Cenários que as etapas têm de cobrir em conjunto: comando e diretório
aprovados; edição e revogação concorrentes; diretório alterado; Location
divergente; saída grande; exit não zero; timeout com descendentes; duas
ocorrências simultâneas; interrupção antes e depois do spawn; troca de prompt
para comando fixo.

## Registro de execução

| Data | Escopo | Resultado |
| --- | --- | --- |
| 2026-12-26 | Desligamento do `opencode serve` no checkout. Bun 1.4.2, `packages/opencode` `test/cli/positronic-schedule-fixed-shell-shutdown.test.ts`, 1 teste, 11 asserções, cerca de 21 s. | Dois processos no mesmo `POSITRONIC_HOME`. O primeiro aprova `sleep 45` como `fixed_shell` e recebe SIGTERM com o job `running`. O filho morre. O recibo fica `cancelled` com motivo `shutdown`, ou `uncertain` se a espera do supervisor estoura. O segundo `serve` não cria outro recibo. Depois que o lease do dispatcher expira, o mesmo run sai de `running` sem um segundo processo. `server.stop(true)` fecha o escopo do listener, e o finalizer da layer chama `ShellSupervisor.stop`. A Etapa 7 do Plano 19 continua aberta. |
| 2026-11-27 | Observação da Fase 4 do Plano 23, no checkout, com `opencode serve` e HOME isolado. | O servidor não parava os processos de shell vivos ao encerrar. A prova de 2026-12-26 cobre esse desligamento: o escopo do listener chama `ShellSupervisor.stop` antes do processo sair. |
| 2026-11-26 | Revisão do checkout do Plano 18. Bun 1.4.2, `packages/positronic-schedule` `test/dispatcher.test.ts` e `test/store.test.ts` 40/40. | Reabertura com falha de leitura do recibo deixa o run `uncertain`, com a frase da ADR 0058, e não libera o slot. Ausência do arquivo continua `skipped` sem efeito. O cancelamento usa o diretório gravado na intenção. |
| 2026-11-26 | Etapa 7 no checkout. Bun 1.4.2, `packages/positronic-schedule` `test/dispatcher.test.ts` e `test/store.test.ts` 39/39. Sem mudança de pacote, então sem `bun typecheck` e sem `check:arch`. | ADR 0020 descreve a ação fixa, a aprovação sem grants, a releitura de inode e de `schedule.trigger.fixed_shell`, e a pausa que recusa ocorrência nova sem apagar definição nem histórico. A ADR 0058 continua o ciclo do processo e passa a nomear o produtor `schedule`. A ADR 0055 continua o alcance do usuário. O guia é `positronic/docs/guides/fixed-shell.md`. A frase de `uncertain` é a da ADR 0058. Comandos da fixture: `printf hi; exit 3` (`failed`, um spawn), `printf no` (reserva sem spawn, reabertura `reserved`), `sleep 30` (`uncertain` por outro supervisor, PID vivo, sem segundo spawn) e o Node de prazo 800 ms (`deadline`, filho encerrado, um recibo). Política de recusa: `skipped` / `policy-deny`, zero prompts. Digest de exemplo da forma com id `sched_fixture`, diretório `/tmp/positronic-shell-fixture` e comando `printf hi; exit 3`: `a5c5a519ac9ff229a2931c7ed72007347352bcd223a2f2d466fc1dfa45e6425c`. O inode fica fora. A release instalada não foi qualificada. |
| 2026-11-26 | Revisão contra os Planos 15, 16 e 17 e contra `schema.ts`, `authorization.ts`, `dispatcher.ts`, `shell-job-receipt.ts`, `shell-supervisor.ts` e a ADR 0058. | A agenda só modela prompt e trata ausência de grants como autorização faltante. O dono `schedule` está no recibo e não tem produtor. O supervisor já reserva o ID, nomeia os seis estados e não relança incerteza. A entrega terminal ainda é de sessão. Implementação da ação fixa ainda não começou. |
| 2026-11-26 | Etapa 1 no checkout. Bun 1.4.2, `packages/positronic-schedule`: `test/store.test.ts` 25/25 e `bun typecheck`. | A ação `shell` com trigger `fixed_shell` grava comando, shell, projeto, Location, diretório e `deadline_ms` no Markdown. O corpo fica vazio. Comando vazio, prompt junto da ação e campos de shell numa ação de prompt falham na validação. O fingerprint dessa ação leva `authorizationVersion: 3` e não leva segredo. Uma definição de prompt sem o campo, inclusive um Markdown anterior à ação, conserva o digest v1. O dispatcher não mudou. |
| 2026-11-26 | Etapa 2 no checkout. Bun 1.4.2, `packages/positronic-schedule` `test/store.test.ts` 25/25 e `bun typecheck`. `packages/opencode` `bun typecheck`. | `approveShell` grava o fingerprint e `directory_identity` (`device:inode`) sem grants. O estado fica `current`. `updateShell` de um campo de execução exige confirmação, conserva o fingerprint anterior e fica `approval-stale`, limpando a identidade. `setGrants` vazio revoga. O digest v1 de prompt não mudou. A identidade não entra no digest; a Etapa 4 compara o inode na hora do spawn. CLI `authorize --approve-automation` e `revise-shell` mostram comando, shell, projeto, Location, diretório e prazo. A lista HTTP ainda omite `fixed_shell` até a Etapa 6. A ADR 0020 fica para a Etapa 7. O alcance está no contrato `experimental.positronic.schedule.approve-shell`: o processo corre como o usuário do serviço, inclusive o Engine quando a ADR 0055 se aplica. |
| 2026-11-26 | Etapa 3 no checkout. Bun 1.4.2, `packages/positronic-schedule` `test/dispatcher.test.ts` e `test/store.test.ts` 36/36 e `bun typecheck`. `packages/opencode` `bun typecheck`. | O dispatcher trata `shell` fora do trigger de prompt. A intenção fica em `schedule_shell_intents` antes da reserva. O ID do job é o ID do run. O recibo em `$HOME/shell-jobs` nasce `reserved`, dono `schedule`, e uma segunda abertura continua `reserved`. A mesma intenção reconcilia; outro comando conflita. Com um run `running`, a ocorrência seguinte é `skipped` com motivo `overlap` e não cria outro recibo. Sem aprovação corrente não há reserva. Não há spawn. |
| 2026-11-26 | Etapa 6 no checkout. Bun 1.4.2, `packages/positronic-schedule` teste da troca prompt→shell, `packages/tui` `schedule-workshop.test.tsx` 14/14, `bun typecheck` em `opencode` e `tui`. | A lista HTTP e o detalhe da workshop mostram ação, comando, shell, Location, diretório, prazo e `approval-stale` antes de spawn. O histórico imprime sobreposição, código de saída, recorte e a frase de incerteza. `positronic schedule cancel <name> <runID> --server` chama o supervisor do processo que reservou o job; o slot só fecha depois dessa chamada. Trocar a definição de prompt para shell invalida o fingerprint anterior e não admite prompt. A HttpApi pública do cliente não mudou. |
| 2026-11-26 | Etapa 5 no checkout. Bun 1.4.2, `packages/positronic-schedule` `test/dispatcher.test.ts` e `test/store.test.ts` 38/38, mais `bun typecheck` em `positronic-schedule` e `opencode`. | `completed` vira `succeeded` e `error` vira `failed`, com código de saída e o recorte já limitado a 8 MiB no recibo. `cancelled` conserva o motivo. O prazo é o do supervisor; o slot só fecha com estado terminal, e o grupo do processo inclui o descendente. Reserva sem spawn reconcilia a ocorrência sem efeito e continua `reserved`. Recibo `running` reaberto por outro supervisor fica `uncertain`, sem sinal ao PID e sem segundo processo. Esse run bloqueia a agenda até `reconcileShell(runID, jobID)`. `markRunningUncertain` não reclassifica intenção de shell. Pausar recusa ocorrência nova e conserva definição e histórico. Cancelar antes do spawn libera o slot sem processo. |
| 2026-11-26 | Etapa 4 no checkout. Bun 1.4.2, `packages/positronic-schedule` `test/dispatcher.test.ts` e `test/store.test.ts` 37/37. `bun typecheck` em `positronic-schedule`, `opencode` e `core`. | Com a reserva ainda `reserved`, o dispatcher relê a agenda, a identidade `device:inode` e a política. Revogação fecha `blocked`/`grants-absent`. Identidade trocada ou política `deny` fecha `skipped` e não spawna. `ShellSupervisor.launch` usa o ID do run como job e `toolCallID`, o comando literal e o prazo aprovado. A espera inline é no máximo 2 s. Saída dentro da espera conclui o run; saída além dela deixa `pending` com o job `running`, e um segundo tick não cria outro efeito. Dono `schedule` não grava entrega de sessão. O trigger de prompt não roda. O desfecho tardio, o cancelamento e a incerteza ficam na Etapa 5. |
