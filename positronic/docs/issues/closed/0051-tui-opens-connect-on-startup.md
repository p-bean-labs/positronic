# Issue 0051 — TUI abre /connect automaticamente ao iniciar

| Campo | Valor |
| --- | --- |
| Status | **Aberta** — gatilho identificado no checkout |
| Prioridade | Média — o modal toma o foco da Home a cada abertura relatada |
| Owner e decisor | Bill Kopp |
| Aberta em | 2026-12-14 |
| Componentes | Home da TUI, catálogo V2, diálogo de provedores |
| Contexto | [Plano 29 — Harmonização da TUI com o OpenCode](../plans/closed/29-POSITRONIC_TUI_HARMONIZATION_PLAN.md) |

## Relato e evidência

Ao iniciar `positronic`, a Home aparece coberta pelo modal **Connect a provider**, sem que o operador execute `/connect`. As capturas de 14 de dezembro às 09:51:47 e 09:51:51 (UTC−03), em `~/Pictures/Screenshots/connect-bug/`, mostram o modal com um ✓ ao lado de OpenAI. O log de desenvolvimento registra a criação da instância em `/home/bill` às 09:51:38 e a inicialização dos serviços desse destino às 09:51:40.

## Causa

O commit `9e1cbf47a9` (`fix(tui): reconcile shared prompt state and session selection`) trocou a condição de abertura automática. Antes, o efeito verificava se a lista legada de provedores estava vazia. Agora, na Home, após a sincronização e o primeiro resultado do catálogo V2 do destino, ele abre o modal se houver zero modelos elegíveis. Cada abertura da TUI avalia novamente a condição. [Efeito de inicialização](../../../packages/tui/src/app.tsx#L604)

Um catálogo recebido pode estar vazio ou conter apenas modelos que a TUI exclui por estarem desativados, obsoletos ou usarem uma API incompatível com chat. O destino é avaliado por diretório e workspace. Uma lista sem modelos elegíveis pode, portanto, coexistir com um provedor conectado. [Destino da Home](../../../packages/tui/src/context/local.tsx#L89) · [Filtro de elegibilidade](../../../packages/tui/src/context/local.tsx#L21) · [Disponibilidade do catálogo](../../../packages/tui/src/context/local.tsx#L354)

O ✓ no modal exige que o provedor esteja na lista de conectados e que `useConnected()` retorne verdadeiro. Com o catálogo V2 carregado, esse retorno exige ao menos um modelo elegível que satisfaça o critério de conexão. Isso é compatível com um catálogo que ficou temporariamente vazio, ou com uma mudança de destino após a abertura. Quando a condição de abertura volta a ser falsa, o efeito mantém o modal aberto. Os logs do incidente não incluem as respostas do catálogo, então a razão da ausência inicial de modelos permanece indeterminada. [Indicador de conexão](../../../packages/tui/src/component/dialog-provider.tsx#L138) · [Estado de conexão](../../../packages/tui/src/component/use-connected.tsx#L5)

## Proposta de correção

1. Remover a abertura automática do modal ao iniciar a Home. Preservar o comando explícito `/connect`. [Comando](../../../packages/tui/src/app.tsx#L817)
2. Quando o catálogo do destino tiver carregado e não houver modelo elegível, mostrar um aviso no compositor. Se houver provedor conectado, informar que o destino está sem modelo compatível. Se faltar conexão, indicar `/connect` como ação disponível. Atualizar o aviso quando o destino ou o catálogo mudar.
3. Exercitar a inicialização da Home em uma fixture da TUI. Os quatro testes existentes de seleção e elegibilidade passaram com Bun 1.4.2 e não cobrem a abertura automática do diálogo. [Catálogo por destino](../../../packages/tui/test/context/model-eligibility.test.tsx) · [Elegibilidade](../../../packages/tui/test/cli/cmd/tui/model-options.test.ts)

## Critérios de resolução

- [ ] Iniciar a Home com um provedor conectado e um catálogo V2 que chega vazio antes de receber modelos. Confirmar que o modal não abre, o foco permanece no compositor e o aviso desaparece quando um modelo se torna elegível.
- [ ] Confirmar que um destino que continua sem modelo elegível exibe o aviso correspondente, inclusive quando há provedor conectado.
- [ ] Iniciar a Home sem provedor conectado, confirmar que o modal só abre ao executar `/connect` e que Esc devolve o foco ao compositor.
