# Shell em segundo plano no V2

Guia do operador para o piloto no checkout. A release instalada não foi
reconstruída por este contrato. A evidência está no
[Plano 17](../plans/closed/17-POSITRONIC_V2_BACKGROUND_SHELL_PLAN.md) e na
[ADR 0058](../decisions/0058-v2-background-shell.md).

## Espera e prazo

O `bash` V2 encerra o processo quando `timeout` vence. O padrão é 120000 ms
e o máximo é 600000 ms. O texto devolvido ao modelo nesse caminho continua
o de timeout.

Continuação existe só com `background: true` e `deadline` juntos. `deadline`
é o prazo absoluto a partir do início da chamada, no máximo 30 minutos.
Nesse caminho, `timeout` é só a espera interativa. Os dois limites não ficam
ativos na mesma chamada. Um `deadline` sem `background: true` falha antes de
executar.

Se o comando termina dentro da espera, a resposta traz `exit` e a saída, uma
vez. Se a espera acaba antes, a resposta traz o ID, `running` e `deadlineAt`,
sem `exit`. O processo segue. O prazo absoluto, ao vencer, grava um único
`error` com motivo `deadline`.

## Dono, leitura e cancelamento

O ID do job é o tool-call. O dono é a sessão que lançou o comando, na
Location canônica em que ele correu. A permissão `bash` é exigida antes da
reserva. Recusa não grava job `running`.

`shell_job` lê o ID. `shell_job_cancel` pede o cancelamento. Os dois conferem
sessão e Location. Outra sessão ou outra Location recebe recusa, sem a saída
e sem o comando. O pedido de cancelamento aparece enquanto o estado ainda é
`running`. O estado `cancelled`, motivo `cancel`, só entra depois do término
confirmado.

O tipo `schedule` tem produtor na agenda de comando fixo. O ciclo do
processo continua o desta página. O operador dessa ação está em
[fixed-shell.md](fixed-shell.md).

## Estados e incerteza

Estados: `reserved`, `running`, `completed`, `error`, `cancelled`, `uncertain`.

Cada ID tem um único estado terminal. Repetir a abertura não cria outro.
Quando o estado é `uncertain`, o operador vê: "A execução pode ter tido
efeito e não será relançada."

O término grava uma vez o resultado no registro ligado a esse tool-call.
Ler de novo não cria outro registro. O término não acorda o runner e não
admite uma entrada. A sessão segue quando o dono, ou uma entrada já
admitida, der o próximo passo. A continuação de goal não espera esse job.

A saída fica num arquivo à parte, cortada em 8 MiB. O JSON de interface tem
o hash do comando, não o texto. Consulta normal esconde job terminal depois
de 24 h. Leitura por ID segue até 7 dias.

## Queda, stop e desligamento

Na abertura do servidor, uma reserva sem spawn continua `reserved` e não vira
processo. Um job `running` que este processo não lançou abre como
`uncertain`, motivo `restart`. O PID do recibo não é lido para sinalizar e
o comando não é relançado. A segunda abertura conserva o mesmo instante de
término.

Parar uma sessão encerra só os jobs `running` dessa sessão (`cancelled`,
motivo `shutdown`). O job de outra sessão no mesmo servidor permanece.
Se a identidade que o supervisor gravou não confere, o job fica `uncertain`
e esse PID não é sinalizado.

Com o caminho optante desligado, chamadas novas voltam ao `timeout` que
encerra o processo e não reservam job. Jobs que já estavam `running`
continuam legíveis e canceláveis até o término ou a incerteza.

## O que a fixture mediu e o que não mediu

No POSIX, o timeout de `runToSink` devolve um único resultado. Saída antes
do prazo traz o código e `timedOut` falso. Prazo vencido traz `timedOut`
verdadeiro e sem código. Um shell que gera filho para os dois no `SIGTERM`
do grupo; o `forceKillAfter` de 3 s não foi o desfecho dessa fixture. O
template versionado da unit diz `Type=simple`, `KillMode=mixed`,
`TimeoutStopSec=60`, `MemoryMax=5G`. A unit efetiva do host não foi lida.
Queda do servidor, reparent de órfão e reutilização de PID no host continuam
por medir.
