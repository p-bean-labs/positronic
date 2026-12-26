# ADR 0058 — Supervisor do shell V2 em segundo plano

- **Status:** Accepted no checkout. A release instalada não foi qualificada por este contrato.
- **Data:** 2026-11-26.
- **Decisor:** Bill Kopp, único owner e decisor.
- **Escopo:** espera, prazo, dono, cancelamento e recuperação do `bash` V2 no servidor.
- **Relacionadas:** [0057](./0057-native-agent-runtime.md).
- **Evidência:** [Plano 17](../plans/closed/17-POSITRONIC_V2_BACKGROUND_SHELL_PLAN.md).

## Contexto

O `bash` V2 já resolvia a Location, pedia permissão e encerrava o processo
quando `timeout` vencia. O `BackgroundJob` do Core é um mapa do processo:
não tem dono, Location nem PID, e um `make()` novo não vê o ID. A ADR 0057
fixa a execução nativa do agente e não descreve o ciclo de um comando que
continua depois da espera interativa.

## Decisão

A continuação depois da espera é optante. `background: true` e `deadline`
entram juntos. `deadline` é o prazo absoluto, no máximo 30 minutos. Nesse
caminho, `timeout` é só a espera. Sem os dois, `timeout` continua a encerrar
o processo. Os dois limites não ficam ativos na mesma chamada.

O ID do job é o tool-call e é reservado antes do spawn. O dono do piloto de
sessão é a sessão que lançou o comando, na Location canônica em que ele
correu. O tipo `schedule` no recibo tem produtor no Plano 18: o ID do job é
o ID do run, e o dono é `{ type: "schedule", scheduleID, runID }`. Este ciclo
de estados não muda por esse produtor. Consulta e cancelamento de sessão
conferem sessão e Location. Outro dono de sessão recebe recusa sem saída e
sem comando. A permissão `bash` é exigida antes da reserva de sessão e não é
pedida de novo na leitura. O comando fixo da agenda usa a aprovação da
ADR 0020 e o gate `schedule.trigger.fixed_shell`, não o grant de `bash` da
sessão.

O recibo durável é o contrato. O `BackgroundJob` só espelha o que este
processo lançou. Os estados são `reserved`, `running`, `completed`, `error`,
`cancelled` e `uncertain`. A saída fica à parte, no teto do
`ToolOutputStore`. Consulta normal esconde job terminal depois de 24 h.
Leitura por ID segue até 7 dias.

Uma corrida produz um único estado terminal. O término grava uma vez o
resultado ligado ao tool-call. Não chama `SessionExecution.wake` e não admite
inbox. A continuação de goal não espera o job.

Na abertura, reserva sem spawn continua `reserved`. Job `running` que este
processo não lançou abre como `uncertain` e não é sinalizado nem relançado.
PID reutilizado não é alvo. Parar uma sessão encerra só os jobs `running`
dessa sessão. Com o caminho optante desligado, chamadas novas voltam ao
`timeout` que encerra; jobs já `running` continuam legíveis e canceláveis.

Quando o estado é `uncertain`, a frase do operador é: "A execução pode ter
tido efeito e não será relançada."

## Consequências

O [Plano 18](../plans/closed/18-POSITRONIC_SCHEDULE_FIXED_SHELL_PLAN.md) usa o ID
reservado, os estados e a regra de não relançar. O dispatcher da agenda não
faz parte desta decisão; a autorização da ação fixa está na ADR 0020.
Observação HTTP pública do job, painel novo da TUI e sessão filha continuam
fora. A unit efetiva do host não foi medida. Queda do servidor, reparent de
órfão e reutilização de PID seguem sem medição no host.

## Alternativas consideradas

- Acrescentar o contrato ao corpo da ADR 0057. Não cabe: 0057 decide onde o
  agente executa, e este contrato decide o ciclo do comando.
- Promover o `BackgroundJob` a fonte de verdade. Rejeitado. Ele não sobrevive
  ao processo e não compara o comando na repetição do mesmo ID.

## Referências

[Plano 17](../plans/closed/17-POSITRONIC_V2_BACKGROUND_SHELL_PLAN.md) ·
[Guia do operador](../guides/background-shell.md) ·
[Guia do comando fixo](../guides/fixed-shell.md) ·
[ADR 0020](./0020-schedule-run-authorization.md) ·
[ADR 0057](./0057-native-agent-runtime.md)
