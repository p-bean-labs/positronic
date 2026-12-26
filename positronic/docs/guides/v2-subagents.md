# Subagentes V2 em segundo plano

O agente pai chama `task` com uma tarefa e um agente elegível. Sem
`background`, a chamada aguarda por até 60 segundos; seu vencimento pede
cancelamento. Com `background: true`, a resposta entrega `id`, `childID` e o
estado observado após a admissão durável. Use `task_wait` com esse `id` para
observar o mesmo vínculo. A saída terminal é entregue como dado de ferramenta,
incluindo o resultado limitado e seu `resultID`.

O servidor aceita uma filha ativa por pai, duas no total, e 30 minutos de
execução por filha. Somente tarefas no mesmo projeto e Location implicitamente
local do pai pertencem ao piloto. Delegação recursiva, `bash` em segundo plano,
goal autônomo e diretórios externos não são disponibilizados à filha.

Cancelamento e leitura confirmam pai e Location. Um resultado `uncertain`
significa que a execução pode ter tido efeito e não será relançada. A conclusão
não desperta o pai; o pai consulta o resultado em seu turno seguinte.

O checkout provou esse fluxo em 2026-12-26 com um `opencode serve` de fixture
e provider controlado. A release instalada não foi qualificada por este guia.
Uma operação instalada identifica release, launcher, serviço e HOME conforme
o procedimento de [AGENTS.md](../../AGENTS.md).
