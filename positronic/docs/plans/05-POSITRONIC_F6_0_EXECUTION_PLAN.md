# Plano 5 — Catálogo e gestão de servidores MCP

**Aberto.** Releitura em 2026-12-26: os planos arquivados em `closed/` não
entregaram catálogo elegível nem a superfície de atualização. O índice
`pblabs-mcp-index` está em `e485319`, sincronizado com `origin/main`, e
`catalog.yaml` continua com `entries: []`. Os seis apps seguem
`compatibility.products: [percival]`. A seção *Discover* da TUI ainda é o
placeholder em `packages/tui/src/feature-plugins/positronic/mcp/manage.tsx`.
`check_mcp_updates` e `request_mcp_update` continuam ausentes. O CLI do índice
passou a expor também `positronic mcp index lock`, que gera `capabilities.lock`
a partir do índice aprovado e não faz pull. As decisões do owner no fim deste
plano continuam pendentes. A redação de 2026-11-24 abaixo permanece o contrato.

Reescrito em 2026-11-24 para reconciliar o DoD com a
[ADR 0052](../decisions/0052-pblabs-mcp-index-as-metadata-source.md),
a [ADR 0055](../decisions/0055-trusted-host-docker-access.md) e a
[ADR 0057](../decisions/0057-native-agent-runtime.md). O
[plano histórico](./deprecated/POSITRONIC_F6_0_EXECUTION_PLAN.md) permanece
como registro do desenho anterior: os requisitos que a reavaliação não
reconfirmou estão marcados como superados abaixo, e não voltam a ser
implementados como escritos.

O alvo do plano é a superfície de **catálogo e gestão de servidores MCP**:
publicar um catálogo curado e elegível, e oferecer a operação de descobrir,
inspecionar, instalar, configurar, ativar, desativar, atualizar e remover MCPs
pelas interfaces já vigentes. O plano não fecha a App Store comercial, não
publica imagens novas por conta própria e não altera o runtime do agente.

| Entrega | Objeto | Situação em 2026-12-26 |
| --- | --- | --- |
| F6.1 — Catálogo | Repositório `pblabs-mcp-index` com entradas elegíveis e `catalog.json` derivado | Repositório público existe e está sincronizado; **zero entradas elegíveis** |
| F6.2 — Gestor | Superfície de gestão de MCPs sobre o inventário v2 | Mecânica existe; **superfície de catálogo e atualização não existe** |
| F6.3 — Fronteira do Engine | Relação entre gestor, Engine e transporte `stdio` | Reescrita: não há executor novo a construir; resta reconciliar e qualificar |

## Reconciliação com as ADRs vigentes

O plano histórico foi escrito antes de três decisões que alteram o seu DoD.
Cada linha abaixo substitui o requisito correspondente do plano histórico.

| Requisito do plano histórico | Decisão vigente | O que passa a valer |
| --- | --- | --- |
| Catálogo público servido por **HTTPS estável**, GitHub Pages, `catalog.json`/`app.json` por CI | ADR 0052 §2–§4: índice local, byte-pinado por `POSITRONIC_MCP_INDEX_ROOT` e `POSITRONIC_MCP_INDEX_SHA256`; sem fetch por URL | A distribuição é um **checkout local pinado por SHA-256**. Não há endpoint HTTP, não há GitHub Pages, não há download implícito. A geração de `public/catalog.json` é local (`scripts/catalog.py`), não CI |
| Repositório `positronic-mcp-index` com `catalog.yaml` e schemas próprios | ADR 0052 e o repositório `pblabs-mcp-index`: `catalog.yaml` decide a membresia; app em `servers/<id>/pblabs.app.yaml` schema `0.2`; `server.json` no padrão externo `2025-12-11` | Os nomes reais são `pblabs-mcp-index`, `pblabs.app.yaml` e schema `0.2`. `positronic.app.yaml` e `schema_version: "0.1"` não existem |
| ADR do executor **antes** da implementação; `docker.sock` não exposto ao container do agente nem ao LLM; executor é o único que acessa o Engine | ADR 0055: o agente é administrador confiável do Engine, com socket e CLI diretos; ADR 0057: o agente é **nativo**, no host | **Superado.** Não há executor novo a construir e nenhuma ADR nova de executor é devida. O que sobrevive: MCPs não recebem o socket do Engine; a TUI e o CLI continuam sendo caminho normal de operação |
| Manager instalado **dentro do container do agente** | ADR 0057: execução nativa no host | O gestor é código do agente nativo, no mesmo processo que `opencode serve` |
| `docker.sock` e acesso genérico ao Engine fora do alcance do LLM | ADR 0055: acesso administrativo direto aceito; grants tipados deixam de ser barreira contra a via administrativa direta | Não é mais invariante do gestor. A separação que permanece é **metadados aprovados ≠ artefato adquirido** e **instalação desativada até ativação local explícita** |
| Adapter de execução para o executor, com `stdio` ponta a ponta | ADR 0055/0057 e código atual: `stdio` já é o transporte do caminho gerenciado (`execution.ts`); a ponte tipada permanece para VCS, policy e manutenção | Não há adapter novo a construir. Resta qualificar `stdio`, o lifecycle e a recuperação **antes** de retirar a ponte, e não desativar a unit do executor enquanto houver consumidor ativo |
| `capabilities.lock` como export auditável do estado do broker | ADR 0055: o gestor observa e diagnostica divergências de administração direta; sucesso de CLI não promove pin nem gera recibo | `capabilities.lock` continua como export reconciliável, sem secrets, e passa a **diagnosticar** divergência de pin |

Consequência prática: F6.3 deixa de ser "construir o executor restrito" e passa a
ser "não perder os invariantes que sobreviveram e qualificar o caminho que
existe". O resto do plano histórico continua preservado como histórico.

## Estado observado em 2026-11-24

**No checkout.** O cliente do índice já está implementado e é estrito:
`packages/positronic-mcp-docker/src/pblabs-index.ts` valida root absoluto,
ausência de symlink, pin de `public/catalog.json` por SHA-256, hash de cada
documento, `schema_version` `0.2`, padrão de `mcp_name`, `review.status`
`approved` com `approved_release` igual à versão, runtime containerizado com
transporte `stdio`, compatibilidade com `positronic` e `linux/amd64`, um único
pacote OCI com identificador `<repositório>@sha256:<64 hex>` e transporte
`stdio`, e igualdade exata entre `configuration.required_secrets` e o conjunto
de variáveis secretas obrigatórias de `server.json`. O cliente é read-only
sobre metadados: não busca URL, não executa Docker, não adquire artefato.

A mecânica do gestor também existe: `ManagedServers`
(`packages/positronic-mcp-docker/src/managed.ts`) implementa `list`, `inspect`,
`install`, `activate`, `previewTransition`, `applyTransition`, `delete`,
`restore` e `capabilitiesLock`, com revisões, CAS, idempotência, journal de
transição, backup e recuperação. O CLI `positronic mcp`
(`packages/opencode/src/cli/cmd/positronic-mcp-docker.ts`) expõe `index`,
`server`, `maintenance`, `vcs` e `policy`. O grupo `index` tem `list`, `show`,
`snapshot`, `verify` e `lock`. O grupo `server` tem `install-index`,
`activate`, `deactivate`, `configure`, `preview`, `discover`, `delete`,
`restore` e `update-image`. O grupo HTTP `/mcp`
(`packages/opencode/src/server/routes/instance/httpapi/groups/mcp.ts`) expõe
`status`, `add`, `connect`, `disconnect` e as rotas de auth.

O que **não** existe: nenhum dos doze nomes propostos pela superfície §14.1 do
plano histórico (`search_mcp_apps`, `install_mcp_app`, `check_mcp_updates`,
`request_mcp_update`, `remove_mcp_app` e demais) aparece no código, e
`check_mcp_updates` e `request_mcp_update` não têm contraparte em nenhuma
interface. O `update-image` existente exige uma imagem explícita e não
compara a versão publicada com a instalada.

**No índice.** O repositório `/home/bill/Projects/pblabs-mcp-index` é público,
com remote `git@github.com:bill-kopp-ai-dev/pblabs-mcp-index.git`, `main`
sincronizado com `origin/main` em `e485319` (em 2026-11-24 o pin observado era
`df0828f`; a membresia não mudou). Ele tem seis apps — `agentmail`,
`deep-research`, `khan-calendar`, `notes`, `osm` e `weather` — e **nenhum deles
é elegível**:

- `catalog.yaml` tem `entries: []` e o `public/catalog.json` gerado também tem
  `entries: []`.
- Todos os seis declaram `source_class: official` e
  `compatibility.products: [percival]`. O cliente exige `positronic`, então
  **nenhum app é instalável pelo Positronic** mesmo que fosse aprovado.
- `review.status` é `draft` em `agentmail` e `manifest-approved` nos outros
  cinco. Nenhum app tem `approved` nem `approved_release`.
- Só `khan-calendar` tem `server.json`, e ele não declara pacote OCI com
  digest, o que o cliente reprova com *"server.json OCI package must use an
  exact repository digest"*.
- Não existe entrada `source_class: community`, o que o DoD histórico exigia
  como curadoria mínima.

O repositório do índice não tem `.github/workflows`; a validação e a geração
são locais, por `python scripts/catalog.py --check` / `--write` e
`uv run python -m pytest`, conforme o `AGENTS.md` do próprio índice.

**Divergência documental a corrigir.** A ADR 0052 afirma que o
`pblabs-mcp-index` "não possui remote configurado (`git remote -v` vazio)" e
usa esse fato como evidência de que a decisão era honesta. O remote existe
hoje. O **contrato** não mudou — o consumo continua local e pinado, sem HTTP —
mas o parágrafo de evidência da ADR está desatualizado e precisa de um
adendo na etapa 7.

## Fora deste plano

- A integração do runtime nativo com Engine, lifecycle, ponte, readiness e
  recuperação pertence ao [Plano 3](./closed/03-POSITRONIC_NATIVE_RUNTIME_REFACTOR_PLAN.md),
  encerrado administrativamente com pendências registradas.
- A skill operacional de Docker/MCP é o [Plano 6](./06-POSITRONIC_CAPABILITY_MCP_DOCKER_WORKFLOW_SKILL_PLAN.md)
  e só recebe o que este plano qualificar.
- Publicação de imagens novas no Docker Hub, escolha de `<NAMESPACE>`, curadoria
  de MCP comunitário e promoção de release no índice exigem autorização
  própria, no escopo de cada uma.
- Nenhuma mutação no HOME operacional, no inventário v2 existente ou nos
  containers MCP que já servem a máquina serve para provar este plano.
- A causa histórica do OOM continua indeterminada, conforme o
  [Plano 2](./closed/02-POSITRONIC_ISSUE_0037_MEMORY_REMEDIATION_PLAN.md).
- Não reimplementar o que a ADR 0052 já substituiu: nenhum `docker mcp`, nenhum
  catálogo OCI externo, nenhum proxy de catálogo.

## Ordem

A etapa 1 decide o que entra no catálogo e depende do owner. A etapa 2
popula o índice e é a precondição material de tudo que vem depois: sem entrada
elegível não há instalação, ativação, atualização ou `capabilities.lock` para
exercitar. A etapa 3 decide a forma da superfície do gestor e pode ser feita
em paralelo da etapa 2. A etapa 4 implementa o que a etapa 3 decidir. A etapa
5 reconcilia a fronteira do Engine. A etapa 6 qualifica. A etapa 7 fecha a
documentação.

## 1. Decidir o catálogo elegível

Nenhuma implementação antes desta etapa: ela fixa o objeto das demais.

- [ ] Escolher quais apps próprios passam a declarar
      `compatibility.products: [positronic]`. O índice tem seis apps hoje, todos
      `percival`, e o AGENTS.md do índice manda listar cada produto
      consumidor **somente depois de qualificar o app com o artefato**. A
      qualificação com artefato é a etapa 2; a lista de candidatos é decisão do
      owner.
- [ ] Definir o destino de pelo menos **um** app comunitário, com
      `source_class: community`, imagem upstream original, sem rebranding e
      sem mirror Positronic, com digest e plataforma verificados.
- [ ] Confirmar o destino de `<NAMESPACE>` para publicação de imagens próprias,
      ou registrar que os apps elegíveis usam apenas imagens já publicadas sob
      o namespace existente. Nenhuma identidade de registry é inventada.
- [ ] Fixar a identidade e o nome de cada app elegível: `id`, `mcp_name`,
      versão e a origem do `server.json`, preservando a autoria upstream nas
      entradas comunitárias.

## 2. Catálogo elegível no índice

- [ ] Promover em `servers/<id>/pblabs.app.yaml` o `review.status` para
      `approved` com `review.approved_release` igual à versão, **somente** para
      apps com artefato qualificado e digest real verificado.
- [ ] Declarar em cada `server.json` elegível exatamente um pacote OCI com
      identificador `<repositório>@sha256:<64 hex minúsculo>` e transporte
      `stdio`, preservando a autoria e o schema externo `2025-12-11`.
- [ ] Declarar `compatibility.products: [positronic]` e
      `compatibility.platforms: [linux/amd64]` nos apps aprovados para o
      Positronic.
- [ ] Garantir que `configuration.required_secrets` seja exatamente igual ao
      conjunto de variáveis secretas obrigatórias declaradas em `server.json`,
      sem `value` embutido, conforme a ADR 0004-quater.
- [ ] Registrar em `catalog.yaml` as entradas correspondentes e regenerar
      `public/catalog.json` com `python scripts/catalog.py --write`, sem
      editar o arquivo gerado à mão.
- [ ] Validar com `python scripts/catalog.py --check` e
      `uv run python -m pytest` a partir do repositório do índice.
- [ ] Provisionar o índice na máquina alvo com `POSITRONIC_MCP_INDEX_ROOT`
      apontando para o checkout absoluto e `POSITRONIC_MCP_INDEX_SHA256`
      igual ao SHA-256 de `public/catalog.json`. A indisponibilidade do índice
      impede descoberta; não desinstala nem desabilita nada em execução.

## 3. Decidir a superfície do gestor

A etapa decide forma; não implementa.

- [ ] Definir como as doze operações do plano histórico são oferecidas, sem
      impor os nomes propostos: são comandos CLI, endpoints HTTP, tools de
      agente, ou uma combinação. Registrar a decisão neste plano.
- [ ] Definir o que `check_mcp_updates` compara — versão e digest publicados
      contra a instalação — e o que `request_mcp_update` registra: uma
      intenção local com revisão e CAS, sem adquirir artefato.
- [ ] Definir a separação entre **metadados aprovados**, **artefato adquirido**
      e **servidor ativado**, mantendo a installação desativada por padrão e a
      ativação como ato local explícito.
- [ ] Confirmar que `/mcp` e `positronic mcp server` continuam sendo o caminho
      normal de configuração e promoção, conforme a ADR 0055, e que nenhuma
      rota nova compete com eles.

## 4. Implementar as capacidades novas do gestor

- [ ] Expor a busca e a inspeção de apps do catálogo pela interface escolhida,
      lendo o índice pinado, sem tocar no Engine.
- [ ] Expor a verificação de atualização comparando a versão publicada com a
      instalação, sem pull.
- [ ] Expor o pedido de atualização como intenção local persistida, com
      revisão e idempotência, sem mutar o Engine fora da rota suportada.
- [ ] Preservar em toda a superfície: instalação desativada por padrão, scopes
      Global/Local, revisões e CAS, pins por digest, secrets por referência,
      allowlist de tools, backup e recuperação de transição.
- [ ] Preservar C08 e C09: prévias públicas omitem valores de credenciais e
      `env`, e snapshots privados mantêm permissões restritas. A proteção não
      depende do conteúdo do snapshot e não é dispensada por token
      administrativo.
- [ ] Não tocar no Compose do core, não criar segundo controlador de
      containers e não criar segundo estado `enabled`.
- [ ] Não dar ao gestor autoridade de escrita sobre os arquivos privados do
      inventário: divergências de administração direta são **diagnosticadas**,
      não corrigidas por edição manual do gestor.
- [ ] Testes no pacote `packages/positronic-mcp-docker` para a superfície nova,
      incluindo divergência de pin, pedido de atualização idempotente e
      ausência de aquisição no caminho de descoberta. Rodar `bun test` e
      `bun typecheck` a partir do diretório do pacote.

## 5. Reconciliar a fronteira do Engine e o `stdio`

- [ ] Registrar neste plano que a ADR 0055 substitui o requisito de executor
      restrito e de socket ausente do agente, e que a ADR 0057 substitui o
      requisito de Manager dentro do container do agente. Nenhuma ADR nova de
      executor é devida.
- [ ] Confirmar e documentar o invariante que sobrevive: **servidores MCP não
      recebem o socket do Engine** e as imagens MCP não recebem o socket do
      agente.
- [ ] Qualificar o caminho `stdio` existente ponta a ponta: handshake real e
      uma chamada de ferramenta segura, sem endpoint HTTP de saúde. Verificar
      pelo `positronic mcp-readiness` e pelo estado dos servidores.
- [ ] Qualificar lifecycle, recuperação e cancelamento do caminho gerenciado
      antes de qualquer retirada da ponte tipada. Não desativar a unit do
      executor enquanto houver consumidor ativo de VCS, policy ou manutenção.
- [ ] Confirmar que sucesso de CLI não promove pin, não prova conformance e
      não gera recibo tipado automaticamente.

## 6. Qualificar em fixture e na release

- [ ] Fixture isolada, sem HOME operacional e sem chamada paga: um app
      elegível do índice pinado é descoberto, inspecionado, instalado
      desativado, configurado, ativado, desativado e removido, com o
      `capabilities.lock` reconciliado ao final.
- [ ] Fixture da atualização: `check_mcp_updates` detecta a versão publicada
      diferente da instalada; `request_mcp_update` registra a intenção; a
      aplicação da atualização usa a revisão e o CAS existentes.
- [ ] Fixture de falha: índice indisponível ou pin divergente falha de forma
      explícita, sem apagar nem desativar MCP instalado.
- [ ] Registrar no plano o que a fixture mostrou e o que fica para a release
      instalada, distinguindo fixture, checkout e release.
- [ ] Na release instalada, repetir o percurso mínimo com um app elegível e
      registrar versão, HOME e procedimento. A instalação da release nativa
      segue o procedimento do Plano 3 e exige autorização explícita.

## 7. Reconciliação documental

- [ ] Adendar a ADR 0052 com o fato de que o `pblabs-mcp-index` passou a ter
      remote público, mantendo inalterado o contrato de consumo local e pinado.
- [ ] Atualizar [`mcp-docker.md`](../../../docs/reference/capabilities/mcp-docker.md) quando a
      superfície nova alterar as capacidades declaradas, e rodar
      `bun run docs:capabilities:check`.
- [ ] Atualizar a linha do plano 5 no
      [índice de planos](./README.md) para o estado registrado aqui.

## Incidente de aquisição MCP em 2026-12-12

O comando instalado `positronic` tinha sido substituído por um wrapper do
checkout. A TUI de desenvolvimento usava o mesmo HOME do serviço nativo, que
detinha `mcp/execution-backend.flock` e os seis leases no Engine configurado.
Isso explica as falhas de aquisição em série. O aviso de rótulos legados
correspondia a contêineres Percival parados.

O lançador nativo foi restaurado a partir da cópia empacotada da release
`0.1.0-native.ab9fa0556ada.47f79d2901a8`, com backup do wrapper anterior.
O serviço e os contêineres permaneceram em execução. A API dessa release
reportou os seis MCPs prontos no HOME e em `/home/bill/Projects/nanobot`.
Uma nova TUI exibiu os seis MCPs sem erro de aquisição.

O lançador do checkout agora recusa um HOME que se sobreponha ao da
instalação nativa antes de escrever estado. Uma fixture de shell cobriu a
recusa para o mesmo diretório, alias por symlink e sobreposição em ambas as
direções, além da inicialização com um HOME separado ou sem instalação nativa.

## Critérios de conclusão

- [ ] O índice tem ao menos dois apps próprios elegíveis e um comunitário
      curado, com `catalog.json` derivado, pin por SHA-256 e nenhuma entrada
      em rascunho apresentada como elegível.
- [ ] O cliente do índice aprova os apps elegíveis e rejeita os que violam o
      contrato, com o teste correspondente no pacote.
- [ ] A superfície de gestão oferece as doze operações do plano histórico por
      uma interface decidida, com separação entre metadados aprovados, artefato
      adquirido e servidor ativado.
- [ ] `check_mcp_updates` e `request_mcp_update` existem, são idempotentes e
      não adquirem artefato por conta própria.
- [ ] C08 e C09 reválidados na superfície nova, com prévia sem credenciais e
      snapshot privado.
- [ ] `stdio` qualificado com handshake real e chamada segura; o invariante de
      que MCPs não recebem o socket do Engine verificado.
- [ ] `capabilities.lock` reconciliável com o estado do inventário, sem
      secrets, e divergência de pin diagnosticada.
- [ ] Fixture e release instalada registradas neste plano, com o que permaneceu
      sem qualificação.
- [ ] ADRs e documentação de capabilities atualizadas onde o contrato mudou.

## Decisões do owner

Pendentes de Bill, com o impacto de cada uma registrado. Nenhuma delas pode
ser presumida pelo agente.

1. Quais apps próprios entram como `positronic` no catálogo, e se algum dos
   seis `percival` existentes migra de produto.
2. Qual app comunitário entra na curadoria, e se a curadoria comunitária
   entra nesta fase ou fica para uma entrega própria.
3. Se o destino de `<NAMESPACE>` para publicação de imagens próprias entra
   neste plano.
4. A forma final da superfície do gestor: CLI, HTTP, tools de agente ou
   combinação.
5. A autorização de instalação da release nativa para a leitura da etapa 6.
