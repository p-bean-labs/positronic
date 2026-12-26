# ADR 0059 — Delegação de subagentes da Session V2

- **Status:** Accepted no checkout. A release instalada não foi qualificada por este contrato.
- **Data:** 2026-11-26.
- **Decisor:** Bill Kopp, único owner e decisor.
- **Escopo:** vínculo, autoridade, execução, observação, cancelamento e recuperação de uma filha V2.
- **Evidência:** [Plano 19](../plans/closed/19-POSITRONIC_V2_BACKGROUND_SUBAGENTS_PLAN.md).

## Contexto

Uma sessão V2 precisava delegar uma tarefa sem perder a identidade quando a
resposta da ferramenta, o processo servidor ou a espera do pai fossem
interrompidos. O `task` upstream não oferece o vínculo durável, o teto de
autoridade nem a recuperação exigidos pelo servidor Positronic.

## Decisão

`session_delegation` é o recibo durável de uma intenção. Ele fixa pai, filha,
Location, agente, mensagem inicial, origem, payload hash e prazo antes da
criação ou admissão da filha. Uma repetição exata adota esses IDs; uma
divergência é recusada. O piloto aceita uma filha ativa por pai, profundidade
um e no máximo duas filhas no servidor. A reserva permanece ocupada enquanto
o resultado for incerto.

A ferramenta V2 `task` usa espera síncrona por padrão. `background: true`
devolve o handle assim que a filha e sua entrada inicial estiverem duráveis.
`task_wait` só observa esse mesmo recibo. O prazo da espera síncrona pede
cancelamento; o prazo absoluto da filha é 30 minutos. Conclusão não acorda o
pai nem admite uma mensagem sintética: resultado da filha é dado atribuído da
ferramenta, limitado e identificado por `res_<delegation-id>`.

A autoridade efetiva é a interseção das permissões do pai, filha e Location;
`deny` vence e `ask` não entra. A criação requer uma cadeia humana e a
permissão `delegation`. A filha não recebe `task`, `delegation`, `goal`,
`bash` destacado nem diretório externo. Admissão, promoção e cada chamada de
ferramenta revalidam esse teto.

Ociosidade não encerra o vínculo. Fila, chamada aberta, cancelamento solicitado
ou evidência insuficiente impedem término. Em reinício, a mesma intenção é
adotada; somente entrada ainda pendente e sem fronteira de efeito recebe wake.
Entrada promovida ou efeito possível sem desfecho torna-se `uncertain` e não é
reexecutada. Desativar criação preserva leitura e cancelamento de recibos
existentes.

Agenda reutiliza o vínculo com os IDs derivados do run e conserva o recibo do
run como autoridade. Goal adia revisão do pai enquanto a delegação ocupa slot.

## Consequências

O contrato não inclui delegação entre projetos, Location explícita, execução
distribuída, wake automático do pai ou painel TUI. Não houve adaptação de fonte
incorporada do OpenCode nesta entrega; portanto o catálogo não foi regenerado.
O piloto de endpoint V2 foi comprovado em 2026-12-26 com um `opencode serve`
de fixture: o pai chama `task`, observa o handle com `task_wait` e cancela
outra filha pela rota da sessão. A release instalada não foi qualificada.
Uma qualificação de instalação identifica release, launcher, serviço e HOME
e segue o procedimento da ADR 0057/AGENTS.md.

## Referências

[Plano 19](../plans/closed/19-POSITRONIC_V2_BACKGROUND_SUBAGENTS_PLAN.md) ·
[ADR 0033](./0033-session-context.md) · [ADR 0056](./0056-v2-model-eligibility.md) ·
[ADR 0058](./0058-v2-background-shell.md) · [Guia de subagentes V2](../guides/v2-subagents.md)
