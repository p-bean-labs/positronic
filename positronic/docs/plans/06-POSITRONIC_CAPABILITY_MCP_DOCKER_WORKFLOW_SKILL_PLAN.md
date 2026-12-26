# Plano — workflow skill para Docker direto e MCP Positronic

> **Revisão 2026-11-17 — [ADR 0057](../decisions/0057-native-agent-runtime.md):** A skill continua relevante para Docker do host e MCPs. Adaptar template, asset e upgrade de HOME para agente nativo; não instruir socket dentro do container do agente. Validar comandos reais, permissões, identidade do Engine, build/scan/autorização/ativação distintos e preservação de dados. A implementação e qualificação nativa permanecem pendentes.

> **Revisão 2026-12-26 — releitura contra o checkout e o HOME.** Template e
> asset continuam byte-idênticos, 9 991 bytes, sha256 `ea5606d5699714f6…`. A
> skill instalada em `~/.positronic/global-skills/mcp-docker-workflow/SKILL.md`
> continua a cópia de 2026-11-15, 9 815 bytes, sha256 `14729fa937a93e7e…`, mode
> `0600`, sem customização medida além do parágrafo que o Plano 12 já
> registrou. O template ainda não cita `positronic mcp-readiness` nem a
> superfície `positronic mcp index` / `server acquire` / `server install-index`.
> O CLI do índice também tem `lock`. P3 não foi executado. Os planos em
> `closed/` não distribuíram esta skill. O texto de 2026-11-24 abaixo segue
> válido, com essa correção de comando.

> **Revisão 2026-11-24 — plano reescrito contra o estado real do código.** Cada
> afirmação de estado foi reverificada no checkout, na release instalada e no
> HOME operacional. Três correções materiais apareceram: o asset empacotado já
> existe e é byte-idêntico ao template; o `upgradeSkill` do pacote não tem
> chamador de produção; e o *seed* do instalador **não sobrescreve** skill
> instalada, então uma release nova não atualiza a Global Skill por si. O
> caminho suportado de atualização é o Skill Workshop, e está descrito em §2.3.

| Campo | Valor |
|---|---|
| Status | Planejado; P0 concluído por esta revisão, P1 executado no checkout, P2 parcial, P3 pendente de autorização |
| Data | 2026-11-13; revisado em 2026-11-24 e 2026-12-26 |
| Owner e decisor | Bill Kopp |
| Origem | Pedido de Bill para planejar a edição direta da skill versionada após qualificar Docker CLI/Buildx no host |
| Capability | `mcp-docker-workflow` e distribuição de Global Skills |
| Fontes principais | [ADR 0055](../decisions/0055-trusted-host-docker-access.md), [ADR 0057](../decisions/0057-native-agent-runtime.md), [plano Docker P0–P8](./closed/POSITRONIC_HOST_DOCKER_ACCESS_REFACTOR_PLAN.md), [ADR 0013](../decisions/0013-skill-workshop.md), [ADR 0018](../decisions/0018-skill-management.md) |
| Registro técnico | Este plano; manter evidências, mudanças e limites aqui |
| Dependência | [Plano 5](./05-POSITRONIC_F6_0_EXECUTION_PLAN.md) — a seção de catálogo da skill só entra depois de haver entrada elegível |

## Execução vigente para o alvo nativo

Executar P0–P2 após os fluxos necessários terem sido qualificados no [Plano 3](./closed/03-POSITRONIC_NATIVE_RUNTIME_REFACTOR_PLAN.md); esse plano foi encerrado administrativamente com pendências e não comprova qualificação completa. P3 é opcional e depende de autorização para atualizar o HOME instalado. O registro histórico abaixo não comprova qualificação nativa.

A parte de catálogo desta skill é a etapa 5 do [Plano 5](./05-POSITRONIC_F6_0_EXECUTION_PLAN.md). A interface `positronic mcp index` já existe no checkout, mas o índice pinado não tem entrada elegível e a seção *Discover* da TUI ainda é um placeholder. A skill **não** deve ensinar instalação a partir do catálogo antes disso; quando o Plano 5 entregar a primeira entrada elegível, a skill ganha a seção correspondente.

## 1. Objetivo

Atualizar a skill `mcp-docker-workflow` diretamente em sua fonte versionada no
repositório, para que ensine o caminho operacional realmente disponível ao
agente: verificar Docker CLI/Engine/Buildx, construir candidatos locais com
metadados explícitos, inspecionar/scanear/gerar SBOM e piná-los pelo gestor
Positronic. A instrução deve distinguir esse caminho direto do pipeline host
tipado, sem confundir owners Percival e Positronic ou tratar uma build direta
como recibo gerenciado.

O trabalho posterior edita o template fonte e sua distribuição, não o arquivo
instalado em `$POSITRONIC_HOME` manualmente. A skill instalada é comparada
com a proposta e atualizada somente por mecanismo suportado que mostre o diff
e preserve customizações.

## 2. Evidência e problema observado

Em 2026-11-13, Docker CLI e Engine do host responderam em `default`, ambos na
versão 29.9.2; Buildx 0.39.0 e Compose 5.7.1 estavam disponíveis. Uma build local
com `VERSION=0.4.0` e `GIT_SHA=486ae19-dirty` produziu labels corretos, foi
escaneada e validada por MCP stdio (`initialize`, 12 tools e `khan_get_status`).
O gestor Positronic autorizou a imagem pelo ID local e a fixou no servidor
`khan-calendar`. Isso confirma o caminho local via `authorize-local` e
`update-image`, mesmo sem associação da receita gerenciada ao servidor.

As fontes e a cópia instalada divergiam: o template versionado já descreve
Docker direto, enquanto a Global Skill carregada nesta sessão ainda priorizava
recipes/recibos gerenciados e afirmava que CLI/socket poderiam não existir no
agente. Assim, o agente tratou `association: not-configured` como bloqueio para
uma operação que podia executar pelo Docker local e pelo gestor Positronic.

O fluxo também revelou uma segunda falha independente: sem `--build-arg
VERSION=... --build-arg GIT_SHA=...`, o Dockerfile emitia `0.0.0`/`unknown`.
Essa guarda foi corrigida no checkout Khan e o candidato foi construído com
argumentos explícitos. O scan encontrou um Medium (`CVE-2026-103022`, `urwid
4.0.5`, correção indicada `4.0.7`); nenhum finding High/Critical foi reportado.
O perfil de scan era report-only, portanto isso não foi tratado como scan limpo.

### 2.1 Estado verificado nas fontes em 2026-11-24

| Superfície | Evidência verificada | Implicação |
|---|---|---|
| Template fonte | `positronic/share/templates/global-skills/mcp-docker-workflow/SKILL.md`, 9 991 bytes, sha256 `ea5606d5699714f6…`, modificado em 23/11 | Fonte canônica, já alinhada à ADR 0055 e à execução observada |
| Asset empacotado | `packages/positronic-skill-workshop/assets/mcp-docker-workflow/SKILL.md`, 9 991 bytes, sha256 `ea5606d5699714f6…` | **Byte-idêntico ao template.** A afirmação anterior de que não havia espelho não vale mais |
| `BUNDLED_SKILLS` | `packages/positronic-skill-workshop/src/seed-templates.ts:269` inclui `mcp-docker-workflow` na 7ª posição | A skill **já é** skill empacotada; a lista atual não a exclui |
| Gate de empacotamento | `positronic/build/package.ts:38-44` compara espelho e template e lança `Skill mirror mismatch` | É **gate de build**, não teste. Não existe teste de conformance que chame esse script |
| Helper de upgrade | `SeedTemplates.upgradeDiff` e `upgradeSkill` em `seed-templates.ts:152` e `:226`, com diff unificado, confirmação, backup e reaplicação de `0600` | A API existe e é testada, mas **não tem chamador de produção** |
| CLI de skill | `positronic skill list/show/create/edit/delete` e `positronic skill-workshop list/inspect/approve/reject` | O caminho suportado de atualização está no Skill Workshop, não no helper de seed |
| Instalar no HOME | `positronic-native-install.py:168` semeia `share/templates/global-skills` com o binário `positronic-seed` | Ver §2.3: o seed não sobrescreve |
| TUI `/mcp` | `packages/tui/src/feature-plugins/positronic/mcp/manage.tsx:82` define as seções `overview, installed, global, local, discover`; teclas `a`, `r`, `q` em `:922-924`; a seção *Discover* mostra literalmente *"Available in a future release"* | O texto da skill sobre *Discover* está correto |
| Comandos do gestor | `packages/opencode/src/cli/cmd/positronic-mcp-docker.ts` implementa `index`, `server`, `maintenance`, `vcs`, `policy`; todos os comandos citados no bloco bash da skill existem | A skill não cita comando inexistente |
| Tools nativas | `packages/opencode/src/tool/registry.ts:298-300` registra `image_scan`, `image_job`, `image_authorize`; `image_build` e `image_remove` não estão no registro | A afirmação da skill está correta |
| Credencial de operador | `packages/opencode/src/server/routes/instance/httpapi/middleware/authorization.ts:17` lê `mcp/operator.token` sob o HOME | Caminho citado pela skill está correto |
| Readiness nativo | `positronic/scripts/positronic-serve-native.py:149` aceita a ação `mcp-readiness` | A skill **não** menciona essa observação de prontidão; virou item de P2 |

### 2.2 Drift entre a skill instalada e a fonte

O arquivo instalado em `~/.positronic/global-skills/mcp-docker-workflow/SKILL.md`
tem 9 815 bytes, sha256 `14729fa937a93e7e…`, mode `0600`, com mtime de
2026-11-15 18:00:06 -0300. A diferença contra a fonte é de um único bloco: a
frase de multiplicidade de containers globais, acrescentada pela etapa 4 do
[Plano 12](./12-POSITRONIC_ISSUES_0045_0047_SESSION_LIST_STREAM_AND_MCP_PLAN.md).
Não há outra divergência de conteúdo.

A cópia instalada é, portanto, a versão anterior da mesma skill, e não uma
personalização do operador. A customização continua sendo um caso possível e
precisa continuar protegida.

### 2.3 Caminho real de distribuição da Global Skill

Este é o achado que muda a etapa P3 do plano anterior.

1. **O instalador semeia, não atualiza.** `positronic-native-install.py:168`
   copia `share/templates/global-skills` para o HOME com o binário
   `positronic-seed`. Em `positronic/runtime/seed.c:117`, um destino já
   existente faz o processo encerrar com `skipped` e o arquivo original é
   preservado. Consequência: **instalar uma release nova não atualiza uma
   Global Skill já instalada.** O `seed_test.py` cobre exatamente esse
   comportamento para `vcs-publication` e `runtime-policy-management`.
2. **`SeedTemplates.upgradeSkill` não é o caminho de produção.** Ele existe no
   pacote, tem semântica de diff, confirmação, backup e `0600`, e é coberto
   por teste, mas nenhum chamador de runtime o invoca: a única ocorrência fora
   do próprio módulo está em `packages/positronic-skill-workshop/test/seed-templates.test.ts`.
3. **O caminho suportado é o Skill Workshop.** `positronic skill edit
   <nome> --scope global --file <SKILL.md> --i-understand-this-is-global` não
   escreve o arquivo: `manage.edit` (`packages/positronic-skill-workshop/src/manage.ts:234-259`)
   valida o conteúdo, exige o reconhecimento da mutação global e **stageda uma
   proposta** `update` no workshop. A proposta é revisada e aplicada por
   `positronic skill-workshop inspect <agente> <proposta>` e
   `positronic skill-workshop approve <agente> <proposta> --i-understand-this-is-global`.
   O comando `edit` aceita `--expected-mtime`, que dá a verificação otimista
   de concorrência contra o arquivo instalado.

O plano anterior tratava "o helper de upgrade existente" como mecanismo
disponível. O texto da skill continua válido; o mecanismo de distribuição é
que precisa ser o do Workshop, e não uma cópia de arquivo.

## 3. Decisão de desenho recomendada

1. A fonte canônica permanece
   `positronic/share/templates/global-skills/mcp-docker-workflow/SKILL.md`.
   O editor direto é adequado nesse arquivo do projeto; não usar Skill Workshop
   para revisar um diff de código já rastreado no monorepo.
2. O asset espelho em
   `packages/positronic-skill-workshop/assets/mcp-docker-workflow/SKILL.md` já
   existe, já está em `BUNDLED_SKILLS` e já é byte-idêntico ao template. O gate
   de build `positronic/build/package.ts` reprova a divergência. Manter os três
   em sincronia a cada edição: template, espelho e `BUNDLED_SKILLS`.
3. A skill global instalada é atualizada pelo Skill Workshop, em dois passos
   explícitos: `positronic skill edit` stageda a proposta e
   `positronic skill-workshop approve` a aplica. O diff é o
   `positronic skill edit` de §2.3 e a comparação com a cópia instalada; não
   há escrita direta no HOME, e a personalização do operador precisa ser
   preservada por essa via. O instalador continua sendo semeador: ele não
   atualiza e não deve ser usado para isso.
4. Manter a gestão do servidor separada do build: Docker CLI/Buildx constrói e
   inspeciona a imagem local; `authorize-local`, `update-image`, `configure` e
   discovery/readiness continuam usando o gestor Positronic e suas revisões.
   Nenhum fallback executa chamadas Percival.
5. A skill passa a descrever a superfície de metadados que a substituiu: a
   leitura do índice curado é `positronic mcp index list|show|verify|snapshot|lock`,
   e a instalação a partir do índice é `positronic mcp server acquire` seguido
   de `positronic mcp server install-index`, sempre desativada. A redação entra
   quando o [Plano 5](./05-POSITRONIC_F6_0_EXECUTION_PLAN.md) entregar a
   primeira entrada elegível; antes disso a skill registra que o caminho existe
   e que o índice pinado pode estar vazio, sem prometer entrada.

Não é proposta nova capability, executor genérico, alteração de registry ou
remoção do pipeline gerenciado. O pipeline continua disponível quando for
necessário recibo de job tipado, gate de scan do host ou `image_authorize` de
digest derivado. Sua associação de servidor é independente da autorização de
imagem local.

## 4. Escopo

### Incluído

- Editar a Global Skill no source tree e manter YAML frontmatter `name` igual a
  `mcp-docker-workflow`.
- Explicar os dois caminhos: build direto local e pipeline host-managed; definir
  quando cada um é apropriado e quais evidências cada caminho produz.
- Para uso direto, instruir verificação efetiva de `docker version`, contexto e
  Buildx; capabilities anunciadas não provam Engine saudável.
- Orientar a obtenção de `VERSION` e `GIT_SHA` das fontes autoritativas do projeto, registrar
  estado dirty/diff, plataforma/rede/comando, image ID e OCI labels. Rejeitar
  placeholders de release (`0.0.0`, `unknown`, `local`).
- Exigir scan e SBOM da imagem exata após build direto; registrar scanner/DB,
  formato/hash e findings. `report-only` ou geração de SBOM não significa scan
  sem vulnerabilidades.
- Orientar autorização local pelo ID completo e revisão atual, `update-image`
  com CAS, reaplicação da configuração invalidada, smoke por MCP e retenção do
  image ID anterior para rollback.
- Esclarecer que a associação da recipe managed não bloqueia o build Docker
  direto, e não deve ser contornada para usar `image_authorize`; a rota direta
  usa a autorização de imagem local do manager.
- Registrar `positronic mcp-readiness` como a observação de prontidão do
  deployment nativo, ao lado do handshake MCP, que é o que prova o servidor.
- Registrar a superfície de metadados do índice curado e o caminho de
  instalação a partir dele, com a ressalva de que o índice pinado pode estar
  vazio e de que a instalação nasce desativada.
- Alinhar asset, lista de skills empacotadas, verificação de espelho, tests e
  documentação do seed/upgrade ao template versionado.

### Fora do escopo

- Editar diretamente `$POSITRONIC_HOME/global-skills/...`, arquivos privados do
  registry MCP, configuração do servidor ou audit log.
- Alterar ACLs/permissions, network policy, `localBases`, association grants,
  allowlist, mounts, toolchain ou defaults globais para fazer um caso passar.
- Atualizar/remediar agora `urwid` ou outros pacotes do MCP Khan; registrar o
  finding e sua versão corrigida indicada como follow-up independente.
- Construir, ativar ou pinar nova imagem como parte da edição da skill.
- Instalar a skill automaticamente em todos os HOMEs sem revisão do diff.
- Popular o índice curado. Essa é a etapa 2 do [Plano 5](./05-POSITRONIC_F6_0_EXECUTION_PLAN.md),
  com decisão de owner sobre os apps elegíveis.
- Alterar a semântica de *seed* do instalador para sobrescrever arquivos
  existentes.

## 5. Etapas propostas

### P0 — Baseline e contratos

- [x] Relê ADR 0055, ADR 0057, ADRs 0013/0018, este plano e a lista de
      `BUNDLED_SKILLS`.
- [x] Comparar template e asset. São byte-idênticos
      (sha256 `ea5606d5699714f6…`).
- [x] Verificar a cópia instalada e suas personalizações. Ela é a versão
      anterior da mesma skill, sem customização do operador; ver §2.2.
- [x] Confirmar CLI `skill`/`skill-workshop`, `SeedTemplates.upgradeSkill`,
      `upgradeDiff` e os testes de permissionamento. O CLI instalado tem
      `skill list/show/create/edit/delete` e `skill-workshop
      list/inspect/approve/reject`; `upgradeSkill` é API de pacote sem
      chamador de produção; ver §2.3.
- [x] Fixar a redação e precedência dos fluxos sem ampliar operações
      autorizadas. Decisão de desenho em §3.

**Saída:** diff de conteúdo proposto e caminho verificável de distribuição,
sem escrita no HOME real.

### P1 — Atualizar template e empacotamento

- [x] Editar diretamente o template versionado com os fluxos e limites de §3–4. Checkout atualizado previamente; etapa 4 do Plano 12 acrescentou a regra de holders globais.
- [x] Atualizar o asset espelho; `mcp-docker-workflow` já constava em `BUNDLED_SKILLS`. Template e asset byte-idênticos após 2026-11-24.
- [ ] Acrescentar ao template as duas lacunas apontadas nesta revisão: a
      observação de prontidão pelo `positronic mcp-readiness` e a superfície de
      metadados do índice curado, esta última com a ressalva do índice vazio.
      Editar o template e o espelho na mesma alteração, mantendo os dois
      byte-idênticos.
- [ ] Atualizar docs/readme do Skill Workshop apenas se o contrato real mudar;
  não criar tool de build/pin; preservar as proteções existentes de Global Skill.
- [x] Validar frontmatter/slug e igualdade do conteúdo por `bun test test/seed-templates.test.ts`; 15 testes passaram em 2026-11-24.

**Saída:** fonte e payload de upgrade rastreados em Git e consistentes.

### P2 — Testes proporcionais

- [x] Quando o seed ou upgrade for afetado, executar `bun test test/seed-templates.test.ts` em
  `packages/positronic-skill-workshop` para preservar seed não destrutivo,
  diff antes de escrita, modo `0600` e tratamento de arquivo personalizado.
- [x] Verificar a igualdade de espelho por hash, já que a comparação byte a
      byte do gate de build não é um teste. Confirmado:
      sha256 `ea5606d5699714f6…` em template e espelho.
- [ ] Ao alterar o template ou o espelho, exercitar o gate de build
      `positronic/build/package.ts` na etapa de empacotamento da release
      nativa, confirmando que nenhum `Skill mirror mismatch` é lançado. Não
      existe teste de conformance que chame esse script; a verificação é o
      próprio build.
- [ ] Verificar o conteúdo e, se o carregamento mudar, usar fixture HOME isolado; não executar Docker só para provar redação.
- [ ] Verificar referência entre skill, ADR 0055, ADR 0057, docs MCP e comando manager.
- [ ] Ao acrescentar as duas lacunas de P1, conferir na skill instalada se a
      ausência de `mcp-readiness` e do índice é coerente com a versão que o
      agente carrega, e não com a do repositório.

**Saída:** teste automatizado de seed/upgrade, packaging e consistência de docs;
sem build/scan de imagem não afetada.

### P3 — Proposta de atualização instalada (se solicitada)

Esta etapa é a que muda de mecanismo em relação ao plano anterior. Não há
cópia de arquivo disponível: o *seed* do instalador preserva o arquivo
existente, e `upgradeSkill` não tem chamador de produção.

- [ ] Produzir o diff entre a cópia instalada e a proposta, usando
      `SeedTemplates.upgradeDiff` com o HOME alvo, e conferir conteúdo, mode,
      dono e tamanho atuais; não exibir dados alheios.
- [ ] Registrar a proposta pela rota suportada:
      `positronic skill edit mcp-docker-workflow --scope global --file
      <SKILL.md proposed> --expected-mtime <mtime instalado>
      --i-understand-this-is-global`. O comando devolve o id da proposta
      stageda; ele não escreve o arquivo.
- [ ] Revisar a proposta com `positronic skill-workshop list` e
      `positronic skill-workshop inspect <agente> <proposta>`, conferindo o
      diff contra o conteúdo instalado.
- [ ] Aplicar com `positronic skill-workshop approve <agente> <proposta>
      --i-understand-this-is-global`, quando a atualização do HOME estiver
      autorizada. Preservar backup/cópia anterior.
- [ ] Iniciar nova sessão e confirmar skill carregada com a versão atualizada;
      não afirmar que a edição do template atualizou o HOME automaticamente, e
      não afirmar que a instalação da release atualizou a skill: o *seed* não
      sobrescreve.

**Saída:** versão instalada comprovada ou registro claro de que somente a fonte
foi atualizada.

## 6. Critérios de aceitação

- Skill versionada afirma que Docker CLI direto é uma capacidade local que deve
  ser verificada no Engine; não afirma que a receita host é obrigatória para
  build direto.
- Quando o Dockerfile exigir `VERSION`/`GIT_SHA`, instruções os passam explicitamente, distinguem labels de
  release versus dirty dev candidate e registram contexto/diff do source.
- A skill não trata `network:none` como evidência de ausência de egress no
  resolve de bases/cache e exige obediência à policy efetiva do build.
- Build direto é declarado sem recibo managed; autorização local e promoção
  continuam protegidas por manager/revision/CAS; imagem anterior é preservada.
- Scan/SBOM referem-se ao image ID exato; findings, versão do scanner/DB e
  report-only são reportados com precisão.
- A skill nomeia `positronic mcp-readiness` como observação de prontidão do
  deployment nativo e mantém o handshake MCP como prova do servidor, já que
  `stdio` não tem endpoint HTTP de saúde.
- A skill nomeia a leitura do índice curado (`positronic mcp index`) e o
  caminho de instalação a partir dele (`server acquire` e `server
  install-index`), com a ressalva de que o índice pinado pode não ter entrada
  elegível e de que a instalação nasce desativada.
- Sem edição direta em HOME/registry/config, sem alteração de container Percival
  e sem instruções de cleanup global/prune.
- Asset e template, quando empacotados, coincidem; testes do fluxo de upgrade e
  modo de arquivo passam.
- O update do HOME é uma operação distinta, diff-based e não destrutiva; a
  existência de autorização para editar o source no projeto não é tratada como
  aprovação implícita para sobrescrever uma instalação personalizada.
- A skill não afirma que instalar ou reativar a release atualiza a Global
  Skill instalada; o *seed* preserva o arquivo existente.

## 7. Riscos e recuperação

- **Drift template/installed:** identificar a revisão de ambos e usar a rota do
  Workshop, com diff e proposta stageda; nunca presumir que seed substitui
  existente. Um release novo não corrige o drift por si.
- **Personalização do operador:** o arquivo instalado pode ter edição local. O
  diff da proposta precisa mostrar essa edição antes de qualquer aprovação, e
  ela não pode ser sobrescrita sem decisão explícita.
- **Metadata errada na imagem:** argumentos obrigatórios e label validation no
  Dockerfile da aplicação permanecem evidência do projeto consumidor; a skill
  exige argumentos mesmo quando o Dockerfile permite defaults.
- **Scan interpretado como gate:** report-only não é scan limpo; avaliar findings
  pela policy efetiva sem inventar threshold ou waiver.
- **Cross-owner:** server ID, source repo e registry devem identificar Positronic;
  o container Khan atual pertence ao gestor Positronic, não ao Percival broker.
- **Rollback:** preservar texto anterior da Global Skill e o image ID instalado;
  reverter source por Git e a instalação pela proposta do Workshop, nunca editar o
  state do manager manualmente.
- **Promessa de catálogo:** a skill não pode instruir instalação a partir do
  índice enquanto o índice pinado não tiver entrada elegível. A redação entra
  com o Plano 5.

## 8. Registro desta revisão

- 2026-11-13: Bill pediu um plano para editar a skill diretamente no projeto e
  solicitou commit/push de todas as alterações locais em `main`. O template
  fonte difere da skill global carregada; `BUNDLED_SKILLS` e assets não incluem
  `mcp-docker-workflow`. Plan criado; template e instalação não foram alterados
  nesta tarefa.
- Evidência de contexto: Docker CLI/Engine 29.9.2, Buildx 0.39.0; candidato Khan
  `sha256:ab30f01f...`, version `0.4.0`, revision `486ae19-dirty`, scan Trivy
  0.76.1 com 1 Medium `CVE-2026-103022`; pin global atualizado pela interface
  Positronic. `server discover` retornou `cleanup-pending`, então readiness via
  gestor permanece evidência incompleta; smoke MCP direto passou.
- 2026-11-24: após qualificação do compartilhamento de execuções globais no
  Plano 12, sincronizado o asset empacotado com o template versionado.
  `bun test test/seed-templates.test.ts` em `packages/positronic-skill-workshop`:
  15 pass. Template e asset agora são byte-idênticos. A atualização do HOME
  e a confirmação em sessão nova continuam pendentes; este plano não foi
  fechado nem o asset foi instalado no HOME.
- 2026-11-24: execução detalhada P1/P2 registrada. `bun test
  test/seed-templates.test.ts` passou (15/15); atualização instalada P3 não
  foi executada, pois o HOME não foi alvo desta tarefa.
- 2026-11-24: revisão deste plano contra o estado real. Confirmado: template e
  espelho byte-idênticos (sha256 `ea5606d5699714f6…`), `mcp-docker-workflow` em
  `BUNDLED_SKILLS`, gate de espelho em `positronic/build/package.ts`, comandos
  citados pela skill existentes, tools `image_scan`/`image_job`/`image_authorize`
  registradas e `image_build`/`image_remove` ausentes, token de operador em
  `mcp/operator.token`, ação `mcp-readiness` no launcher nativo, seção
  *Discover* da TUI ainda como placeholder. Corrigido: o asset espelho e a
  entrada em `BUNDLED_SKILLS` existem; não existe teste de conformance do
  empacotamento, e sim gate de build; `SeedTemplates.upgradeSkill` não tem
  chamador de produção e o *seed* do instalador não sobrescreve skill
  instalada, então P3 passa a usar a rota do Skill Workshop. Drift medido: a
  cópia instalada (sha256 `14729fa937a93e7e…`, 9 815 bytes, 15/11) difere da
  fonte apenas no parágrafo de multiplicidade de containers globais, sem
  customização do operador. `bun test test/seed-templates.test.ts` repetido:
  15 pass, 0 fail, 77 assertions.
- 2026-12-26: releitura. Template e asset permanecem sha256 `ea5606d5699714f6…`
  (9 991 bytes). A cópia em `~/.positronic` permanece sha256
  `14729fa937a93e7e…` (9 815 bytes, mode `0600`, mtime 2026-11-15). O template
  ainda não nomeia `mcp-readiness` nem o índice. `positronic mcp index` também
  tem `lock`. P3 continua sem execução. Nenhum plano arquivado depois de
  2026-11-24 distribuiu esta skill.
