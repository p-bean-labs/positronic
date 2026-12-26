# Plano 26 — Instalação, upgrade e desinstalação do Positronic na máquina do usuário

**Arquivado em 2026-12-26.**
**Critérios marcados em 2026-12-26.** A `v0.1.2` publicada passou, no
Linux, pelo download na VM, pelo primeiro turno, pelo linger, pelo
upgrade a partir da `0.1.1`, pelo ensaio de remoção, pela instalação
guiada e manual, pelas recusas, pelo `deployment.lock` após recuperação
e pelas mensagens. macOS, Windows e a página `/ptbr` ficaram **fechados
por decisão do operador**. O arquivo permanece neste diretório. A pessoa chega pelo botão
Download da página do produto, copia o comando da sua plataforma
e instala ou atualiza para uma versão explícita pelo terminal. O pacote e
os scripts de instalação e desinstalação são assets da mesma release no
GitHub Releases.
[Plano 01 da IaC](../../../../../positronic-bean-IaC/docs/plans/01-positronic-instalacao-maquina-usuario.md) ·
[Plano da página](../../../../../pblabs-landing-pages/docs/plans/positronic-publicar-comando.md) ·
[Decisão de distribuição nativa](../../../../../positronic-bean-IaC/docs/decisions/2026-11-24-positronic-native-distribution.md) ·
[Decisão de 06/12/2026](../../../../../positronic-bean-IaC/docs/decisions/2026-12-06-user-machine-install-and-percival-docker-installer.md) ·
[ADR 0057](../../decisions/0057-native-agent-runtime.md)

## Objetivo e escopo

Entregar um artefato verificável por sistema e arquitetura, um instalador
guiado, um desinstalador e os procedimentos manuais equivalentes. O upgrade
reutiliza os dados e as escolhas da instalação existente. A desinstalação
preserva os dados por padrão e oferece exclusão explícita dos dados
gerenciados pelo Positronic. Manter uma autoridade
`opencode serve` por HOME, com a TUI conectada ao servidor da instalação.
Estado, banco, configuração, projetos e credenciais ficam fora do arquivo
de distribuição. O perfil `standalone` é o padrão para instalação nova e
funciona sem Docker. A oferta pública do perfil `docker` depende da
qualificação do Engine e da integração MCP por alvo, sob a fronteira de
autorização da IaC. O perfil `standalone` pode ser entregue independentemente.
[ADR 0057](../../decisions/0057-native-agent-runtime.md) ·
[Primeira sessão](../../../../docs/getting-started/first-session.md)

As fases 0 a 5 são executadas em `alternative-positronic`. A publicação do
comando na página do agente é o
[plano da landing](../../../../../pblabs-landing-pages/docs/plans/positronic-publicar-comando.md),
executado naquele repositório. O Plano 01 da IaC define a entrega entre
projetos. Este plano registra a implementação e as evidências de
qualificação do produto.

### Distribuição pública sem credenciais de assinatura de plataforma

Por decisão de Bill, as releases públicas dos três alvos usam a atestação
de procedência do GitHub Actions, o manifesto de hashes SHA-256 e a tag
da release imutável. A obtenção de certificados, a notarização do PKG
pela Apple e a assinatura Authenticode do executável Windows deixam de
ser requisitos do build, da publicação e da instalação. A atestação do
manifesto usa a identidade OIDC do workflow canônico e suas permissões
no GitHub.

Esta decisão substitui, para a distribuição do produto, o requisito de
assinatura de plataforma nas referências anteriores ao Plano 01 e à
decisão de distribuição nativa da IaC. O fluxo continua sujeito às
políticas do sistema do usuário. A qualificação identifica o comportamento
de Gatekeeper, SmartScreen e PowerShell com downloads reais e define as
instruções que podem ser publicadas por alvo.

## Baseline e dependências

| Superfície | Evidência existente | Entrega do Plano 26 |
| --- | --- | --- |
| Build Linux | O build exige Linux x86-64 com AVX2 e Bun 1.4.2. Produz `release/build.json` e `build-record.json` a partir do checkout e do lockfile. O instalador recusa artefatos com `dirty`. Desde a revisão de 2026-12-10, o build de qualificação compara os bytes da árvore com os blobs do HEAD, inclusive entradas `skip-worktree` e `assume-unchanged`. [Build nativo](../../../scripts/positronic-native-build.py) | Empacotar o arquivo final instalável e verificar sua identidade, incluindo a distinção entre o hash do executável e o do arquivo distribuído. |
| Instalação Linux | O procedimento local exige glibc, Python 3.11 ou superior, OpenSSL 3, Git, ripgrep e `systemd` de usuário. Desde a revisão de 2026-12-09, a extração do arquivo Linux distribuído exige Python 3.11.4 ou superior, porque usa `filter="data"`. O preflight guiado no Linux exige o mesmo piso em `/usr/bin/python3` antes do download. O instalador grava a configuração da conta, launcher e unit. `--start` verifica a saúde da autoridade. [Requisitos](../../../../docs/getting-started/requirements.md) · [Instalador](../../../scripts/positronic-native-install.py) | Reusar o instalador no percurso guiado e no manual, com preflight e instruções para requisitos ausentes. |
| Upgrade e recuperação | O instalador Linux já usa lock por conta, backup, marcador de instalação pendente e rollback para falhas tratadas. Se encontrar `.install-pending` na reexecução, recusa a instalação e aponta o backup a reconciliar. [Instalador](../../../scripts/positronic-native-install.py) · [Plano 3](03-POSITRONIC_NATIVE_RUNTIME_REFACTOR_PLAN.md) | Qualificar o upgrade do pacote distribuído, registrar `deployment.lock` depois da ativação e cobrir falhas de retomada. |
| Desinstalação | O instalador Linux registra a configuração da conta e os destinos dos artefatos instalados no backup. [Instalador](../../../scripts/positronic-native-install.py) | Criar um registro de propriedade por conta para remover com segurança os componentes da instalação e oferecer exclusão explícita dos dados gerenciados. |
| CI e publicação | `check.yml` executa verificações do fork em Ubuntu. O `install` da raiz atende ao OpenCode upstream. [CI atual](../../../../.github/workflows/check.yml) · [Instalador upstream](../../../../install) | Criar a matriz de release do Positronic e os assets guiados em `positronic/scripts/`. Confirmar repositório, workflow e tag de confiança antes da publicação. |
| macOS e Windows | O build e a supervisão de referência acima são Linux. O Plano 4 registra a distribuição geral como pendente. [Plano 4](04-POSITRONIC_F5_0_EXECUTION_PLAN.md) | Implementar e verificar pacote, instalação, supervisão, primeiro turno e recuperação nos sistemas anunciados. |

Reusar a qualificação Linux registrada no Plano 3 quando artefato,
configuração e ambiente forem equivalentes. A [revisão da primeira versão](25-POSITRONIC_FIRST_RELEASE_CODE_REVIEW_PLAN.md)
registra o delta de código e seus limites. A cobertura de fixture e a prova
da release instalada são registradas com o respectivo ambiente.

### Limites do trabalho

- O ciclo de instalação, configuração e supervisão de MCPs pertence ao
  [Plano 5 do produto](05-POSITRONIC_F6_0_EXECUTION_PLAN.md) e ao Plano 05
  da IaC. Aqui o perfil `docker` cobre a seleção e o preflight do Engine
  no alvo suportado. Usar a evidência do Plano 5 para transporte, permissões,
  mounts, prontidão e recuperação antes de anunciar o perfil. A instalação
  do daemon fica com o operador.
- O [Plano 07 da IaC](../../../../../positronic-bean-IaC/docs/plans/07-positronic-vps.md)
  pode consumir o modo Linux com flags após sua qualificação. A VPS, a
  migração de instalação OCI e a mudança de HOME de um deployment existente
  têm procedimentos próprios.
- A primeira distribuição é por arquivo direto e script de terminal.
  Instalador gráfico, Homebrew, npm, WinGet, AUR e mise ficam para depois
  da homologação dos arquivos diretos. Imagens Docker seguem o escopo de
  Percival e MCPs.

## Implementação por fases

Começar com uma candidata Linux em conta de ensaio. Preparar o pacote e
o workflow nas fases 1 e 2. Gerar os scripts versionados após implementar
as entradas de instalação e desinstalação nas fases 3 e 5. Usar os assets
finais da candidata nos ensaios das fases 3 a 5. Após a homologação por
alvo e a seleção de Bill, publicar esses mesmos bytes e concluir a
fase 2 com o download público. Linux pode
chegar à página primeiro. Cada release reúne os alvos publicados a partir
do mesmo commit. Uma ampliação da matriz publicada usa uma nova versão e
preserva os assets das versões anteriores. O fechamento abrange os três
alvos e o diálogo correspondente. A repetição desse ciclo para cada
versão seguinte está na
[tarefa recorrente de publicação](recurring-tasks/PUBLICAR_RELEASE_NATIVA.md).
Este plano conserva o contrato e a evidência da implementação. A tarefa
recorrente escolhe o commit, repete a matriz, a qualificação, a publicação
imutável e a documentação. Ela não reimplementa o instalador.

### Fase 0 — Fixar a baseline e a fonte de distribuição

- [x] Registrar SHA do checkout limpo, versão de Bun, SO e arquitetura do
  runner e os resultados do Plano 3 reutilizáveis. Distinguir o artefato
  anterior que será usado no ensaio de upgrade da candidata que será
  construída.
- [x] Confirmar se o repositório canônico `p-bean-labs/positronic` será a fonte
  pública. Registrar a fonte selecionada, o workflow e a tag de confiança
  para GitHub Releases. Definir como a identidade da release
  vincula a tag, o commit do código, a versão reportada pelo executável
  e os hashes dos assets. Ensaios locais seguem usando um diretório de
  candidata explicitamente identificado enquanto essa fonte está pendente.
- [x] Identificar ambientes de ensaio por alvo, com conta descartável e
  supervisor real. No Linux, um novo `--home` na conta de operação
  compartilha o launcher e a unit da conta, por isso o ensaio limpo usa
  outra conta.

**Critério de conclusão.** A baseline, a origem pretendida e os ambientes
estão identificados. Pendências de publicação ficam registradas junto com
os ensaios locais que podem avançar.

#### Baseline verificada em 2026-12-07

`main` estava limpo em `d76e42a5606794bc66a612962bb19d0f5a08bb64`, o mesmo
SHA da referência local `origin/main` e do branch consultado na API do
GitHub. O runner local é Omarchy 4.6.0 (Linux `7.3.6-11-omarchy`, `x86_64`,
AVX2, glibc 2.44 e systemd 262). `/home/bill/.bun/bin/bun --version`
retornou `1.4.2`, de acordo com o pin no `package.json` e no build nativo.

| Evidência reutilizável do Plano 3 | Alcance |
| --- | --- |
| Etapa 2 — Seed limpo, verificação do inventário, recusa de symlink e adulteração, preservação de configuração e rollback/reexecução após falhas de reload/start. | Fixture Linux com processo e health reais e operações systemd simuladas. Reusar os cenários de integridade, instalação e falhas. [Etapa 2](03-POSITRONIC_NATIVE_RUNTIME_REFACTOR_PLAN.md#2-produzir-o-release-e-tornar-a-instalação-recuperável) |
| Etapas 3 e 5 — Prontidão autenticada e correlação com o PID da unit, exclusividade do HOME, crash/restart e stop. A etapa 5 também exercitou `standalone`, TUI em PTY e isolamento entre projetos. | `systemd --user` real no Linux. O boot sem login foi provado na VM Arch da etapa 3. Reusar a referência de supervisão, attach e lock nos cenários equivalentes. [Etapa 3](03-POSITRONIC_NATIVE_RUNTIME_REFACTOR_PLAN.md#3-consolidar-servidor-supervisão-e-launcher) · [Etapa 5](03-POSITRONIC_NATIVE_RUNTIME_REFACTOR_PLAN.md#resultado-da-etapa-5-em-2026-11-18) |

As evidências se aplicam aos artefatos e ambientes registrados no Plano 3.
O pacote final, o novo percurso de instalação e o ciclo de upgrade e
desinstalação serão verificados nas fases seguintes.

- **Origem do primeiro ensaio de upgrade Linux.** Usar em `standalone` a
  release preservada da etapa 5, `0.1.0-native.d08d347e4f2a.f6e043024e1e`,
  do commit `d08d347e4f2a7766f36610e03646ee010723419c`. O diretório é
  `~/.local/share/positronic/native/619dc04e5b185fcf194318ead0e96741d552ffd3bd9c35d13c381242b6b2c251`.
  `positronic_native_package.verify` confirmou os 28 arquivos e a identidade
  interna `619dc04e5b185fcf194318ead0e96741d552ffd3bd9c35d13c381242b6b2c251`.
  O SHA-256 do executável é
  `4a9c639b88e187eab520a3f9a1b24ae6697af8bd646671ece218c4141d5454ee`.
  `opencode --version`, com HOME e XDG temporários, retornou a versão
  registrada e emitiu avisos de fallback para duas skills embutidas
  (`skill-creator` e `project-bootstrap`). A origem é uma instalação
  local legada em diretório. Usar uma cópia verificada para instalar na
  conta descartável com o instalador da revisão de origem e gerar dados
  de ensaio próprios. A fase 5 registra em separado o upgrade entre
  arquivos de distribuição quando houver duas versões de ensaio.
- **Destino do ensaio.** A candidata Linux será construída na fase 1 de
  um commit limpo com o empacotamento da fase, usando Bun 1.4.2 e um
  diretório novo `/tmp/positronic-plan26-linux-<sha12>-<UTC>`. Registrar
  o caminho efetivo, `release/build.json`, `build-record.json`, a versão
  reportada e o SHA-256 do arquivo final assim que existir. O SHA do
  checkout acima identifica a baseline desta fase.

#### Fonte e identidade da release pública

O canal selecionado é o [GitHub Releases de `p-bean-labs/positronic`](https://github.com/p-bean-labs/positronic/releases).
A API confirmou que o repositório é público, com `main` como branch padrão,
e que ainda não há release publicada nem a ref `refs/tags/v0.1.1`.
Fica reservado o formato `v<versão>` para a tag de confiança. `v0.1.1` é o
alvo inicial, conforme as [notas de release](../../../../docs/reference/release/0.1.1.md).
A seleção da versão e do commit exato para publicação ocorre na fase 2
após a homologação. O workflow de confiança será
`.github/workflows/native-release.yml` no repositório canônico. A CI atual
está em [`check.yml`](../../../../.github/workflows/check.yml).

1. O workflow parte de `refs/heads/main` e registra o SHA completo do
   checkout limpo, a versão, a tag prevista e o ID da execução. Todos os
   alvos publicados saem desse SHA. Na publicação, resolver a tag até o
   commit e exigir o mesmo SHA usado na execução e em `build.json`.
2. Para a distribuição pública, `<versão>` corresponde a `build.json` e a
   `positronic --version` em cada alvo da tag `v<versão>`. Para candidatas
   locais, o build atual continua registrando `0.1.0-native.<sha12>.<digest12>`.
   A fase 1 liga a versão pública ao build e conserva o commit e o inventário
   como campos de identidade separados.
3. Atestar a procedência do manifesto final no workflow de release. O
   manifesto vincula repositório, workflow, execução, tag, commit, versão
   e nome, alvo quando aplicável e SHA-256 de cada asset de distribuição.
   Calcular os hashes dos pacotes depois do empacotamento e dos scripts
   depois de gerá-los. `build.json` continua
   descrevendo o conteúdo extraído. Seu hash do executável corresponde ao
   binário, e o manifesto identifica os bytes do arquivo baixado.
4. Na fase 2, verificar a atestação do manifesto com o repositório,
   workflow, ref `refs/heads/main` e SHA esperados. Conferir a tag que aponta
   para esse SHA e comparar os hashes dos assets baixados com o manifesto.
   Promover os bytes
   ensaiados para a URL `/releases/download/v<versão>/<asset>`. Usar
   releases imutáveis do GitHub para preservar a tag e os assets após a
   publicação. A habilitação ainda está pendente de confirmação, pois a
   consulta de configuração retornou HTTP 404. [Atestação de artefatos](https://cli.github.com/manual/gh_attestation_verify) · [Releases imutáveis](https://docs.github.com/en/code-security/concepts/supply-chain-security/immutable-releases)

#### Ambientes de ensaio selecionados

| Alvo                       | Runner de pacote e smoke previsto para a fase 2             | Ambiente para prova instalada nas fases 3 a 5                                                                                                                                       |
| -------------------------- | ----------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Linux x86-64, glibc e AVX2 | GitHub Actions `ubuntu-24.04` (x64), com preflight de AVX2. | VM local Ubuntu 24.04 x86-64 em QEMU, com AVX2 exposto, conta descartável e `systemd --user` real. QEMU disponível no runner local. Preparar a VM antes da instalação isolada.      |
| macOS Apple Silicon        | GitHub Actions `macos-15` (arm64).                          | Mac Apple Silicon com macOS 15 e conta descartável em sessão de usuário. Exercitar o servidor sob demanda e o LaunchAgent opcional no `launchd` real. Acesso ao ambiente pendente.  |
| Windows 11 x64             | GitHub Actions `windows-2025` (x64).                        | VM Windows 11 x64 com conta local descartável, sessão interativa e Task Scheduler real. Exercitar o servidor sob demanda e a tarefa opcional no logon. Acesso ao ambiente pendente. |

As contas de ensaio usam HOME, projetos e arquivos de configuração próprios.
A VM Linux será usada primeiro em `standalone`. Um novo `--home` na conta
de operação ainda alcança os mesmos launcher e unit e fica fora do ensaio.
A matriz de runners cobre build e smoke. As provas de supervisão e login
usam os ambientes de instalação da terceira coluna. [Runners do GitHub Actions](https://docs.github.com/en/actions/reference/runners/github-hosted-runners)

### Fase 1 — Fechar o contrato do arquivo por alvo

- [x] Reusar o [build Linux](../../../scripts/positronic-native-build.py) e o
  [verificador de inventário](../../../scripts/positronic_native_package.py).
  Empacotar executável, assets, instalador e componentes de execução
  necessários. Conferir no pacote extraído os imports do instalador e as
  ferramentas exigidas na máquina do usuário. Registrar se cada dependência
  vem no pacote ou é pré-requisito do host.
- [x] Incorporar o desinstalador Linux da fase 5 e verificar o arquivo com
  `pack --require-complete`. O build já copia `positronic/scripts/uninstall`
  para o payload quando a entrada existe. Quando a fase 5 entregar o
  desinstalador, gerar a candidata a partir do commit que o inclui, empacotar,
  extrair e verificar o inventário e o SHA-256 final.
- [x] Produzir os equivalentes para macOS arm64 e Windows x64 a partir do
  mesmo commit. Registrar por alvo o nome do arquivo, conteúdo e modo de
  verificação. Manter em `build.json` a versão, o commit, a plataforma e os
  requisitos de runtime.
- [x] Distinguir o inventário interno da release e o SHA-256 do arquivo
  final publicado. Calcular o hash dos bytes finais do arquivo.
  Recusar checkout sujo para produção
  e marcar como candidata local o pacote limpo usado em ensaio sem
  publicação.
- [x] Conferir `positronic --version`, arquitetura e bibliotecas no
  artefato extraído em cada alvo, com as dependências anunciadas.
- [x] Documentar no [guia de instalação](../../../../docs/getting-started/installation.md)
  os comandos manuais das candidatas para instalação, upgrade,
  desinstalação e exclusão de dados em macOS e Windows. Os runners
  executaram os scripts extraídos dos pacotes, inclusive a reexecução da
  mesma versão. O guia indica que são instruções para candidatas. A prova
  de upgrade entre versões e a política padrão de downloads públicos
  continuam nas fases 4 e 5.

**Critério de conclusão.** Cada alvo tem arquivo identificável, inventário,
SHA-256 externo, comando de verificação e instruções de instalação manual.
O arquivo de produção é rastreável ao mesmo commit da matriz.

#### Contrato implementado

| Alvo | Arquivo | Conteúdo e ferramentas do host |
| --- | --- | --- |
| `linux-x86_64` | `positronic-<versão>-linux-x86_64.tar.gz` | `opencode`, instalador Python e imports, wrapper, unit de usuário, helper de seed e reconciliador. Exige glibc, AVX2, `libcrypto.so.3`, Python 3.11 ou superior e, para extrair este arquivo com `filter="data"`, Python 3.11.4 ou superior, além de systemd de usuário, Git, ripgrep e OpenSSL no host. |
| `macos-arm64` | `positronic-<versão>-macos-arm64.pkg` | `positronic` arm64. `pkgbuild` monta o pacote no macOS e `pkgutil --expand-full` extrai o payload. O fluxo instalado prevê macOS 15, Git, ripgrep e `launchctl` para início opcional no login. |
| `windows-x64` | `positronic-<versão>-windows-x64.zip` | `positronic.exe` x64 com o alvo Bun `baseline`. O fluxo instalado prevê Windows 11, PowerShell, Git, ripgrep e Task Scheduler para o logon opcional. |

Os três payloads usam `release/` como raiz do conteúdo e incluem as
bibliotecas de terminal OpenTUI e busca FFF embutidas, templates, licenças,
configuração de exemplo e `build.json`. O macOS extrai `Payload/release/`.
O build registra SHA completo, versão, alvo, Bun, lockfile, requisitos e
inventário. `--version` define a versão reportada de um checkout limpo.
Estados e credenciais são criados pelo fluxo de instalação e ficam fora
do pacote. [ADR de build por alvo](../../decisions/0044-native-archive-targets.md)

O [empacotador](../../../scripts/positronic-native-package.py) usa o mesmo
verificador de inventário do instalador e confere novamente a cópia antes
de montar o arquivo. `package-record.json` marca a candidata, informa
quais entradas do ciclo de instalação faltam e registra separadamente
os hashes do executável, inventário e arquivo externo. `pack --require-complete`
recusa payload sem instalador ou desinstalador. As fases 3 e 5 fornecem
essas entradas e a fase 2 confere o `sha256` dos arquivos finais que
serão promovidos. O guia público registra a verificação e extração
por alvo e a operação manual disponível no Linux. [Guia de instalação](../../../../docs/getting-started/installation.md)

#### Ensaios de arquivo em 2026-12-07

As três candidatas `0.1.1` foram compiladas no runner Linux da Fase 0,
com Bun 1.4.2, do mesmo checkout limpo
`171ac772350a742b15c00dfa52a84c28c00e9e54` em `.worktrees/plan26-archive`.
O build usou `--version 0.1.1` e selecionou OpenSSL 3 via
`PKG_CONFIG_PATH=/usr/lib/openssl-3/pkgconfig` no Linux. A instalação de
dependências usa o lockfile congelado e `--ignore-scripts`, como na CI.
A primeira tentativa em checkout novo chamou `node-gyp` no script de
`tree-sitter-powershell`. O build seguinte empacotou o WASM usado pelo
produto a partir do pacote pinado.

| Alvo | Resultado | SHA-256 externo |
| --- | --- | --- |
| Linux | O `.tar.gz` em `/tmp/positronic-plan26-linux-171ac772350a-20261207/package/` foi extraído e o verificador conferiu o inventário de 32 arquivos, versão e commit. `opencode --version` retornou `0.1.1` e o instalador extraído aceitou `--help`. Os três executáveis são ELF x86-64. `readelf` confirmou `libcrypto.so.3` e símbolos glibc até 2.34 no helper de seed. | `7b61b35f2e168ad99dad8866910d7d48fb6a7df9716d4054d3f83d1097f237ba` |
| Windows | O `.zip` em `/tmp/positronic-plan26-windows-x64-171ac772350a-20261207/package/` foi extraído no Linux. O verificador conferiu o inventário de 23 arquivos, versão e commit. O executável é PE32+ x86-64 e as importações diretas são DLLs do Windows. A execução aguardava o ensaio no runner Windows registrado abaixo. | `5c21da7001e9235a922eaa48f908c928ce168d3192897726daf28fd6b623963b` |
| macOS | O payload em `/tmp/positronic-plan26-macos-arm64-171ac772350a-20261207/release/` passou na verificação de inventário de 23 arquivos, versão e commit. O executável é Mach-O arm64 e as dependências diretas são bibliotecas de sistema. O SHA-256 do executável é `60b689527ecf54c1a130b5a6cdf31723b7587350c6872d36e9ef07ba51ce1644`. | O `.pkg`, sua extração e a execução aguardam o runner macOS. |

Os metafiles do Bun confirmam a inclusão das bibliotecas OpenTUI e FFF
do alvo nos três executáveis. No Linux, os imports vieram do arquivo
extraído e as ferramentas do host estavam disponíveis. O teste
`native-install-test.py --release <release-extraída> --without-docker`
passou com seed, TUI e busca nativa, upgrade, reexecução, restauração
após falhas de reload/start e recusa de banco ausente, sob o supervisor
descartável da fixture. O instalador e os módulos do pacote são byte a
byte iguais às fontes usadas nesse teste.

Os ensaios recusaram versão pública de
checkout sujo, empacotamento de build sujo, hash incorreto, alvo incorreto
e pacote Linux incompleto com `--require-complete`. O inventário da
release antiga escolhida na Fase 0 continua aceito. `bun typecheck` passou
em `packages/opencode`, e o patch de build e seus hashes foram conferidos.
`check:arch` encontrou a divergência preexistente de `.gitignore` com o
catálogo em `51247186d4`.

#### Ensaio nativo no GitHub Actions

Em 2026-12-07, Bill autorizou o push a `origin/main` e os ensaios com
candidatas temporárias, sem publicar uma release. O
[workflow de ensaio](../../../../.github/workflows/native-archive-smoke.yml)
usa Bun 1.4.2, um commit comum e um runner nativo por alvo. O teste
recalcula o SHA-256 externo, extrai o arquivo, confere o inventário e
`--version`, inspeciona as dependências diretas e verifica as bibliotecas
OpenTUI e FFF no metafile do executável correspondente. Os arquivos e
registros de validação ficam disponíveis como artefatos temporários do
workflow. [Execução 47919725567](https://github.com/p-bean-labs/positronic/actions/runs/47919725567)

| Alvo | Ambiente e resultado da candidata `0.1.1` de `34e84ab190ba6f2b5021e3a9c36e77461b658e75` | SHA-256 do arquivo baixado |
| --- | --- | --- |
| Linux | Ubuntu 24.04 x64, glibc 2.39. O `.tar.gz` foi verificado e o ELF extraído reportou `0.1.1`. O helper exige `libcrypto.so.3` e o instalador extraído respondeu a `--help`. | `12e99a8d68083a6836bde53dc248b3600ad50e6fa0fb859c8cb094ea5d212273` |
| Windows | Windows Server 2025 x64, build 26100. O `.zip` foi verificado e o PE x64 extraído reportou `0.1.1` com as importações de sistema esperadas e as DLLs OpenTUI e FFF embutidas. O teste instalado em Windows 11 continua na fase 4. | `85e136f3b41bb89455937eebbb792e941bc57ef26412f1e8123034a86ebc0e57` |
| macOS | macOS 15.8.2 arm64. `pkgbuild` montou o `.pkg` e `pkgutil --expand-full` extraiu `Payload/release/`. O Mach-O é arm64, reportou `0.1.1` e contém as bibliotecas OpenTUI e FFF do alvo. | `70263698bef9d6b47fc50c084167f3a5029146e747e5e559276e586397a3cfb3` |

Na candidata Linux baixada, o verificador compartilhado confirmou o
inventário após a extração e recusou a cópia com `opencode.jsonc` alterado.
O instalador executou `--help` com `PYTHONPATH` removido e o site de usuário
desativado, carregando seus módulos Python locais do próprio pacote.
O host fornece Python com a biblioteca padrão, incluindo SQLite, e os
pré-requisitos Linux da tabela acima. O Docker CLI e o Engine são exigidos
no perfil Docker. `pack --require-complete` apontou apenas `uninstall`
como ausente e não gerou arquivo.

As entradas de instalação e desinstalação das fases 3 e 5 ainda serão
incorporadas aos arquivos completos. A publicação usará a origem da
release escolhida e os hashes dos arquivos finais qualificados.

O workflow geral `check`, disparado pelo mesmo push, continuou apresentando
falhas na verificação do catálogo e nos testes de composição de serviços
também observadas na revisão anterior. O ensaio de arquivos passou nos
três alvos. [CI do push](https://github.com/p-bean-labs/positronic/actions/runs/47919725593) · [CI da baseline](https://github.com/p-bean-labs/positronic/actions/runs/47892728667)

### Fase 2 — Montar o workflow e verificar a release

- [x] Acrescentar o ensaio de release à CI do produto. Reusar os checks
  Linux pertinentes e rodar pacote e smoke do artefato nos runners de macOS
  e Windows. Atestar o manifesto e confirmar a procedência após baixar
  os arquivos em um job separado.
- [x] Integrar o job de publicação com as permissões de escrita isoladas.
- [x] Produzir os arquivos completos para publicação. Verificar a
  procedência e o SHA-256 de cada arquivo final antes da extração.
  Conferir versão, commit, alvo e inventário extraído antes de executar
  os componentes do pacote ou alterar a conta.
- [x] Publicar `install` e `install.ps1` como assets da release
  versionada, cada um com seu SHA-256. Fixar no bootstrap o vínculo com a
  versão, o commit e a identidade dos pacotes que ele pode instalar, a
  partir do registro de release verificado. Definir a evidência que vincula
  o registro ao repositório, workflow, tag e commit esperados e como os
  fluxos guiado e manual a verificam. Gerar os scripts com os hashes finais
  dos pacotes e então calcular os hashes dos próprios scripts. O script
  apresenta os dados do pacote antes do download. A geração e a verificação
  estão implementadas. Os dois assets foram anexados e verificados no
  rascunho de `v0.1.1`. A release pública imutável `v0.1.1` os publica.
- [x] Publicar `uninstall` e `uninstall.ps1` como assets da mesma release
  com SHA-256 próprio. Ensaiar a cópia incluída no pacote e a execução do
  asset versionado verificado, inclusive após a desinstalação que preserva
  dados. A remoção usa o registro local da instalação. Ambos os assets
  foram anexados e verificados no rascunho de `v0.1.1`. A release pública
  imutável `v0.1.1` os publica. O asset `uninstall` foi executado depois
  de uma remoção que preserva dados.
- [x] Publicar a versão selecionada por Bill no repositório confirmado após
  os ensaios das fases 3 a 5 para os alvos da release.
  Verificar de um ambiente limpo o download da URL de versão, a origem,
  a tag e os hashes. Exercitar hashes incorretos para os
  scripts de instalação e desinstalação e para o pacote, com recusa antes
  da execução ou extração correspondente.

**Critério de conclusão.** O arquivo baixado do GitHub Releases é o mesmo
que foi verificado na matriz. A release disponibiliza as entradas guiadas
e os hashes dos assets correspondentes aos alvos publicados.

#### Ensaio de procedência e integridade

O [workflow de release](../../../../.github/workflows/native-release.yml) pode
ser disparado manualmente em `refs/heads/main` no repositório canônico.
Reusa a matriz de build, pacote e smoke da Fase 1. O job do manifesto
reúne os arquivos da mesma tentativa, confere os registros de pacote e
smoke, exige os três pacotes completos e confere o SHA-256 dos bytes
recebidos. O `native-release.json`
identifica repositório, workflow, ref, execução, tentativa, tag prevista,
versão, commit e os arquivos com seus hashes e componentes pendentes.

O job do manifesto atesta esse registro. A matriz `verify-download` baixa
o artefato temporário em runners novos de Linux, macOS e Windows. Cada job
verifica a atestação e o SHA-256 dos três pacotes antes de extrair o pacote
do seu alvo em um diretório temporário. A inspeção confere versão, commit,
alvo e SHA-256 do inventário extraído, sem executar componentes do pacote
nem alterar a conta. O
[verificador](../../../scripts/positronic-native-release.py) recebe a versão e
o commit esperados de fora do manifesto e exige atestação do workflow
canônico, da ref principal e do commit esperado. A matriz tem permissão
de leitura. O job do manifesto tem também as permissões de OIDC e
atestação. [Verificação de atestação](https://cli.github.com/manual/gh_attestation_verify)

A montagem local reusou os três arquivos do ensaio `47919725567`
(`0.1.1`, commit `34e84ab190ba6f2b5021e3a9c36e77461b658e75`).
Validou os hashes contra os registros de smoke e recusou o arquivo Linux
depois de acrescentar bytes a uma cópia.

O [ensaio 47929321384](https://github.com/p-bean-labs/positronic/actions/runs/47929321384)
concluiu a tentativa 1 para `0.1.1` e o commit
`1fa4784d8d3d14090afddb261d1fc2b7ac2f054b`. Os três runners passaram no
smoke e o job `verify-download` confirmou a atestação e os hashes em um
runner novo. Fora do CI, baixamos o artefato temporário `16109801633`,
conferimos seu digest da API, repetimos a verificação da atestação e
conferimos os três hashes de pacote. O manifesto baixado tem SHA-256
`de46877fecfbd9e7b8341bc708e50a743ec8d90fe785f698b59f2bf384169c13`.
Os controles negativos recusaram uma cópia alterada do manifesto e
recusaram o original ao receber o SHA de outro commit.

Uma verificação local adicional confirmou a atestação e os três hashes
do mesmo ensaio antes de extrair os três pacotes em um diretório temporário
privado no Linux. Para o PKG, a extração via libarchive abriu tanto o
contêiner quanto o `Payload`. O verificador compartilhado confirmou
versão, commit, alvo e inventário dos três payloads sem executar
componentes dos pacotes nem alterar a instalação da conta.

Os três pacotes completos de `0.1.1` do
[ensaio 47965535824](https://github.com/p-bean-labs/positronic/actions/runs/47965535824),
commit `de97767ab3512cf5c2adca7f0e724e648f11377f`, foram reunidos localmente
com `assemble --require-complete`. Os digests dos artefatos externos
`16123959899`, `16125761499` e `16125738231` coincidiram com a API do
GitHub antes da extração. O manifesto local tem SHA-256
`eb000b37b6c93ddff610817316e13aa65a7236f4e1a36742109a6d69a756d0f6`.
Os registros de smoke confirmaram os SHA-256 dos pacotes antes da extração
dos payloads. A verificação local confirmou versão, commit, alvo e
inventário nos três alvos, com recusa de pacote incompleto, bytes
alterados e inventário divergente. Essa montagem veio do branch de
ensaio e não tem a atestação do workflow canônico de release.

O [ensaio canônico 47967428390](https://github.com/p-bean-labs/positronic/actions/runs/47967428390)
passou na tentativa 1 com a versão `0.1.1` e o commit
`8417cdc3550158ae79331dc3665d3fe90ad49780` em `main`. O artefato
temporário `16127181367` tem SHA-256
`cc139c214b3204565e742c612949bfad7fb001737574f51f6d1dcbf967278d10`.
A atestação cobre o `native-release.json` de SHA-256
`eb92150954a2c85463b35d8df7f7484480da7385e90f170046dbd42841d91934`.
Os três jobs `verify-download` validaram a atestação e todos os hashes
de pacote antes da extração. Em seguida confirmaram versão, commit, alvo
e inventário do respectivo payload, sem executar os componentes baixados
nem alterar a conta.

| Pacote completo | SHA-256 do pacote | SHA-256 do inventário |
| --- | --- | --- |
| Linux x86-64 | `2e0d0198e8e82b580643b60568636d5dead17fd57dc5843527da172e35a57a00` | `12f01e4364c85b293c9bb560655b7e9496fbe2123483e1fb6c8fade28b30926b` |
| macOS ARM64 | `af1ade0e1e609c1bf70d20e94107d2037f9eeac1212ee2bc0d37c77ae7015764` | `1d938aa0de16b4f898949b72b41bd44e1b36e65dc5c59ebee6311d58c9e83e60` |
| Windows x64 | `4a8ff180769efeb02c91cf0c2c851e76f07d8a1e05d1aa0a81ab6235510bb309` | `bd87b91f879f7b6ee82895182f58b0e646abf9a330b55f6ebfa9238f81ed9455` |

O manifesto da candidata canônica tem status `rehearsal`. A distribuição final
depende dos scripts versionados e dos ensaios das fases 3 a 5.
O manifesto histórico do ensaio `47929321384` registra as entradas ausentes no payload
Linux (`uninstall`), macOS (`positronic-native-install` e `uninstall`)
e Windows (`positronic-native-install.ps1` e `uninstall.ps1`).
A consulta de imutabilidade voltou a retornar HTTP 404
e a credencial da consulta tem acesso de push ao repositório. A API
exige leitura administrativa, portanto a configuração precisa ser
confirmada em **Settings → General → Releases → Enable release immutability**
por Bill. [Configuração de imutabilidade](https://docs.github.com/en/code-security/how-tos/secure-your-supply-chain/establish-provenance-and-integrity/prevent-release-changes)
A validação de tag publicada, a promoção dos assets e a prova de
download pela URL versionada seguem abertas.

#### Permissões de publicação

O [workflow de publicação](../../../../.github/workflows/native-publish.yml)
é disparado manualmente no `main` do repositório canônico com a versão,
o SHA completo, o ID do run produtor e o ID do artefato final. Isso
permite promover o artefato qualificado nas fases 3 a 5 após os ensaios,
usando o mesmo arquivo e sem recompilá-lo.

Com `draft_only=true`, o mesmo workflow prepara ou retoma o rascunho e
confere os digests dos assets enviados. A release permanece como
rascunho até a promoção após a qualificação.

O job de verificação só tem permissões de leitura. Ele exige a atestação
do workflow produtor, um run bem-sucedido e um manifesto com status
`release`, três pacotes completos e os quatro scripts de ciclo de vida.
O job `publish` depende dessa verificação e é o único job com
`contents: write`. Ele baixa novamente o mesmo ID, repete a verificação
e prepara um draft vinculado ao commit. Antes de publicar o draft, compara
os digests retornados pelo GitHub e recusa uma tag que aponte para outro
commit. Uma nova tentativa reaproveita os assets do draft com os mesmos
digests e recusa conflitos, sem substituir arquivos.

Depois de habilitar a imutabilidade no repositório, registrar
`NATIVE_RELEASE_IMMUTABILITY_CONFIRMED=true` como variável do environment
`native-release`, com deploy restrito a `main`. O token do job não tem
acesso administrativo. O job confirma o atributo `immutable` e resolve
a tag até o commit após a publicação.

O actionlint validou os três workflows. O manifesto atestado do ensaio
`47929321384` passou na verificação de ensaio e foi recusado pelo modo
de publicação. Um fixture local simulou criação de draft, promoção,
reexecução, conflitos de digest e de tag e a recusa sem imutabilidade
confirmada. Os testes não alteraram o GitHub Releases.

#### Vínculo dos scripts e dos arquivos da release

1. Empacotar o build completo e calcular o SHA-256 de cada arquivo final.
   No Apple Silicon, preservar a assinatura ad hoc do Mach-O exigida
   para execução quando já presente no build. Se o build precisar
   aplicá-la, fazê-lo antes de registrar o executável e o inventário em
   `build.json`. A assinatura ad hoc dispensa certificados e não
   autentica o editor. [Requisito de execução no Apple Silicon](https://developer.apple.com/documentation/macos-release-notes/macos-big-sur-11_0_1-universal-apps-release-notes)
2. Testar os arquivos finais na matriz. Conferir o SHA-256 antes de
   extrair em diretório privado e validar o inventário, o alvo, a versão
   e o commit antes da execução. Usar o PKG como arquivo de payload
   extraído com `pkgutil --expand-full` e o ZIP com `Expand-Archive`.
3. Gerar `install` e `install.ps1` com versão, tag, commit, repositório
   e a lista dos pacotes aplicáveis com seus nomes e hashes finais.
   O bootstrap mostra esses dados antes de baixar o pacote e verifica
   o hash antes de extrair. Incluir no manifesto final os hashes dos
   bootstraps gerados e dos dois comandos de desinstalação.
4. Atestar o manifesto final e conferir a tag publicada contra o SHA
   do workflow. Nos fluxos guiado e manual, verificar a procedência
   do manifesto e conferir o SHA-256 da entrada baixada antes de
   executá-la. No fluxo manual, extrair somente depois de conferir
   também o SHA-256 do pacote no manifesto. Usar os mesmos bytes da
   matriz para anexar os arquivos ao draft e baixá-los novamente
   pela URL versionada após a publicação.

#### Implementação e ensaio dos bootstraps em 2026-12-08

`assemble --require-complete` confere os registros de pacote e smoke e os
SHA-256 dos arquivos recebidos antes de renderizar `install` e `install.ps1`.
O manifesto de esquema 2 recebe o hash de cada script após a renderização.
O workflow atesta esse manifesto e exige ambos os assets nos jobs de
verificação. Cada runner executa o bootstrap de seu alvo em modo de
verificação usando o pacote da matriz. O bootstrap fixa repositório, workflow,
ref, tag, versão, commit e os hashes do pacote e de seu inventário. A saída
mostra o pacote selecionado antes do download. A extração verifica primeiro
o hash do arquivo e confere versão, commit, alvo e inventário antes da
chamada ao instalador existente. Os prompts e o preflight completo seguem
na Fase 3.

Antes de executar o bootstrap ou extrair o pacote manualmente,
`verify-public` usa a versão e o SHA esperados fornecidos pelo operador.
Verifica a atestação de `p-bean-labs/positronic`, do workflow
`.github/workflows/native-release.yml` em `refs/heads/main` e do commit
esperado. Confere o destino da tag, a imutabilidade, os digests da release
e o hash do arquivo selecionado. [Guia de verificação](../../../../docs/getting-started/installation.md#verify-versioned-release-assets)

No Linux, a atestação e os digests do artefato `16127181367` foram
reverificados antes de gerar os scripts locais a partir dos três pacotes
de `0.1.1` do commit `8417cdc3550158ae79331dc3665d3fe90ad49780`.
O GitHub CLI recusou a mesma atestação ao receber outro commit esperado.
O bootstrap conferiu o pacote Linux. O PowerShell em Linux conferiu o ZIP
com a identidade Windows simulada. O percurso do PKG usou a identidade
macOS simulada e libarchive para a extração no Linux. Os hashes deste
ensaio local foram os seguintes.

| Script | SHA-256 |
| --- | --- |
| `install` | `4a2389f7fc5063c6a460a1be2426a5dcc0b2d8c80677397910e20652b2ca90ef` |
| `install.ps1` | `2eeb15cce396bb7c280e591252fb46e5207b7e00fc0c8d213f43721d4eab0c13` |

Uma fixture exercitou a montagem, a entrada do instalador e a recusa de
script alterado, pacote alterado, inventário incorreto e release com tag,
commit ou digest divergente ou sem imutabilidade. O `actionlint` passou
nos workflows de ensaio e promoção. A atestação histórica cobre o
manifesto dos pacotes. Os bootstraps gerados localmente aguardam um novo
run canônico para obter atestação e verificação nos runners nativos.
A promoção pelo workflow segue condicionada ao manifesto final com ambos
os desinstaladores e à versão selecionada por Bill.

#### Manifesto final e desinstaladores em 2026-12-08

O workflow canônico monta o manifesto com status `release` usando `assemble
--final` e verifica a atestação com `verify --final` durante a própria
execução. O workflow de promoção valida o ID e o sucesso da tentativa
produtora. O manifesto contém os três pacotes, `install`, `install.ps1`,
`uninstall` e `uninstall.ps1`. Os desinstaladores usam o mesmo procedimento
de verificação do pacote e delegam a remoção ao componente do payload, que
usa o registro local e pede confirmação para o purge. A matriz exercita os
quatro scripts com os arquivos exatos e usa os assets para instalar, remover,
reinstalar e exercitar o purge nos runners macOS e Windows.

Uma fixture Linux com o pacote canônico anterior confirmou a instalação
pelo asset, a remoção preservando os dados, a reexecução após a remoção e
o purge posterior. A recusa sem terminal e o cancelamento mantiveram os
dados. A confirmação interativa removeu o HOME descartável. A verificação
do manifesto recusou alterações em cada um dos quatro scripts. O
`actionlint` passou nos workflows nativos de ensaio e publicação.

Bill selecionou `v0.1.1` para a publicação após a qualificação, conforme o
alvo registrado na Fase 0. O [ensaio canônico 48045137687](https://github.com/p-bean-labs/positronic/actions/runs/48045137687),
commit `d611ce4f07b5af9f001f5578a439c335d63eae04`, gerou e atestou o
manifesto final. A verificação Linux passou. A verificação macOS encontrou
um erro do shell ao ler o bootstrap, e a instalação Windows recusou o
caminho abreviado do diretório temporário. A correção moveu o heredoc para
fora da substituição de comando e passou a resolver o caminho temporário
canônico antes de extrair o pacote. O [ensaio corrigido 48046145586](https://github.com/p-bean-labs/positronic/actions/runs/48046145586)
passou na tentativa 1 para o commit
`b28fc5bf79aa86cc8b71666bc3f4e179a3fa4bc9`. A matriz verificou os
bootstraps e os pacotes nos três runners. Os jobs macOS 15 arm64 e Windows
Server 2025 x64 também passaram por instalação, partida, parada, remoção,
reinstalação e purge usando os assets do manifesto. A fixture Linux de
remoção permanece a prova instalada para o novo asset naquele alvo.

O [artefato final 16160214464](https://github.com/p-bean-labs/positronic/actions/runs/48046145586/artifacts/16160214464)
foi baixado fora do CI e conferido contra o digest do GitHub,
`d78dac516d3ccb894bec6aad82400ccb39247baf5ffb5a07fa778d9693c8829a`.
O `verify --release-run 48046145586` confirmou a atestação, a identidade
da tentativa e os SHA-256 dos sete assets. O `native-release.json` tem
SHA-256 `1a8123ec25644c62b20f992a8bb89976c78588c956fb119500a45657fb057a6d`.
O GitHub informa retenção até 2026-12-15 às 11:09:29 UTC.

| Script do artefato final | SHA-256 |
| --- | --- |
| `install` | `0e784d88f656079bb80bb3dc1287db81094cb68e0339e8f767a8d0c0312e723c` |
| `install.ps1` | `9f5300ac85a901718c5cd1582a0466eda3721b1e84edbbe831b5a0b8a2db9a6a` |
| `uninstall` | `c3f0750a99de3c8a11b8f5c5eafe896bf20ada88451427d5dacd22ab29afa743` |
| `uninstall.ps1` | `58886142bf63becadbb1a18ccf7689ac7c80d2c23754a297fa23ada3a1e83b1f` |

A API confirmou a ausência de releases publicadas. Bill confirmou a
ativação da imutabilidade nas configurações do repositório. A API do
GitHub confirmou que `native-release` aceita somente a branch `main` e
contém `NATIVE_RELEASE_IMMUTABILITY_CONFIRMED=true`. A consulta direta de
imutabilidade retorna HTTP 404 com a credencial da sessão. Esse endpoint
exige leitura administrativa. A promoção de `v0.1.1` segue pendente da
qualificação das fases 3 a 5.

O [envio inicial ao rascunho](https://github.com/p-bean-labs/positronic/actions/runs/48052916849)
verificou o artefato `16160214464`, mas o GitHub recusou a criação do
rascunho com HTTP 403. O commit do artefato divergia de `main` em
`.github/workflows/native-publish.yml`, e o token do Actions não tem
permissão para esse caso. O [novo ensaio canônico](https://github.com/p-bean-labs/positronic/actions/runs/48053169853)
fixou o commit atual `c1696c46357279100422d52539222bf30fd564bb`. Na tentativa
1, os hashes dos assets passaram, e o teste de purge após remoção no runner
Windows recusou a operação por indicar uma autoridade ocupada. A matriz
foi repetida no mesmo commit, preservando as verificações de remoção.

A tentativa 2 passou nos três runners e produziu o
[artefato atestado `16164853924`](https://github.com/p-bean-labs/positronic/actions/runs/48053169853/artifacts/16164853924).
O [workflow de rascunho 48057734993](https://github.com/p-bean-labs/positronic/actions/runs/48057734993)
verificou a procedência e anexou os oito arquivos ao
[rascunho `473687743`](https://github.com/p-bean-labs/positronic/releases/tag/untagged-72d88d487b08a814a35d).
Foi confirmado via API o commit `c1696c46357279100422d52539222bf30fd564bb`,
o estado `draft`, a ausência da tag pública e a correspondência de todos
os digests. `install`, `install.ps1` e `native-release.json` foram
baixados do rascunho para um diretório novo e tiveram seus SHA-256
recalculados. O `install --describe` mostrou a versão, o commit e a
identidade do pacote Linux sem baixar o pacote.

| Arquivo baixado do rascunho | SHA-256 |
| --- | --- |
| `install` | `cd82f4dc4e4d00cf3c2bc431e4d53ad74beac889c4a7ab484bc06ecaf96bf3c4` |
| `install.ps1` | `a486a29fdbf58fd7656e1d6690b082724ba9b3197bfc8638182341d4f6b57b21` |
| `uninstall` | `380cb767102377bd82b9060088e55b60d14b0e80d92e6e4d377ae7cdfcf38d66` |
| `uninstall.ps1` | `2b8d8341eb2416eb891736c0a256fdd00f89937a2d20adfa8789545417e95123` |
| `native-release.json` | `690ff0636ba2dc48941a5786f6ed523f9a60a9629d362b8342a49b2049974aec` |

Uma verificação adicional no checkout revalidou a atestação e os sete
hashes do artefato da tentativa 2 com `verify --release-run 48053169853`.
Em cópias temporárias dos quatro scripts efetivos, `verify_asset` recusou
cada alteração. Uma cópia alterada do pacote Linux foi recusada por
`install --verify-only --archive` antes da extração. A API confirmou que
os oito digests do rascunho continuam correspondendo ao manifesto e que
o rascunho aponta para o commit `c1696c46357279100422d52539222bf30fd564bb`.
Esses controles foram executados localmente e não substituem a verificação
das URLs públicas após a promoção.

Os dois desinstaladores também foram baixados do rascunho. Os hashes
recalculados acima coincidem com o manifesto atestado e com os digests
da API. O verificador recusou separadamente cópias alteradas de ambos, e
`uninstall --verify-only --archive` recusou um pacote Linux truncado
por SHA-256 antes da extração. Na tentativa 2 do ensaio canônico,
macOS 15 arm64 e Windows Server 2025 x64 passaram tanto pelo ciclo com
o desinstalador incluído no pacote quanto pelo ciclo com o asset
verificado, incluindo o uso do registro preservado após a remoção.

No Linux x86-64, uma fixture com supervisor simulado e duas contas
descartáveis usou o pacote baixado do rascunho, com SHA-256 e identidade
do inventário verificados antes da instalação. Uma conta foi removida
pelo `uninstall` incluído no pacote e a outra pelo asset
`uninstall --archive`. Ambos removeram a unit, o launcher e a release
ativa. A reexecução do asset verificado em cada conta reconheceu o
estado pelo registro local de remoção, e o SHA-256 do banco SQLite
de teste permaneceu igual. A verificação pelas URLs públicas e a promoção
continuam pendentes conforme o critério das fases 3 a 5.

Em uma nova conferência pré-promoção, os oito arquivos foram baixados
via API do rascunho para um diretório vazio. `verify --release-run
48053169853 --extract-target linux-x86_64` validou a atestação, a
tentativa 2, os sete SHA-256 do manifesto e a identidade do inventário
Linux após extração. O verificador recusou cópias alteradas de cada um
dos quatro scripts antes da execução. Os dois bootstraps Linux
exibiram a identidade do pacote com `--describe` sem acessar o arquivo
e recusaram o pacote truncado antes da extração. Sem flags, `install`
recusou a operação antes do download e indicou as opções exigidas.
Esse comportamento ainda não oferece os prompts da Fase 3.

Com o pacote Linux exato do rascunho, `native-install-test.py
--without-docker` passou em conta descartável com supervisor simulado.
O ensaio cobriu seed, TUI e busca nativa, upgrade, rollback, remoção,
retomada, reinstalação e recusa quando o banco registrado está ausente.
`native-lock-test.py` também passou. A evidência da fixture complementa
a matriz canônica e não cobre as políticas de instalação em macOS e
Windows 11 ou a qualificação completa das fases 3 a 5.

A API da tag e a URL pública de `v0.1.1/uninstall` retornaram HTTP 404.
`verify-public` avançou pela verificação de atestação e parou na consulta
da release pública, também com HTTP 404. O rascunho permanece no commit
selecionado. Após a qualificação, a promoção ainda deve ser seguida
do download por URL versionada em ambiente limpo e da conferência de
origem, imutabilidade, tag, commit e hashes dos bytes públicos.

**Tentativas de matriz anteriores à publicação de `v0.1.1`.** Até a execução `48436544588`, nenhuma matriz tinha ficado verde por completo. O rascunho `473687743`, no commit `c1696c46357279100422d52539222bf30fd564bb`, ainda estava no GitHub. `native-publish.yml` ainda não tinha publicado a release. A URL pública de `v0.1.1` respondia HTTP 404. A publicação do comando na página não tinha começado. Gatekeeper, SmartScreen, `Zone.Identifier`, a sessão interativa do Windows 11 e o ciclo real de logout e login permaneciam abertos: `macos-15` e `windows-2025` não os substituem.

| Execução | Commit | Resultado |
| --- | --- | --- |
| [48430541243](https://github.com/p-bean-labs/positronic/actions/runs/48430541243) | `71894c9c4a7` | Falhou. No Windows, a importação de `positronic_native_purge.py` quebrou porque `os.O_DIRECTORY` não existe. No macOS, `launchctl bootout` voltou antes de o processo sair do diretório de estado (`The identified service did not release the state directory`). |
| [48431495930](https://github.com/p-bean-labs/positronic/actions/runs/48431495930) | `746f0e9971b` | Falhou. No Windows, a operação do Task Scheduler saiu com status 1 e o stderr foi descartado, depois de `Login startup is enabled`. No macOS, o purge confirmado saiu 0 e deixou banco e configuração. |
| [48432613167](https://github.com/p-bean-labs/positronic/actions/runs/48432613167) | `cce1aea12cc` | Falhou no macOS e no Windows com `Managed database or configuration remains after confirmed purge`. O arquivo Linux passou. O manifesto e o `verify-download` não rodaram. Esses bytes não são publicáveis. |
| [48435415648](https://github.com/p-bean-labs/positronic/actions/runs/48435415648) | `c1e94f2925a` | Falhou. O smoke de ciclo de vida imprimiu sucesso no macOS e no Windows, inclusive o purge. O passo seguinte, na mesma conta, recusou `native-removed.json`, que o purge confirmado conserva junto com a credencial. O manifesto e o `verify-download` não rodaram. |
| [48436544588](https://github.com/p-bean-labs/positronic/actions/runs/48436544588) | `e5aa3201a3f` | Falhou só no `verify-download` de `windows-x64` no runner `windows-2025`, job `148784102703`. Os três arquivos, o manifesto, o `verify-download` Linux e o `verify-download` macOS passaram. A publicação não ocorreu. |

Na execução `48436544588`, o caminho guiado do Windows chegou à prontidão (`Installed readiness smoke passed`). A sessão instalada terminou e a desinstalação seguinte, que preserva dados, falhou com `State directory is still in use`. O estado era `C:\Users\runneradmin\.positronic-guided-smoke`. A tarefa era `com.positronicbean.positronic.native` com o SID da conta do runner. O pacote Windows tem SHA-256 `0be5833de434c128b48de9a9ba6112197e0cec2a4e73499d0f145b5f19f41b71` e inventário `8a4e99913c2be9712307a65d62d2bbe1fe7a83fc5d888842c1f996e048d89612`. Essa frase é a de `positronic-native-portable.py` depois que `stop_identified_supervisor` retorna e `unregister` termina: a tarefa já não está em execução e o registro foi retirado, mas `authority_released` voltou falso. A causa dessa reaquisição do lock não foi corrigida. O job de arquivo do Windows, que não percorre o instalador guiado, passou na mesma execução.

Os commits já em `main` respondem às falhas anteriores a essa última. `746f0e9971` permite importar o purge no Windows e espera o processo sair depois do `bootout` no macOS. `cce1aea12c` trata tarefa ausente como ausente e inclui o stderr na falha. `c1e94f2925` deixa de proteger o estado gerenciado quando o diretório pai dos projetos é a própria conta. `e5aa3201a3` só altera o smoke: depois das asserções, apaga a árvore descartável `~/.positronic-native`, para o ensaio de instalação registrada da mesma conta não ver o registro que o purge conserva. Neste host, `native-purge-test.py` passou com 18 testes depois de `c1e94f2925`.

**Publicação de `v0.1.1` em 2026-12-10.** A matriz [48446088965](https://github.com/p-bean-labs/positronic/actions/runs/48446088965), commit `1c9188cdbf16a866d991eff0de95ebc681261a0d`, passou nos três arquivos, no manifesto e nos três `verify-download`. A publicação [48449365053](https://github.com/p-bean-labs/positronic/actions/runs/48449365053) criou a release imutável no mesmo commit. O rascunho `473687743` foi apagado. O parágrafo e a tabela acima registram as tentativas anteriores a essa matriz. A publicação do comando na página não começou. Gatekeeper, SmartScreen, `Zone.Identifier`, a sessão interativa do Windows 11 e o ciclo real de logout e login continuam abertos. O registro completo está no [registro de execução](#registro-de-execução).

### Mensagens e logs no terminal

- [x] Usar o mesmo padrão de mensagens nas três operações e nos modos
  guiado e com flags. Na abertura, identificar a operação, a plataforma e
  a versão aplicável. No upgrade, mostrar a versão instalada e a versão
  solicitada. Antes de alterar a conta, mostrar os caminhos de estado e
  projetos, o que será preservado ou removido e o efeito sobre o serviço.
  Usar rótulos de etapa e texto legível mesmo sem cor ou terminal
  interativo. Distinguir etapas concluídas, avisos e erros.
- [x] Informar o início e o resultado das etapas que afetam a próxima
  ação do usuário. Cobrir pré-requisitos, download, verificação de
  integridade, backup, parada e início do serviço, prontidão, recuperação
  e remoção, conforme a operação. Durante esperas por download ou
  prontidão, indicar o que está em andamento e o limite de espera
  quando houver.
- [x] Em cada erro, indicar a etapa, a causa conhecida, as alterações
  aplicadas, o estado resultante e a próxima ação concreta para a
  plataforma. Diferenciar recusa antes de alterações, cancelamento,
  recuperação concluída e operação interrompida com reconciliação
  pendente. Preservar os códigos de saída úteis para scripts.
- [x] Encerrar com um resumo adequado ao resultado. Quando a instalação
  estiver ativa, informar a versão, como abrir a TUI e, na primeira
  instalação, como configurar o provedor com `/connect`. Quando a
  partida estiver adiada, informar que a release foi preparada e dar o
  comando de partida para o alvo. Após desinstalação, informar o que foi
  removido, o que permaneceu e como reinstalar ou solicitar a exclusão dos
  dados preservados. Em falha parcial, listar os itens pendentes e o
  procedimento seguro de retomada.
- [x] Emitir mensagens de progresso e diagnóstico em stderr para
  preservar a saída estruturada onde ela já existir, como o JSON do
  instalador Linux. Gravar um log de diagnóstico privado por operação,
  fora dos diretórios que ela pode remover, e informar sua localização.
  Se o log em arquivo estiver indisponível, avisar e manter as mensagens
  no terminal. Filtrar tokens, senhas, chaves, ambientes, argumentos
  sensíveis e conteúdo de sessões também na saída de subprocessos.
  Informar que o log de diagnóstico permanece disponível após a exclusão
  de dados.

Os bootstraps versionados e os instaladores do pacote compartilham
rótulos de operação e etapa, com progresso, avisos, erros, cancelamento
e conclusão em stderr. Em Linux, o JSON permanece em stdout. O
bootstrap registra a identidade do pacote antes da transferência e o
instalador registra os caminhos e efeitos antes de aplicar a troca ou
remoção. A verificação e a operação empacotada escrevem seus próprios
logs privados sob o diretório da conta. Em Unix, os modos são
`0700` para o diretório e `0600` para o arquivo. No Windows, o código
restringe a ACL ao usuário e a SYSTEM antes de gravar o arquivo. A
saída bruta de subprocessos e os argumentos livres do parser ficam fora
do diagnóstico. Os logs da operação ficam fora dos caminhos de exclusão
e o terminal continua disponível quando o arquivo não pode ser gravado.

**Evidência no checkout.** A fixture Linux x86-64 com supervisor
simulado e sem Docker passou com o executável do rascunho `v0.1.1`.
Exercitou instalação ativa, TUI, upgrade, rollback, falha parcial de
remoção, retomada e reinstalação. Confirmou os modos do log, a saída
JSON e o descarte de um marcador secreto injetado na saída do
supervisor. Um segundo ensaio remontou um pacote Linux local com os
scripts do checkout e gerou os quatro assets. Executou `install` e
`uninstall` no Linux, verificou os SHA-256 gerados e a sintaxe do
Python embutido no PowerShell. Conferiu recusa de pacote truncado,
instalação com partida adiada, remoção com dados preservados,
reexecução, cancelamento e confirmação de purge em PTY, retenção dos
logs e fallback para stderr.

Os itens marcados registram a implementação e a evidência Linux.
A equivalência com os prompts completos ainda depende do fluxo guiado
da Fase 3. A execução dos scripts novos, a prontidão do supervisor e
a privacidade dos logs em macOS e Windows continuam pendentes de
ensaio nos respectivos alvos. O pacote remontado serviu como fixture
local e o rascunho versionado conserva seus assets anteriores.

O padrão comum vive em `positronic_native_diagnostics.py`. A abertura do
bootstrap traz operação, plataforma e versão do asset. O instalador e o
desinstalador repetem a identificação quando a versão aplicável fica
conhecida e, no upgrade, quando a operação passa a ser `Upgrade`. Antes
de publicar a release, parar o serviço ou apagar dados, os três fluxos
e os dois modos emitem `State`, `Projects parent`, `Preserved`, `Removed`
e `Service`. Os rótulos são `[Install|Upgrade|Uninstall] [etapa] STATUS`, com `OK`,
`WARNING` e `ERROR`, sem cor e sem depender de terminal interativo.
`native-messages-test.py` cobre esse contrato neste host. macOS e Windows
não foram executados para este item.

Exemplos do texto emitido, com valores ilustrativos.

```text
[Install] [Preflight] START Install on linux-x86_64. Applicable version: 0.1.1.
[Upgrade] [Preflight] INFO Operation: Upgrade. Platform: linux-x86_64. Applicable version: 0.1.1.
[Upgrade] [Preflight] INFO Installed version: 0.1.0. Requested version: 0.1.1.
[Upgrade] [Preflight] INFO State: ~/.positronic-new. Projects parent: ~/.
[Upgrade] [Preflight] INFO Preserved: Existing state, history, configuration, backups, and projects.
[Upgrade] [Preflight] INFO Removed: No managed account data. The release is staged until the deployment is published.
[Upgrade] [Preflight] INFO Service: The service must already be stopped. The service will start after installation. Login startup is disabled. Lingering is disabled.
[Uninstall] [Removal] OK Registration removed.
[Uninstall] [Removal] WARNING Resuming a recorded removal.
[Uninstall] [Removal] ERROR The state directory is still in use.
```

### Fase 3 — Implementar o instalador guiado

| Entrada do produto | Alvos | Integração |
| --- | --- | --- |
| `install` | Linux x86-64 e macOS arm64 | Shell, gerado de `positronic/scripts/install.in`. No Linux, invoca o instalador nativo com `--release`, `--home`, `--projects`, `--profile` e as escolhas de serviço. |
| `install.ps1` | Windows x64 | PowerShell, gerado de `positronic/scripts/install.ps1.in`. Usa o pacote e o supervisor por usuário do alvo. |

- [x] Detectar SO, arquitetura e pré-requisitos na máquina. Mostrar a
  matriz publicada em caso de alvo incompatível. Exibir a versão, o
  commit e o SHA-256 do arquivo selecionado antes do download.
- [x] Verificar registros de instalação da conta antes de escolher HOME.
  Para uma conta nova, oferecer diretório de estado privado e vazio
  sob o HOME do usuário, conforme o guia Linux (`~/.positronic-new` no
  exemplo vigente), HOME da conta como pai de `Projects/`,
  `standalone` e porta `4096`. Usar permissões privadas apropriadas ao
  sistema. Em uma conta já instalada, reaproveitar os valores
  registrados pelo caminho de upgrade qualificado ou encerrar com a
  instrução aplicável. Para atualizar, a pessoa executa o comando de
  instalação da release superior selecionada. Informar os efeitos sobre o
  serviço e a preservação do estado antes de iniciar a troca. Tratar a
  mesma release como reexecução e dar a orientação de recuperação
  aplicável ao pedido de uma versão inferior.
- [x] Solicitar diretório de estado, perfil, diretório pai dos projetos, porta e opções de
  partida. Expor padrões no terminal e aceitar Enter para usá-los.
  Início no login e execução sem sessão são opt-in. No Linux,
  informar que `--enable` também inicia a unit.
- [x] No perfil `docker`, verificar CLI, Engine e modo de containers Linux.
  No Linux, preservar as opções `--docker-context`, `--docker-host` e
  `--docker-engine` e a identidade do Engine de uma instalação existente.
  Em macOS e Windows, verificar o Docker Desktop quando o alvo oferecer
  o perfil.
  Quando faltar um pré-requisito, indicar o passo necessário e retornar
  código diferente de zero.
- [x] Baixar o pacote versionado depois das escolhas. Verificar procedência,
  SHA-256 e inventário na ordem definida na fase 2. Passar
  o diretório verificado ao instalador do alvo. A configuração do
  provedor acontece na primeira sessão, em `positronic` → `/connect`.
- [x] Em macOS e Windows, usar o fluxo por usuário via terminal com as
  proteções padrão do sistema. Se uma política local impedir a execução,
  identificar a etapa e orientar a pessoa conforme o comportamento
  qualificado na fase 4. Se a instalação já tiver aplicado mudanças,
  usar os procedimentos de recuperação da fase 5.
- [x] Usar o mesmo preflight e a mesma verificação de artefato no modo
  guiado e no modo Linux com flags. Na ausência de terminal, o modo
  guiado encerra com instrução explícita.

**Critério de conclusão.** O fluxo padrão inicia a instalação nova no
alvo, e a validação aponta a causa de cada recusa antes de aplicar
mudanças à conta. O modo com flags reproduz as escolhas sob as mesmas
verificações.

**Implementação no checkout em 2026-12-08.** Os dois assets agora
oferecem prompts quando executados sem flags em um terminal. Prompts e
flags convergem no preflight antes do acesso ao pacote. O instalador
empacotado reconfirma o registro sob o lock da conta antes de aplicar as
escolhas. O fluxo aceita reexecução da mesma versão com o registro
compatível e indica o procedimento manual para upgrade entre versões ou
recuperação. O preflight Docker no Linux confirma o endpoint Unix, a
identidade do Engine e o modo Linux. macOS e Windows oferecem standalone
com configuração por usuário.

Em Linux x86-64, uma fixture com contas descartáveis e supervisor
simulado exercitou o bootstrap gerado com um pacote local remontado.
O binário reutilizado reportou
`0.1.0-native.9ed9e1cbef36.b530090b22e8` e o SHA-256 do arquivo de
ensaio foi
`309d763c20fe58558134c8275c74c65fceec95900d174c9ed89938b67d002a61`.
O servidor real atingiu prontidão em loopback com a partida padrão do
assistente. O modo com flags preservou o JSON na partida adiada. Os
controles recusaram terminal ausente, porta inválida, CLI Docker ausente,
arquivo alterado e registros de versão ou commit divergentes.
`native-install-test.py --without-docker` passou para seed, TUI e busca,
upgrade manual, rollback, remoção, retomada e reinstalação.
`native-lock-test.py` também passou.

O smoke da distribuição nos runners macOS e Windows passou a exercitar
recusa sem terminal, seleção de caminhos em pseudoterminal, partida
imediata e reexecução com flags, além do ciclo de remoção existente. A
execução dessa matriz com os novos assets, a verificação das políticas
padrão em máquinas de usuário, a qualificação de upgrades e a promoção
da release permanecem nas fases correspondentes.
[Guia do instalador](../../../../docs/getting-started/installation.md#run-the-guided-installer)

### Fase 4 — Supervisionar e qualificar a instalação

| Alvo | Supervisor | Prova específica |
| --- | --- | --- |
| Linux x86-64 com glibc e AVX2 | `systemd --user`, com a unit `positronic-broker-native.service` | Conferir a unit, a porta e a verificação autenticada já usada pelo instalador. Exercitar `--start`, `--enable` e `--linger` conforme as opções escolhidas. |
| macOS Apple Silicon | Servidor por usuário sob demanda, com início no login via LaunchAgent opcional | Fechado por decisão do operador em 2026-12-26. Sem Mac Apple Silicon para Gatekeeper, download pelo navegador e LaunchAgent depois de logout e login. |
| Windows 11 x64 | Servidor por usuário sob demanda, com tarefa no logon optante | Fechado por decisão do operador em 2026-12-26. Sem sessão interativa de Windows 11 para SmartScreen, `Zone.Identifier` e a tarefa de logon depois de sair e entrar. |

- [x] Conferir a versão instalada com o registro de build e usar uma
  checagem de prontidão da autoridade, além do estado do supervisor.
  Se a pessoa adiar a partida, registrar a preparação e completar
  a ativação após o primeiro start saudável. Exercitar o caminho de
  partida adiada e a partida imediata usada no fluxo padrão.
- [x] Em macOS e Windows, exercer a instalação guiada e manual com
  downloads reais em contas limpas, sob as políticas padrão. Registrar
  avisos e bloqueios observados com Gatekeeper, SmartScreen e a política
  de execução do PowerShell. Testar a recusa sob uma política que impeça
  a instalação ou partida. Os scripts preservam as proteções do sistema.
  Publicar instruções somente para o percurso demonstrado no alvo.
  **Fechado por decisão do operador em 2026-12-26.** Essa qualificação
  interativa não será executada neste plano.
- [x] No Linux, abrir a TUI, conectar ao servidor selecionado, executar um
  primeiro turno no perfil `standalone` sem Docker, fechar e reabrir a TUI
  e confirmar persistência da sessão. Conferir a separação entre projetos
  e a autoridade única por HOME. O mesmo turno em macOS e Windows está
  **fechado por decisão do operador em 2026-12-26.** Em 2026-12-26, numa
  VM Ubuntu 24.04.5 com KVM, o arquivo publicado
  `positronic-0.1.2-linux-x86_64.tar.gz`
  (`0c00073ea6b1a257047ff946c7fc3eea386eb2c6520dc48d657138997359ebc8`,
  commit `9aea7d8666a644b69797371e83bc3849ba156c61`) foi baixado de dentro
  da VM e conferido. `native-installed-session.py` passou o primeiro turno,
  o HOME exclusivo e a reabertura. A conta com `--enable --linger` na porta
  `14096` voltou saudável depois do reboot, com `Linger=yes`, sem sessão
  de login dessa conta, `MainPID` igual ao health e versão `0.1.2`. O
  instalador publicado da `0.1.2` com `--upgrade` substituiu a `0.1.1`
  (`2974ad5d8e49d9aed8e20fd75a2fb7779739b681bc83ad414f41f04034210a17`,
  commit `1c9188cdbf16a866d991eff0de95ebc681261a0d`) e manteve a sessão
  já gravada.
- [x] Quando houver Percival no mesmo host de ensaio, conferir que o
  instalador do Positronic preserva `~/.percival` e as portas
  `18790` e `8765`. Testar a recusa por Engine ausente nos alvos
  em que o perfil `docker` estiver em qualificação ou for oferecido.

**Critério de conclusão.** A instalação limpa do arquivo exato atinge
prontidão, atende à primeira sessão e sobrevive à reabertura da TUI no
Linux. macOS e Windows estão fechados por decisão do operador em
2026-12-26. As opções de supervisão anunciadas no Linux têm prova no
sistema correspondente.

#### Qualificação Linux em 2026-12-08

O ensaio usou contas descartáveis numa VM QEMU Ubuntu 24.04.5 x86-64
com AVX2, glibc 2.39 e systemd 255.4. A candidata local `0.1.1` foi
construída com Bun 1.4.2 a partir do commit limpo
`748a7c2dc3535fe769fbe82d35495312eeac9305` e passou
`positronic-native-package.py pack --require-complete`. O SHA-256 do
arquivo `positronic-0.1.1-linux-x86_64.tar.gz` foi
`95b9599318a8da742fa591e48869cca0adc194c6abc7f4429fad47a0a043c703` e
o SHA-256 do inventário foi
`8bdfb7452d8a8f8a035d0577242467e3bac618d25d2980b3e5b920cb00abe2bf`.
O bootstrap local gerado para o ensaio teve SHA-256
`5645460a7a23dd912476db5f398388bde387a3f0f9bb8f20546a088a2258017a`.
Os dois arquivos foram conferidos na VM. O smoke do pacote também
validou as bibliotecas embutidas, o executável extraído e seu vínculo
com o registro do build.

| Percurso em conta limpa | Resultado observado |
| --- | --- |
| `sh install --archive "$ARCHIVE"` em PTY, com os padrões guiados | O instalador chamou `--start` e aguardou prontidão autenticada em HTTPS na porta 4096. A unit ficou ativa, desabilitada no login e com `Linger=no`. |
| Instalador manual do arquivo extraído com `--profile standalone --port 41936`, sem flags de start | A configuração ficou preparada, a unit inativa e a porta recusou conexão. Após `systemctl --user start positronic-broker-native.service`, o health autenticado confirmou a versão e o PID da autoridade. |
| Reexecução manual com `--enable --linger` | A unit iniciou e ficou habilitada com `Linger=yes`. Após reboot, ela atingiu prontidão sem uma sessão de login da conta. O PID da unit coincidiu com o do health. |
| [Teste da sessão instalada](../../../tests/native-installed-session.py) com `--version 0.1.1 --commit <SHA>` | A TUI do launcher instalado completou um turno contra um provedor local de ensaio em `standalone`. A sessão ficou no banco da instalação e só apareceu na listagem do projeto de origem. A TUI reabriu a sessão e mostrou a resposta persistida sem repetir a chamada. O PID permaneceu estável e uma segunda tentativa de `serve` no mesmo HOME com outra porta foi recusada. |
| `sh install -- --profile docker --docker-host unix:///<socket-ausente>` | A CLI Docker 29.1.3 estava disponível. O preflight recusou o Engine ausente antes do download e da gravação de `native.json`. A VM de ensaio não tinha Percival. |
| Mesmo arquivo e bootstrap, em nova conta descartável, com uma fixture de coexistência | O preflight recusou a seleção de `18790` e `8765` ocupadas antes de gravar `native.json`. A instalação em `4096` completou o teste da sessão instalada. Os mesmos listeners responderam e o arquivo sentinela em `~/.percival` manteve conteúdo, inode, modo e data de modificação. O cenário com Percival instalado não se aplicou à VM. |

#### Qualificação Linux do arquivo exato em 2026-12-08

A qualificação acima usou uma candidata local. O ensaio
[48193025575](https://github.com/p-bean-labs/positronic/actions/runs/48193025575)
produziu outro arquivo, `positronic-0.1.1-linux-x86_64.tar.gz`, versão
`0.1.1`, commit `a7cab5a4ba85950485e60023888b632ce838ce74`. O SHA-256 do
arquivo é `a5efb78bad02755d77e8fb65eeb5dd5201eec498be158ae200f562a901a3f02f`
e o do inventário é
`30b63411a3a49cd382af15b3b661cbbfce4cc96435ec0b0be717eaa245044a87`.
A VM conferiu o SHA-256 do arquivo antes de instalar. Em cada conta, o
diretório publicado foi esse inventário, e `build.json` e `native.json`
registraram o mesmo commit. O arquivo veio do artefato do workflow. A URL
pública de `v0.1.1` continua na Fase 2.

A VM é Ubuntu 24.04.5 LTS x86-64 com AVX2, glibc 2.39 e systemd 255.4,
em QEMU com KVM e a CPU do host. O Python do sistema é 3.12.3. Cada
percurso usou uma conta descartável com sessão real do systemd-logind.
`--enable --linger` foi uma conta nova: o instalador desta revisão recusa
alterar essas escolhas num registro já gravado.

| Percurso em conta limpa | Resultado observado |
| --- | --- |
| `install --archive` em PTY, com os padrões guiados | A unit ficou ativa na porta 4096, desabilitada no login e com `Linger=no`. O health autenticado reportou `0.1.1`. `MainPID` 7536 coincidiu com o PID da autoridade. |
| [Teste da sessão instalada](../../../tests/native-installed-session.py) na conta guiada | A primeira execução terminou sem a resposta do provedor de ensaio na TUI. O banco não tinha sessão. A segunda execução do mesmo teste, depois de iniciar a unit de novo, imprimiu a frase de sucesso: versão, prontidão autenticada, HOME exclusivo, primeiro turno, isolamento de projetos e reabertura da TUI. |
| Instalador manual com `--profile standalone --port 41936 --defer-start` | A unit ficou inativa, desabilitada e com `Linger=no`. A porta recusou conexão. O launcher reportou `0.1.1`. Após `systemctl --user start`, o health autenticado reportou `0.1.1` e `MainPID` 9062 coincidiu com o PID da autoridade. |
| Conta nova com `--profile standalone --port 14096 --enable --linger` | A unit ficou ativa e habilitada, com `Linger=yes`. O health autenticado reportou `0.1.1` e `MainPID` 9222 coincidiu com o PID da autoridade. |
| Reboot, antes de qualquer login da conta `linger` | O user manager da conta `linger` estava ativo. O da conta guiada estava inativo. A única sessão do logind era a conta `ubuntu`. As portas 4096 e 41936 estavam fechadas. O health na porta 14096 reportou `0.1.1` e o novo `MainPID` 856 coincidiu com o PID da autoridade. |
| Fixture de portas numa conta nova | O preflight recusou `18790` e `8765` ocupadas antes de gravar `native.json`, com a mensagem de porta indisponível e sem mudanças de deployment. A instalação em `4096` com `--start` passou o teste da sessão na primeira execução. Os listeners continuaram respondendo `percival-18790` e `percival-8765`. O sentinela `~/.percival/KEEP` manteve conteúdo, inode, modo e data de modificação. A unit ficou ativa, desabilitada e com `Linger=no`; `MainPID` 1308 coincidiu com o PID da autoridade. |

A recusa de Engine Docker ausente permanece a da candidata local de
2026-12-08. Este arquivo exato percorreu os caminhos guiado, manual com
partida adiada, `--enable --linger` depois do reboot, sessão da TUI e
fixture das portas.

#### Verificação da primeira ativação

No ensaio específico de 2026-12-08, duas novas contas na mesma VM
usaram o bootstrap e o arquivo Linux da candidata local
`748a7c2dc3535fe769fbe82d35495312eeac9305`. No percurso
padrão, a instalação saiu com a unit ativa na porta 4096. No percurso
guiado com resposta negativa a *Start the server now*, o instalador
registrou o preparo em diagnóstico e publicou `native.json` e a unit,
que ficou inativa. O launcher já reportava a versão do `build.json`.
Mantendo a porta de ensaio ocupada, o primeiro `systemctl --user start`
falhou e o journal da unit não registrou prontidão. Após liberar a porta
e repetir o start, a checagem autenticada registrou a versão esperada
no journal. Nos dois percursos a versão do launcher, a do registro
de build e a da autoridade coincidiram, e o PID do health coincidiu
com `MainPID`. O registro preparado permaneceu idêntico durante a
ativação. O registro transacional da última ativação Linux em
`deployment.lock` pertence à Fase 5.

Nos instaladores macOS e Windows, a etapa de preparo passou a executar
`--version` também quando reaproveita um pacote já preparado. Uma
fixture POSIX aceitou a versão correta e recusou divergência tanto na
primeira cópia quanto no reaproveitamento. O
[smoke da matriz](../../../tests/native-package-smoke.py) confere o
executável instalado com o build, exige que o preparo adiado permaneça
sem autoridade ativa e verifica o health do processo supervisionado
e o conteúdo do `deployment.lock` depois do start. O ensaio de partida
adiada inicia pelo supervisor, pelo mesmo caminho do login, e exige o
registro antes de abrir o launcher. O processo de verificação da partida
no login só grava o registro depois de confirmar o PID, a versão e a
autenticação da autoridade e conferir novamente o supervisor e a
instalação sob o lock da conta. Uma fixture Linux com HTTP em loopback
confirmou a gravação no caso saudável e a ausência de gravação durante
uma instalação pendente. A fixture também recusou divergências de PID,
senha ou versão.

#### Evidência pendente nos alvos portáteis

Bill confirmou em 2026-12-08 que não há acesso a um Mac Apple Silicon
nem a uma VM macOS para o ensaio interativo. A prova de instalação em
conta limpa, downloads sob Gatekeeper e partida após um novo login no
macOS depende da disponibilidade desse ambiente. O runner ARM64 do
GitHub cobre a matriz automatizada do pacote e não substitui essa sessão.

No [ensaio canônico 48139249912](https://github.com/p-bean-labs/positronic/actions/runs/48139249912),
os jobs Linux e Windows Server 2025 passaram para a versão `0.1.1` no
commit `530a591381605815613ccb94bb0aac7f5052efef`. O
[job Windows](https://github.com/p-bean-labs/positronic/actions/runs/48139249912/job/147736043467)
confirmou preparo adiado, prontidão supervisada, registro de ativação e
o ciclo de remoção e reinstalação. O ZIP da primeira tentativa
([artefato `16204641095`](https://github.com/p-bean-labs/positronic/actions/runs/48139249912/artifacts/16204641095))
tem SHA-256 `9aecc205fc0799c46de8ed8d1c2bc321eee3560ada12b156cb02dcd4c86a4341`.
O GitHub cancelou os jobs macOS das duas tentativas antes da execução
por falta de capacidade ARM64. O manifesto e o ensaio de download
ficaram sem execução. O runner Windows Server 2025 cobre a
automação do pacote. A sessão Windows 11 e a partida após logon são provas
do ambiente interativo. [Primeira tentativa](https://github.com/p-bean-labs/positronic/actions/runs/48139249912/attempts/1) ·
[Segunda tentativa](https://github.com/p-bean-labs/positronic/actions/runs/48139249912/attempts/2)

Quatro ensaios seguintes, ainda em `0.1.1`, executaram `native-release.yml`
em `main`. Os runners continuam a ser `ubuntu-24.04`, `macos-15` e
`windows-2025`. Esta matriz observa a instalação automatizada. Gatekeeper,
SmartScreen, `Zone.Identifier`, a sessão do Windows 11 e um LaunchAgent
depois de sair e entrar na conta ficam fora dela.

| Ensaio | Commit | Resultado |
| --- | --- | --- |
| [48179357771](https://github.com/p-bean-labs/positronic/actions/runs/48179357771) | `530a591381` | Arquivos e manifesto verdes. `verify-download` Linux verde. Windows recusou `ExecutionPolicy Restricted` e não criou o diretório de instalação; a asserção pedia `PSSecurityException`, texto ausente na vista concisa do PowerShell 7. macOS completou a sessão instalada e a reinstalação falhou com a porta de loopback ainda indisponível. |
| [48183894031](https://github.com/p-bean-labs/positronic/actions/runs/48183894031) | `d2ad9e8323` | Arquivos, manifesto e `verify-download` de Linux e macOS verdes. O macOS percorreu instalação guiada, prontidão, sessão, parada, reinstalação, remoção e purge. Windows passou a recusa da política e a prontidão. O purge cancelado no PTY saiu com estado 1 e o log não trouxe a transcrição do terminal. |
| [48187965171](https://github.com/p-bean-labs/positronic/actions/runs/48187965171) | `d43cf8a738` | Arquivos, manifesto e `verify-download` Linux verdes. macOS falhou em `native-installed-session.py` com `positronic failed (1)`; o teste descartou a saída do launcher. Windows leu uma linha no purge. O texto `cancel` foi aceito como `PURGE`, a remoção de dados começou e terminou com permissão negada. |
| [48190755357](https://github.com/p-bean-labs/positronic/actions/runs/48190755357) | `d8f5af2fa9` | Arquivos Linux e Windows verdes. O arquivo Windows inclui o ciclo não guiado até o purge. O arquivo macOS passou a prontidão e `positronic stop` falhou com `Server port is still in use`, cerca de 30 s depois do início do comando. O `server.log` já tinha `opencode server listening`. Manifesto e `verify-download` ficaram ignorados. |
| [48193025575](https://github.com/p-bean-labs/positronic/actions/runs/48193025575) | `a7cab5a4ba` | Arquivos, manifesto e os três `verify-download` verdes. O diagnóstico da porta só é impresso quando o `stop` falha. No arquivo macOS, `positronic stop` terminou em cerca de 30,3 s e a porta ficou livre dentro do prazo. |

O ensaio [48193025575](https://github.com/p-bean-labs/positronic/actions/runs/48193025575)
usa o commit `a7cab5a4ba85950485e60023888b632ce838ce74` e a versão
`0.1.1`. Os pacotes abaixo foram conferidos a partir do artefato do
workflow. A URL pública de download continuou em HTTP 404.

| Alvo | Arquivo | SHA-256 | Inventário |
| --- | --- | --- | --- |
| macos-arm64 | `positronic-0.1.1-macos-arm64.pkg` | `9dc4b33297a3cc1ee929b3a67644a4865018bd30b3f33a7fb051b49c8067ea79` | `9137872fb3ff6bad941ccbaafb23a6cc12c5ade278d3b7bfe66596b338c44537` |
| windows-x64 | `positronic-0.1.1-windows-x64.zip` | `5b380732c7bbacec2f1b0a5e2f001f639cafcb9b22f28b1a26c811affb6185ca` | `46ad728c58293534559f65c09ce08f913ae3270b88a31a46d4515302de4b44d8` |
| linux-x86_64 | `positronic-0.1.1-linux-x86_64.tar.gz` | `a5efb78bad02755d77e8fb65eeb5dd5201eec498be158ae200f562a901a3f02f` | `30b63411a3a49cd382af15b3b661cbbfce4cc96435ec0b0be717eaa245044a87` |

No `verify-download` do macOS 15, o log contém a frase da sessão
instalada: versão, prontidão autenticada, HOME exclusivo, primeiro
turno, isolamento de projetos e reabertura da TUI. O ciclo seguinte
passou por parada, reinstalação, remoção e purge. No Windows Server
2025, o log contém a recusa com `ExecutionPolicy Restricted`, a
prontidão e a frase final do ciclo de vida. Essa frase só é impressa
depois de o purge cancelado preservar os dados e de o purge confirmado
apagar o estado gerenciado. Entre a recusa de desinstalar com o
servidor em execução, às 00:12:19Z, e o instalador seguinte, às
00:13:03Z, o smoke executa `native-installed-session.py` e interrompe o
job se o script termina com erro. O intervalo é de cerca de 44 s. A frase final da
sessão, presente no log do macOS, não aparece no log do Windows.

#### Fecho em duas camadas

A camada automatizada ficou concluída em 2026-12-09 no ensaio
[48193025575](https://github.com/p-bean-labs/positronic/actions/runs/48193025575),
commit `a7cab5a4ba`. A qualificação interativa desse arquivo Linux foi
repetida na VM em 2026-12-08. A VM do mesmo dia, mais cedo, usou a
candidata local `748a7c2dc3`. O limite desta camada são os runners `ubuntu-24.04`,
`macos-15` e `windows-2025`. Ela cobre a instalação guiada, a prontidão,
a sessão da TUI exigida pelo smoke, a recusa da política Restricted, a
parada, a reinstalação e o purge. O `positronic stop` do arquivo macOS
consumiu cerca de 30,3 s, no limite do prazo de 30 s. O log de sucesso
não trouxe `net.inet.tcp.msl` nem a tabela de sockets, então não houve
mudança de comportamento. O diagnóstico permanece no smoke para a
próxima vez em que o `stop` encontrar a porta ocupada.

A camada interativa de macOS e Windows permanece aberta. As duas caixas
acima continuam por marcar: a TUI Linux do arquivo exato passou, e a
caixa segue aberta até a prova correspondente no Mac e no Windows 11.
Faltam Gatekeeper, SmartScreen, a marca de download do
navegador, `Zone.Identifier`, a sessão do Windows 11 e o LaunchAgent
depois de sair e entrar na conta. A prova da URL pública de `v0.1.1`
pertence à Fase 2.

Para concluir a prova instalada, usar contas descartáveis em um Mac
Apple Silicon e em Windows 11 x64. Baixar pelo navegador os assets da
mesma candidata selecionada e preservar as marcas de download. Conferir
versão, commit e SHA-256 antes de executar o modo guiado ou o manual.
Repetir os caminhos de partida imediata e adiada. No Mac, observar
Gatekeeper e conferir o LaunchAgent depois de sair da conta e entrar
novamente com início no login selecionado. No Windows, registrar
`Get-ExecutionPolicy -List`, a presença de `Zone.Identifier` nos
arquivos baixados e os avisos do SmartScreen. Registrar o estado e a
última execução da tarefa após o logon. Para ambos, guardar o resultado
do teste da sessão instalada e verificar a recusa sob política bloqueante
com as proteções vigentes. Um bloqueio encerra aquele percurso e faz
parte da evidência. [Gatekeeper](https://support.apple.com/en-us/102445) ·
[SmartScreen](https://learn.microsoft.com/windows/apps/package-and-deploy/smartscreen-reputation) ·
[Políticas do PowerShell](https://learn.microsoft.com/en-us/powershell/module/microsoft.powershell.core/about/about_execution_policies)

O fechamento da camada interativa requer os ambientes e os assets
portáteis desta revisão. A prova da URL pública pertence à promoção da
candidata na Fase 2. A consulta da release por `v0.1.1` retornou HTTP
404 durante este ensaio.

### Fase 5 — Upgrade, reexecução, desinstalação e recuperação

- [x] Serializar instalação, ativação, upgrade e desinstalação por conta.
  Reusar o lock e os mecanismos de recuperação do Linux. Manter o lock
  fora do conjunto removível ou preservar seu arquivo durante a
  desinstalação para evitar que outra operação adquira um lock diferente
  para a mesma conta. Integrar a partida adiada à mesma serialização e à
  reconciliação de uma instalação interrompida. Preservar HOME, banco,
  configuração, credenciais por referência e política de partida quando a
  instalação registrada for atualizada.
- [x] Gravar `deployment.lock` atomicamente após ativação saudável, com
  versão, revisão, SO, arquitetura e SHA-256 do arquivo final. Integrar
  a gravação à transação de instalação e verificar que uma instalação
  só preparada ou uma ativação falha conserva o último lock verificado
  (ou sua ausência numa instalação nova). Distinguir o estado preparado
  da última ativação saudável e exercitar a reconciliação se houver
  interrupção entre a prontidão e a gravação do lock. A reexecução da mesma
  release mantém os dados e escolhas existentes.
- [x] Exercitar upgrade de um serviço em execução, reconciliando sessões,
  entradas pendentes e jobs antes de parar a autoridade. Confirmar que
  ela liberou o HOME e que o backup consistente do banco e o pacote
  anterior estão disponíveis antes da troca. Simular falha de prontidão e
  interrupção durante instalação. Restabelecer o serviço anterior com
  dados compatíveis, restaurando o backup quando a migração impedir
  reuso do banco. Conferir a TUI, o banco e a identidade ativa depois da
  recuperação.
- [x] Exercitar conta com instalação registrada, HOME divergente e
  tentativas concorrentes. Reusar os cenários de integridade e estado
  existentes no [teste do instalador](../../../tests/native-install-test.py)
  e no [teste de lock](../../../tests/native-lock-test.py). Usar a
  [fixture de chat](../../../tests/native-tui-chat-fixture.py) onde ela
  cobre o fluxo afetado. Registrar a prova instalada por plataforma.
  Linux x86-64, macOS arm64, Windows Server 2025 e Windows 11 x64
  passaram com registro ativo, recusa de HOME divergente, contenção
  concorrente e parada final. A evidência e os hashes estão no registro
  abaixo.

#### Serialização do ciclo de instalação em 2026-12-08

Linux continua usando `~/.local/share/positronic/native/.install.lock`.
macOS e Windows usam `~/.positronic-native/installation.lock` com o mesmo
componente de serialização, via `flock` em POSIX e o lock de arquivo do
Windows. A remoção, inclusive a exclusão dos dados gerenciados, mantém
esses arquivos. O supervisor verifica o lock antes de ler a configuração
de partida. A partida imediata recebe autorização temporária enquanto o
instalador mantém o lock principal. Se o supervisor encontra uma instalação
interrompida, recusa a partida até a reconciliação do registro e do backup.
O launcher portátil permite parar uma autoridade cuja inscrição ainda
corresponde ao registro para liberar o HOME durante a reconciliação.
No upgrade portátil, registros com a credencial de serviço embutida passam
a referenciar um arquivo privado no HOME, preservando o valor existente.
[Guia de instalação](../../../../docs/getting-started/installation.md)

No checkout `364f05a84044` com o delta desta tarefa, passaram
`native-lock-test.py`, `native-attach-test.py`,
`native-bootstrap-console-test.py` e `native-install-test.py --without-docker`.
A fixture Linux x86-64 standalone usou servidor e TUI reais com
supervisor simulado. Cobriu partida imediata e adiada, rollback, recusa
de HOME divergente, preservação de configuração, banco, credencial e
política de login, remoção e reinstalação com o mesmo lock e recusa de
partida, instalação e remoção após `SIGKILL` durante a troca. O executável
reaproveitado foi `0.1.0-native.ab9fa0556ada.47f79d2901a8`
(commit `ab9fa0556ada`). O pacote misto da fixture passou
`pack --require-complete`, com inventário
`0a42c5d7785e4640bab14494b010f420c3859c7fcd91c61d51150db34c4c8ece`
e SHA-256 externo
`609decffe83ff0d84ba12ab5e26962bd6891575928952e96ec0083393c0a650c`.

O componente portátil foi exercitado no Linux com supervisor e executáveis
de ensaio (`0.1.1` → `0.1.2`), SQLite real, registro legado, preservação da
política de login e reinstalação. O smoke da matriz portátil agora verifica
a recusa de partida com instalação interrompida e a identidade do lock
após purge. A execução desse delta com systemd, launchd e Task Scheduler
reais permanece na qualificação instalada da Fase 5.

#### Registro de ativação saudável em 2026-12-08

`native.json` identifica a release preparada. `deployment.lock` registra
a última ativação saudável de um arquivo verificado, com versão, commit,
alvo, SO, arquitetura e SHA-256 externo. O instalador versionado encaminha
os hashes externo e do inventário que conferiu. No Linux, o modo manual
aceita essa mesma associação. Um build direto sem arquivo mantém a última
identidade verificada disponível. A preparação, a reexecução com partida
adiada e a falha de prontidão deixam o registro saudável anterior intacto.

A instalação que pede partida imediata mantém o registro pendente até a
gravação atômica da ativação. `positronic reconcile-activation` confere
que a candidata coincide com o registro da transação e revalida a
autoridade saudável sob o supervisor antes de concluir a gravação. Uma
interrupção anterior à publicação dos componentes continua no fluxo de
recuperação pelo backup. A partida adiada usa a mesma prova de prontidão
pelo supervisor ou pelo launcher. [Guia de instalação](../../../../docs/getting-started/installation.md)

No checkout `364f05a84044` com este delta, a fixture Linux
`native-install-test.py --without-docker` usou servidor e TUI reais,
supervisor simulado e o binário reaproveitado
`0.1.0-native.ab9fa0556ada.47f79d2901a8`. Exercitou a ausência do registro
em instalação nova adiada e em falha de ativação, a preservação do último
registro no upgrade adiado e no rollback, e a reexecução com as escolhas
existentes. Um `SIGKILL` após prontidão e antes da gravação manteve o
registro anterior. O launcher revalidou a candidata e publicou só então
o novo SHA-256. Uma interrupção durante a publicação dos componentes foi
recusada pelo mesmo comando. Também passaram os testes de lock, attach
e console de bootstrap. O pacote de fixture passou
`pack --require-complete` e a verificação após extração, com inventário
`270b42f7932aa1fa027d1c2b50f269f0e7bb9ad1b0ab66d8ed2e27a39a43eba7`
e SHA-256 externo
`13db4d67f7d41f5d32e3ca7bfffcf345ad1a0f91577d15db9f4710d37dec84d9`.

Uma fixture portátil em Linux, com supervisor e executáveis de ensaio
e SQLite real, confirmou preservação do registro anterior, retomada da
gravação interrompida e preservação do banco. A matriz portátil ganhou
um ensaio que interrompe o instalador antes da publicação e reconcilia
com o supervisor real. A execução atual desse ensaio nos runners e a
qualificação instalada nos três alvos seguem pendentes.

#### Upgrade e recuperação no Linux em 2026-12-08

Ensaio `standalone` na conta descartável `p26upgz` da VM Ubuntu 24.04.5
x86-64, com AVX2, glibc 2.39 e `systemd --user` 255.4 reais. A origem
foi o arquivo exato da Fase 4, que já tinha inventário e prontidão
qualificados. O destino foi construído com Bun 1.4.2 de um commit limpo
em checkout local isolado de `364f05a84044`, com o delta das duas tarefas
anteriores. O destino passou `pack --require-complete`. Os SHA-256 dos
dois arquivos e os inventários extraídos foram conferidos na VM.

| Papel | Versão e commit | SHA-256 do arquivo | SHA-256 do inventário |
| --- | --- | --- | --- |
| Origem | `0.1.1`, `a7cab5a4ba85950485e60023888b632ce838ce74` | `a5efb78bad02755d77e8fb65eeb5dd5201eec498be158ae200f562a901a3f02f` | `30b63411a3a49cd382af15b3b661cbbfce4cc96435ec0b0be717eaa245044a87` |
| Destino local | `0.1.2`, `d078febf4198647f170feaaa9747919b9cf33fba` | `4b0c5798dbf8be025de2784684174545b21a8a7b918640cfd535e116ad38960c` | `8bcba2eebd5b82a30749d6e2209ea8420e4b81ec673ecfeeeb4bd5a1b5b684de` |

1. A TUI da `0.1.1` iniciou uma sessão V2 com provedor local de ensaio.
   O instalador recusou a troca enquanto a sessão tinha um drain ativo,
   uma entrada admitida na fila e um job de shell em execução. A API de
   atividade confirmou o cancelamento do job. O turno seguinte consumiu
   a entrada. Os inventários de sessões legadas e V2, entradas pendentes,
   delegações e jobs pendentes estavam vazios antes da parada.
2. Após `systemctl --user stop`, o PID anterior saiu, a porta pôde ser
   aberta e a checagem de autoridade confirmou a liberação do HOME.
   A cópia SQLite offline passou `PRAGMA integrity_check`, com cinco
   mensagens e duas entradas. O release anterior continuava disponível
   pelo inventário. Os backups transacionais do instalador corresponderam
   à cópia offline antes de cada falha.
3. Um drop-in de ensaio fez uma migração sintética em `session_message`
   e recusou a prontidão quando o esquema deixou de servir à versão
   anterior. O rollback parou a candidata e restaurou o SQLite e os
   componentes anteriores. Após reativar a `0.1.1`, a TUI reabriu a sessão
   e mostrou o histórico preservado.
4. Outro ensaio interrompeu o instalador com `SIGKILL` após a mesma
   migração e antes de concluir a ativação. A recuperação parou a
   candidata, validou o backup apontado por `.install-pending`, restaurou
   banco, configuração e componentes sob o lock da conta e recarregou a
   unit antes de liberar o marcador. A `0.1.1` voltou com as mesmas linhas
   no banco e a TUI reabriu a sessão. Nas duas recuperações, o PID da
   prontidão autenticada coincidiu com o da unit, e o executável com o
   caminho e o SHA-256 do build anterior.
5. As partidas consecutivas atingiram `start-limit-hit` no reteste.
   Após `systemctl --user reset-failed positronic-broker-native.service`
   na conta de ensaio e a retirada do gancho de falha, o upgrade manual
   com `--upgrade --start` passou com a prontidão da unit empacotada.
   A `0.1.2` preservou a sessão na TUI, as linhas do SQLite, as
   referências de configuração e credenciais e a política `enabled`.
   O `deployment.lock` identificou o arquivo de destino da tabela.

O ensaio executou `qualify-upgrade.py` e a retomada `qualify-upgrade.py finish`
na VM. O código de ensaio ficou em `.cache/positronic-phase5-upgrade-pzf9egrf`.
A migração incompatível pertence à fixture. A prova instalada de upgrade
em macOS e Windows permanece pendente.

#### Conta registrada, HOME divergente e concorrência em 2026-12-09

O [ensaio instalado](../../../tests/native-registered-install.py) usa o
perfil `standalone`, a conta descartável e os bytes do arquivo da matriz.
Confere o SHA-256 e o inventário após extração. Antes da reabertura de uma
sessão V2 persistida, recusa a alteração de um arquivo inventariado e um
segundo HOME. Coloca dois processos de instalação em espera no lock da
conta, com a release registrada e o serviço parado. A entrada de partida
do supervisor recusa a admissão enquanto o lock está ocupado. Quando o
lock é liberado, a reexecução compatível conclui e a divergente é recusada.
O ensaio verifica a identidade do lock, o `deployment.lock`, a configuração,
a credencial, o diretório divergente vazio e `PRAGMA integrity_check`.
Depois da partida, a TUI mostra a resposta persistida sem repetir a
chamada ao provedor local.

| Alvo | Prova e alcance |
| --- | --- |
| Linux x86-64 | Passou na conta `p26registered`, em cópia isolada da VM Ubuntu 24.04.5 com AVX2, glibc 2.39 e `systemd --user` 255.4 reais. A unit permaneceu habilitada. O arquivo `0.1.2` do commit `ead7428b879e26aa19b9c257d2a93f4e88c036b4` tem SHA-256 `7d001593b1c34c46dd49b4cd43665294d5955b440ad9812de3fd4e9f25198934` e inventário `0866e1077014cf164b742d372455d9d079668e6f8f6ddf1671ba34d47f55a26e`. [Artefato da matriz](https://github.com/p-bean-labs/positronic/actions/runs/48281236066/artifacts/16272791108) |
| macOS arm64 | No runner `macos-15` com LaunchAgent real, a repetição da `0.1.2` do commit `3d6e1293c6975dea666d898e92fb8a16ba1a0c03` passou. O comando foi `python -B positronic/tests/native-registered-install.py --package <candidata do job>`. As recusas, a contenção, a reexecução, a reabertura da TUI e a parada final concluíram. O PKG tem SHA-256 `0d036c61f347e939ef8f53f72c9187b2816598790fcdd4fd0ca422aae6b0e08a` e inventário `a55a5bada1d3326f3dd742b17d1ce83338a5d150dd03d4da391f3f599fe606bc`. A tentativa anterior, com o PKG `0.1.1` do commit `e816eba93f8a537575982ed3799f1e17b34df283` (SHA-256 `36557518663b1db95a13cc79da25a92cdf72ed743268a828b2332377e26b490b`, inventário `712cf66a5d7adee7557508c23d847a3f9e5ea37157507a5c5afa903061ad40a3`), chegou a reabrir a sessão e parou com `Server port is still in use` em `TIME_WAIT`, MSL de 15 s, sem listener. [Repetição](https://github.com/p-bean-labs/positronic/actions/runs/48303187536/job/148300628184) · [Falha anterior](https://github.com/p-bean-labs/positronic/actions/runs/48286988152/job/148248241921) |
| Windows Server 2025 x64 | O novo ensaio passou com Task Scheduler real, incluindo recusa do pacote modificado e do HOME divergente, espera no lock, reexecução e reabertura da sessão. O ZIP `0.1.1` do commit `e816eba93f8a537575982ed3799f1e17b34df283` tem SHA-256 `7803ed1260cc49ac7ddf5748dac930b1233b8e853b260f219bd2674c15beb0fd` e inventário `92306c7f04dce105c96bbe7f9afcbe5b08bffada01583efba32437bda5e7bc5f`. [Job Windows](https://github.com/p-bean-labs/positronic/actions/runs/48286988152/job/148244222274) |
| Windows 11 x64 | Na cópia isolada da VM Windows 11 Enterprise Evaluation, build `26300.9457`, a conta padrão `phase4guided` executou sem elevação `python -B positronic\tests\native-registered-install.py --package candidate` e saiu com código 0. A instalação foi registrada. O pacote modificado e o HOME divergente foram recusados, os dois instaladores esperaram no lock, o supervisor recusou admissão, a reexecução preservou o SQLite e o recibo de ativação, e a TUI reabriu a sessão antes da parada. O ZIP `0.1.2` do commit `3d6e1293c6975dea666d898e92fb8a16ba1a0c03`, empacotado neste host com `--require-complete`, tem SHA-256 `23cb503c9d9dcb27876487fde38865cbfee9f6075906558478ac8f76804f41ea` e inventário `9f96d11be31b5e5033111214aebaf74f76c5e45d27c55f44b96a16f191c31bb1`. A candidata anterior, commit `ead7428b879e26aa19b9c257d2a93f4e88c036b4` (SHA-256 `175f545e42ebc91fabc753143741a777b0f41ba995f4f9ee90cc44592acfc9b6`, inventário `3852fb0373a88ad61633503616278fe0aa6ddd6f0a29d0efdd54148f1dd1f09c`), falhou em `Set-Acl` por falta de `SeSecurityPrivilege` e não gravou `native.json`. |

No Ubuntu, o comando instalado foi `python3 -B
positronic/tests/native-registered-install.py --package
native-candidate-linux-x86_64-1`. Com o mesmo arquivo extraído, passaram
`native-install-test.py --without-docker --release <payload>` e
`native-lock-test.py`. A [fixture de chat](../../../tests/native-tui-chat-fixture.py),
executada com `--release <payload>` no mesmo Ubuntu, qualificou sessões
em HOME e PTY próprios, incluindo reabertura pelo ID, streaming e
recusa de modelo que perdeu elegibilidade.

A fixture e a etapa do workflow foram publicadas no commit
`e816eba93f8a537575982ed3799f1e17b34df283`. A repetição no commit
`3d6e1293c6975dea666d898e92fb8a16ba1a0c03` fechou a parada do macOS e o
registro sem elevação no Windows 11. [Ensaio macOS](https://github.com/p-bean-labs/positronic/actions/runs/48303187536/job/148300628184) ·
[Ensaio anterior](https://github.com/p-bean-labs/positronic/actions/runs/48286988152)

#### Desinstalação

No Linux, a remoção usa o lock da conta e exige que o operador reconcilie
o trabalho em andamento e pare o serviço. Confere os componentes e o
inventário, retira a unit, os launchers e o diretório do release ativo.
O registro de remoção preserva as escolhas para reinstalação. O
`--purge` exige um HOME registrado inicialmente vazio, confere a identidade
dos diretórios e as credenciais de serviço geradas e pede confirmação.
A fixture confirmou recusa por modificação, retomada após falha de
`daemon-reload`, reexecução e reinstalação com dados preservados.

Uma conta descartável em VM Ubuntu 24.04.5, sob `systemd --user` real,
validou início e habilitação da unit, recusa de remoção enquanto havia uma
autoridade, remoção após a parada, remoção de binários ativos e
preservação de linger e do banco. O ensaio também comprovou recusa de
purge sem terminal, cancelamento, exclusão confirmada do HOME, backups e
credenciais geradas e reinstalação limpa. A execução final da VM usou
os bytes do arquivo Linux do artefato `16124796071`, que passou
`pack --require-complete` no commit
`d69b5e9e5f5643de57c7dc148df154e56a819c30`. O SHA-256 do arquivo
`5a58bd9a27d98eae7e81b6173c039e2f026156056ec592c36fda48d7af62ee4f`
foi conferido antes de extrair. [Matriz de arquivos](https://github.com/p-bean-labs/positronic/actions/runs/47963038218)

Os payloads macOS e Windows incluem as entradas manuais e o componente
compartilhado de ciclo de vida para Python 3.11 ou superior. O modo
standalone usa `~/.positronic-native/state` e os projetos da conta.
A supervisão usa LaunchAgent no macOS e Task Scheduler no Windows.
O registro do manifesto associa o SHA-256 do arquivo ao SHA-256 do
inventário, que o instalador confere antes de criar a instalação.
Os runners macOS 15 arm64 e Windows Server 2025 x64 validaram preparo,
partida, recusa de remoção enquanto ativo, parada, reexecução, remoção,
reinstalação, recusa de purge sem terminal, cancelamento e confirmação
via pseudoterminal. A matriz `47965535824` passou nos três alvos com
`pack --require-complete`, a partir do commit de ensaio
`de97767ab3512cf5c2adca7f0e724e648f11377f`. IDs dos artefatos da
matriz: Linux `16123959899`, macOS `16125761499` e Windows
`16125738231`. Os scripts foram exercitados a partir dos payloads
extraídos. A prova do Windows se refere ao runner Server 2025. A
qualificação de downloads públicos sob as políticas padrão de macOS e
Windows 11, logon e upgrade entre versões permanece nas fases 4 e 5.
[Matriz final](https://github.com/p-bean-labs/positronic/actions/runs/47965535824)

| Entrada do produto | Alvos | Operações |
| --- | --- | --- |
| `positronic/scripts/uninstall` | Linux x86-64 e macOS arm64 | Shell. Desinstalação com preservação de dados por padrão e exclusão mediante `--purge`. |
| `positronic/scripts/uninstall.ps1` | Windows x64 | PowerShell. Desinstalação com preservação de dados por padrão e exclusão mediante `-Purge`. |

**Inventário da instalação em 2026-12-09.** O registro `installationInventory` separa componentes e dados gerenciados. Cada caminho traz dono e, conforme o tipo, SHA-256 ou identidade de diretório. O registro também guarda a versão e a identidade do serviço ou da tarefa. A remoção identifica a instalação da conta por esse registro, mostra o escopo e preserva o caminho quando o registro falta, discorda ou a propriedade não pode ser confirmada. O guia de instalação documenta, para Linux, macOS e Windows, a remoção manual e o upgrade qualificado que cria o registro.

A prova Linux executou `python3 -m unittest positronic/tests/native-inventory-test.py` e `python3 positronic/tests/native-install-test.py --release <release>`. O release usou o `opencode` do arquivo Linux x86-64 em cache, com os scripts atuais e o inventário de arquivos recalculado. A fixture gravou serviço, componentes, backups e credenciais; um HOME não reivindicado não entrou como dado apagável. Sem o registro, a remoção falhou com `No installation inventory` e manteve launcher e unit. O rerun do instalador recriou o registro. A primeira remoção bem-sucedida imprimiu `Removal scope` com o launcher; a reexecução já removida não imprimiu esse escopo. As recusas por modificação, drop-in e retomada após falha de `daemon-reload` continuaram passando. O acordo do inventário portátil foi exercido nesse host. A instalação e a remoção de macOS e Windows não foram executadas nesses sistemas.

**Parada da autoridade antes da remoção em 2026-12-09.** Antes de apagar componentes, o desinstalador reconcilia sessões, entradas pendentes e jobs da autoridade identificada. Trabalho aberto ou ilegível recusa a operação sem parar o serviço, sem desativar a entrada de inicialização e sem gravar a pendência de remoção. Com o trabalho ocioso, a unit Linux é parada, a liberação do HOME é confirmada, e a desativação da partida no login, inclusive o symlink `default.target.wants`, ocorre depois da confirmação. A política de `linger` é lida antes e depois e permanece como estava. Outros serviços e uma unit `.socket` ou `.path` ao lado da unit registrada ficam para reconciliação manual. Launchers, binários e arquivos de supervisão do inventário são removidos, e o processo e as entradas de inicialização gerenciados são conferidos. No macOS e no Windows, o LaunchAgent ou a tarefa de logon pertencente à instalação é parada e retirada sem alterar o plist ou o XML da tarefa antes do unregister. O guia passou a deixar essa parada a cargo do desinstalador verificado. A parada manual permanece no procedimento sem inventário e no upgrade.

A prova Linux executou `python3 -m unittest positronic/tests/native-quiesce-test.py` e `python3 positronic/tests/native-install-test.py --release <release>`. O release usou o `opencode` do arquivo Linux x86-64 em `.cache/positronic-phase4-linux-exact/distribution/positronic-0.1.1-linux-x86_64.tar.gz`, com os scripts atuais, inclusive `positronic_native_quiesce.py`, e o inventário de 39 arquivos recalculado. Esse conjunto não é um arquivo recém-empacotado com `--require-complete`. A fixture recusou a remoção com um job de shell ativo, manteve o processo, o launcher, a unit e a habilitação, e não gravou `.uninstall-pending`. Uma unit `.socket` ao lado da unit registrada exigiu reconciliação manual e também não gravou pendência. Com o serviço ocioso e em execução, a remoção parou a autoridade, retirou o symlink de `default.target.wants`, preservou `other.service`, e o registro de `loginctl` não contém `enable-linger` nem `disable-linger`. O teste unitário cobriu entradas pendentes, jobs, atividade legada, HTTP ocioso e ocupado, e a parada portátil com um supervisor simulado: trabalho aberto não chama `stop`, um `serve.lock` vivo com a tarefa inativa também não, e o HTTP ocioso chama `stop`. A instalação e a remoção de macOS e Windows não foram executadas nesses sistemas. `native-package-smoke.py` passou a remover uma instalação ociosa; esse smoke só roda com `GITHUB_ACTIONS=true` e não foi executado nesta prova.

**Preservação na desinstalação padrão em 2026-12-09.** A desinstalação padrão preserva o HOME do agente, o banco e o histórico de sessões, a configuração, os backups e os projetos. Ela retira a referência ativa à release removida: `native.json`, `deployment.lock` e o diretório da release. O arquivo `native-removed.json` fica como instalação removida. Ele guarda o estado necessário para reinstalar ou para pedir a exclusão depois, inclusive os metadados da última ativação saudável em `activation` quando `deployment.lock` existia. O guia explica como baixar e verificar o script `uninstall` ou `uninstall.ps1` da release removida quando a cópia incluída no pacote já foi apagada.

A prova Linux executou `python3 -m unittest positronic/tests/native-removed-record-test.py positronic/tests/native-inventory-test.py positronic/tests/native-quiesce-test.py` e `python3 positronic/tests/native-install-test.py --release <release>`. O release usou o `opencode` do arquivo Linux x86-64 em `.cache/positronic-phase4-linux-exact/distribution/positronic-0.1.1-linux-x86_64.tar.gz`, com os scripts atuais e o inventário de 39 arquivos recalculado. Esse conjunto não é um arquivo recém-empacotado com `--require-complete`. A fixture gravou `activation` igual ao `deployment.lock`, retirou as chaves da release ativa, manteve HOME, banco, configuração, backups e o projeto, e a reexecução já removida não apagou esses dados. A reinstalação retirou `native-removed.json` e publicou um registro sem `removed` nem `activation`. A remoção com o serviço em execução preservou a contagem de sessões e a configuração. O teste unitário cobriu o arquivo de ativação, o registro removido e a leitura desse registro no Linux e no caminho portátil. A instalação e a remoção de macOS e Windows não foram executadas nesses sistemas.

**Exclusão confirmada com `--purge` em 2026-12-09.** Para `--purge` ou `-Purge`, o desinstalador mostra os caminhos exatos e as categorias banco, histórico, configuração, estado e backup. Ele informa que a exclusão é irreversível e espera a palavra `PURGE` no terminal antes de parar o serviço, gravar a pendência ou apagar arquivos. Cancelamento ou ausência de terminal encerra a operação sem alterações. A exclusão fica limitada ao banco, ao histórico, à configuração, ao estado e aos backups comprovados pela instalação. Projetos, configuração externa, credenciais, Docker, Percival e recursos MCP compartilhados permanecem. Se um item protegido está dentro do diretório selecionado, se há link ou redirecionamento inseguro, ou se a propriedade é ambígua, aquele caminho é recusado e a mensagem explica como resolver. Servidores MCP ainda ativados, ou execuções ainda presentes, são reconciliados com `positronic mcp server list`, `positronic mcp server deactivate` e `positronic mcp server recover-runs` antes da exclusão desse estado. O guia descreve esse contrato para Linux, macOS e Windows.

A prova Linux executou `python3 -W error::ResourceWarning -m unittest positronic/tests/native-purge-test.py positronic/tests/native-inventory-test.py positronic/tests/native-removed-record-test.py positronic/tests/native-quiesce-test.py` e `python3 positronic/tests/native-install-test.py --release <release>`. O release usou o `opencode` do arquivo Linux x86-64 em `.cache/positronic-phase4-linux-exact/distribution/positronic-0.1.1-linux-x86_64.tar.gz`, com os scripts atuais, inclusive `positronic_native_purge.py`, e o inventário de 40 arquivos recalculado (`d5dfa110f9e8d2547e54e63e7b034fb48d7005163964a26174a725ffa479aac8`). Esse conjunto não é um arquivo recém-empacotado com `--require-complete`. Os 21 testes unitários passaram. Eles cobriram a palavra exata `PURGE`, o cancelamento sem parar o serviço e sem gravar pendência, a recusa sem terminal, a preservação da credencial mesmo com o conteúdo alterado, a exclusão do HOME reivindicado e do backup `native-*` quando a credencial está fora do HOME, e a retenção de projeto, link, hard link e diretório com permissão aberta. No estado portátil, o purge confirmado apaga banco e configuração, conserva `server-password` e mantém `native-removed.json`. A reconciliação MCP usou as três interfaces do Plano 5 e não ecoou a saída do processo. A fixture de instalação percorreu a remoção padrão com o serviço em execução e preservou sessões, configuração, backups e projeto. `native-package-smoke.py` passou a exigir esse resultado no purge portátil confirmado; esse smoke só roda com `GITHUB_ACTIONS=true` e não foi executado nesta prova. A instalação e a remoção de macOS e Windows não foram executadas nesses sistemas.

**Remoção pendente e retomada em 2026-12-09.** O desinstalador grava `.uninstall-pending` no Linux e `uninstall-pending.json` no macOS e no Windows antes da primeira alteração: antes de parar o serviço, desativar a entrada de inicialização, reconciliar MCP ou apagar arquivos. Confirmação ausente, cancelamento, trabalho ainda aberto ou um supervisor que não pertence à instalação recusam a operação sem gravar essa pendência. Depois de uma interrupção, a nova execução confere o registro, o supervisor e os caminhos que ainda existem antes de continuar. Um purge retomado pede outra vez a palavra `PURGE` antes de apagar mais dados; cancelar nessa retomada conserva a pendência e o que ainda não foi excluído. O inventário usado na retomada permanece no registro pendente até a última verificação. Se essa verificação falha, a pendência fica. Uma execução nova, depois que a remoção já terminou e a pendência foi retirada, informa que a instalação já está removida e não reaplica a exclusão. Se a pendência ainda existe mas a remoção já está concluída, a execução informa o estado atual, retira só o marcador e não reescreve o registro removido nem apaga dados de novo.

A prova Linux executou `python3 -W error::ResourceWarning -m unittest positronic/tests/native-resume-test.py positronic/tests/native-purge-test.py positronic/tests/native-inventory-test.py positronic/tests/native-removed-record-test.py positronic/tests/native-quiesce-test.py` e `python3 positronic/tests/native-install-test.py --release <release>`. O release usou o `opencode` do arquivo Linux x86-64 em `.cache/positronic-phase4-linux-exact/distribution/positronic-0.1.1-linux-x86_64.tar.gz`, com os scripts atuais e o inventário de 40 arquivos recalculado (`667775371082fe58ace5ed2dd0a6d9c50db70524d053713ddd5f808e2bf090ee`). Esse conjunto não é um arquivo recém-empacotado com `--require-complete`. Os 35 testes unitários passaram. Eles cobriram a gravação da pendência antes do `stop`, a falha do `stop` sem apagar banco, launcher ou unit, a retomada que consulta o supervisor antes da nova confirmação, o cancelamento dessa confirmação, a recusa de uma unit estranha e de trabalho aberto sem excluir dados, a opção de purge divergente, a segunda execução já concluída sem `stop`, `disable` ou `daemon-reload`, e a conservação do inventário até a última verificação. No caminho portátil, a pendência existe antes da exclusão dos dados, a retomada consulta o supervisor antes da nova palavra `PURGE`, e a execução seguinte sem purge informa o estado sem alterar o registro nem o banco. A fixture de instalação cobriu a falha de `daemon-reload` com pendência, a retomada que conclui a remoção, a reexecução já removida e a preservação de sessões, configuração, backups e projeto com o serviço em execução. `native-package-smoke.py` só roda com `GITHUB_ACTIONS=true` e não foi executado nesta prova. A instalação e a remoção de macOS e Windows não foram executadas nesses sistemas.

**Ensaio da remoção no Linux em 2026-12-09.** O ensaio [native-removal-rehearsal.py](../../../tests/native-removal-rehearsal.py) usou o `opencode` do arquivo Linux x86-64 em `.cache/positronic-phase4-linux-exact/distribution/positronic-0.1.1-linux-x86_64.tar.gz`, com os scripts atuais e o inventário de 40 arquivos recalculado (`667775371082fe58ace5ed2dd0a6d9c50db70524d053713ddd5f808e2bf090ee`). Esse conjunto não é um arquivo recém-empacotado com `--require-complete`. O tar desse overlay, gravado no registro da instalação de ensaio, tem SHA-256 `437f855c0f1f6759805cbf12308b870ec96150d6ea159a458b64ea3321e55aec`.

Na conta descartável, a instalação com partida adiada não gravou `deployment.lock` e não criou processo. A remoção preservou o histórico no banco, a configuração, a credencial, o projeto e Percival, e retirou launcher, unit, release e o registro ativo. A reinstalação recuperou o mesmo histórico e retirou `native-removed.json`. Um launcher modificado foi recusado, sem pendência e sem apagar o arquivo. A falha de `daemon-reload` deixou `.uninstall-pending` e o histórico. Com o lock da conta ocupado, a retomada esperou e não alterou o banco; depois da liberação, concluiu a remoção e retirou a pendência. Purge sem terminal e o cancelamento com `cancel` deixaram o banco e não gravaram pendência. O purge confirmado com `PURGE` apagou o banco, informou o link inseguro e o conservou, e manteve credencial, projeto, Percival e `native-removed.json`. A política de linger não recebeu `enable-linger` nem `disable-linger`.

No perfil `docker`, a instalação fixou o Engine de ensaio `engine-rehearsal-id` e o socket correspondente. A remoção padrão preservou o histórico e não invocou o CLI do Docker. A reinstalação recuperou o histórico e o mesmo Engine. O purge confirmado apagou o banco, não invocou o CLI, e conservou o socket, Percival, o recurso MCP compartilhado, o projeto e a credencial. O identificador do Engine do host e as listas de imagens, volumes, containers e redes foram iguais antes e depois. Os registros de instalação da conta do host também permaneceram iguais.

A fixture `python3 positronic/tests/native-install-test.py --release <release>` passou no mesmo release. Ela removeu o serviço com a autoridade em execução, preservou a contagem de sessões e a configuração, retirou o symlink de `default.target.wants` e não alterou linger. `python3 -W error::ResourceWarning -m unittest` dos módulos de retomada, purge, inventário, registro removido, quiesce e lock executou 37 testes e passou. Esses testes exercitam o desinstalador portátil, usado no macOS e no Windows, com supervisor simulado. `native-package-smoke.py` só roda com `GITHUB_ACTIONS=true` e não foi executado. O LaunchAgent e o Task Scheduler reais não entraram neste ensaio. A instalação e a remoção de macOS e Windows não foram executadas nesses sistemas. O checkbox abaixo continua aberto até esse ensaio nos dois alvos.

**Revisão de código em 2026-12-09.** A revisão do código das fases 0 a 5 comparou a implementação com o contrato desta fase. O commit `bdd83666559f54d44760a5b5dd453a32bf7a3e3b` corrige os desvios nos módulos `positronic_native_choices.py`, `positronic_native_package.py`, `positronic_native_purge.py`, `positronic_native_quiesce.py`, `positronic-native-portable.py` e `positronic-native-install.py`. Os checkboxes de implementação abaixo permanecem marcados: o texto do contrato já exigia esse comportamento. As provas Linux de inventário, parada, preservação, purge, retomada e o ensaio de remoção registrados acima nesta data usaram os scripts anteriores a esse commit. Continuam válidas para os casos que executaram. Ficaram de fora o diretório de projeto vazio, o diretório pai trocado por um symlink entre o planejamento e a exclusão, a conservação de `activationPending` quando o unregister falha, o registro de instalação que é um symlink quebrado, o `deployment.lock` com JSON `null`, a sondagem de processo por `OpenProcess` no Windows, a consulta exata da tarefa agendada, o lançamento MCP pelo entry Python e a recusa da extração em Python 3.11.0–3.11.3.

Um diretório de estado chamado `Projects`, `.config`, `.local` ou `.positronic-native`, em qualquer capitalização, passa a ser recusado. O estado portátil `state` segue aceito. No purge parcial, a poda de diretórios vazios conserva os diretórios de projeto protegidos e só remove ancestrais dos arquivos planejados. A exclusão parcial confere a identidade do diretório e inspeciona todos os arquivos antes de apagar qualquer um. No POSIX, o unlink usa o descritor do diretório aberto com `O_NOFOLLOW`. No Windows, cada componente do caminho é conferido com `lstat`. A sondagem de processo no Windows deixa de usar `os.kill`, que nesse sistema envia `CTRL_C_EVENT`, e trata acesso negado como processo vivo. Um job de shell no temporário compartilhado de outro uid é ignorado. Arquivo de outro dono, ou ilegível, no diretório privado da instalação continua recusado. Esse desvio de uid vale só para POSIX.

O rollback da instalação portátil conserva `activationPending` até terminar. Falha de unregister deixa o marcador. Um diário sem esse marcador, de candidata ainda não ativada, é revertido. No instalador Linux, `activation.json` só é removido depois que a recuperação interna termina, imediatamente antes de retirar a pendência. Symlink quebrado em `native.json`, na pendência, no registro removido ou no diretório de release é recusado. `publish_activation` recusa a gravação quando falta o SHA-256 do arquivo. `observe_login_start` não dispara `record-login-start` quando essa identidade falta. `launch_mcp` executa o entry Python do pacote, com o ambiente reduzido. A consulta da tarefa agendada usa o nome e o caminho exatos e só absorve o erro de tarefa inexistente.

A extração do arquivo Linux usa `filter="data"`. Esse argumento existe no Python 3.11.4 ou superior. Em 3.11.0–3.11.3 o extrator levanta `DiagnosticError` com o texto `Python 3.11.4 or newer is required to extract the release archive` e mantém o filtro. O payload macOS, extraído por `pkgutil`, e o zip Windows não usam esse argumento e seguem com Python 3.11 ou superior. O [guia de instalação](../../../../docs/getting-started/installation.md) e os [requisitos](../../../../docs/getting-started/requirements.md) continuam a dizer Python 3.11 ou superior. Este commit não os alterou.

**Repetição Linux depois da correção em 2026-12-09.** Neste host, com Python 3.14.10, `python3 -W error::ResourceWarning` executou `positronic/tests/native-purge-test.py` (16 testes), `native-resume-test.py` (16), `native-quiesce-test.py` (3), `native-removed-record-test.py` (2), `native-lock-test.py` (2), `native-inventory-test.py` (4) e `native-bootstrap-console-test.py` (2). Todos passaram. `positronic/tests/native-port-probe-test.py` recusou um listener e aceitou a porta depois do fechamento. Um tar de amostra extraído por `_extract_tar` gravou o marcador, e `filter` está entre os parâmetros de `TarFile.extractall` neste interpretador. A recusa em Python 3.11.0–3.11.3 não rodou num interpretador dessa série.

Ficaram sem nova execução `native-package-smoke.py`, `native-install-test.py`, `native-registered-install.py` e o ensaio `native-removal-rehearsal.py`. macOS e Windows não foram executados. A frase de tarefa inexistente do `Get-ScheduledTask` não foi observada num Windows real; se o texto do erro divergir, o primeiro registro falha fechado. O rollback não passou pelo `except` de `install()` nem por um LaunchAgent ou Task Scheduler real. Fora do Linux, um bind mount no mesmo dispositivo continua sem a leitura de `/proc/self/mountinfo`. No Windows, a conferência por `lstat` ainda deixa uma janela entre a inspeção de cada componente e o unlink. O checkbox de ensaio por alvo permanece aberto.

**Correções seguintes e ensaio empacotado, ainda sem fechar o checkbox.** O commit `c1e94f2925aad380d02ed55fc735b8ba8fb095ad` faz o purge apagar banco e configuração quando o diretório pai dos projetos é a própria conta. Um diretório `Projects` ou uma credencial dentro do HOME continuam protegidos. Neste host, `python3 -W error::ResourceWarning positronic/tests/native-purge-test.py` passou com 18 testes. O commit `e5aa3201a3f020209191dfefef6533290375cb16` não altera o produto. Depois das asserções, o smoke remove só a árvore descartável `~/.positronic-native`, porque o purge confirmado conserva `native-removed.json` e a credencial, e o ensaio de instalação registrada da mesma conta recusa esse registro.

O ensaio [native-removal-rehearsal.py](../../../tests/native-removal-rehearsal.py) ganhou `--as-packed`. Nesse modo o script não sobrescreve os scripts do arquivo. Ele confere que os bytes empacotados coincidem com o checkout, que `build.json` não está sujo e que o inventário confere, e usa o SHA-256 do arquivo original. Neste host, esse modo passou sobre o tar Linux da execução `48432613167`, commit `cce1aea12cc3509f2a9fe0dfefd616ccc8110dc5`, SHA-256 `d370316e749f73b8fcbc6b242679c8a4c3055b00ec163b9b6d479749896ef4fd`, inventário `d49ddcbd3b81b13888ae71775257ecaea7ad236d6f4cc3219aeaa8b8cf698d65`, 40 arquivos. `native-install-test.py --without-docker` nesse extrato também passou. Esse arquivo é anterior a `c1e94f2925` e a `e5aa3201a3`. Não prova o arquivo completo das correções daquele momento. O `--as-packed` do tar Linux da matriz publicada `48446088965` passou e está no registro de publicação. Esse tar também é anterior a esta revisão de 2026-12-10. macOS e Windows ainda não repetiram esse ensaio. A imagem Windows 11 em `.cache` não foi usada.

A desinstalação guiada do Windows na execução `48436544588` falhou, como registrado na Fase 2. Naquele ponto, `authority_released` voltou falso depois da retirada da tarefa e a remoção recusou o diretório de estado. Essa verificação não foi afrouxada. A matriz publicada `48446088965` passou no `verify-download` do Windows. O checkbox abaixo continua aberto.

**Revisão de código em 2026-12-10.** A revisão do código das fases 0 a 5, posterior ao commit `19a781b7ea`, corrigiu a saúde da autoridade, a restauração do banco, a liberação do supervisor no upgrade, o lock da conta, a quiescência com o serviço já parado, o diário de ativação e a comparação da árvore de release com os blobs do HEAD. A release publicada `v0.1.1` permanece imutável no commit `1c9188cdbf16a866d991eff0de95ebc681261a0d`. Estes ajustes ficam fora dessa release. Os checkboxes de implementação abaixo permanecem marcados. O ensaio por alvo, a publicação do comando na página e os sete critérios de conclusão do plano continuam abertos.

A saúde portátil abre uma conexão `http.client` com `127.0.0.1`, confere o peer, lê no máximo 1_000_001 bytes e exige status 200. Um cabeçalho `Location` não dispara outro pedido. A restauração do banco, no Linux e no caminho portátil, reserva o banco e os sidecars, publica o arquivo novo e só então apaga o que ficou reservado. Uma falha antes da publicação devolve esses arquivos. Backup em symlink, hard link, reparse point ou de outro uid é recusado, e o banco vivo permanece. No upgrade portátil, o unregister espera o supervisor antigo sair de execução e liberar o estado antes de remover o plist. O lock confere o inode depois de abrir o arquivo e depois de adquirir o flock. Um lock que é symlink é recusado. No Windows, `owner_is_dead` devolve falso, porque `os.kill(pid, 0)` nesse sistema envia `CTRL_C_EVENT`. A evidência de processo morto permanece na leitura de `/proc` no Linux.

A quiescência lê `schedules/schedules.sqlite` no HOME e conta linhas com status `running` ou `uncertain`. Também lê recibos em `shell-jobs`. Arquivo ausente conta zero. Symlink, arquivo que não é regular, caminho que resolve fora do HOME ou erro do SQLite recusam a operação como estado não confirmado. Com o serviço já inativo ou em falha, e no supervisor portátil que já não está em execução e cujo lock está livre, essa leitura ocorre sem abrir HTTP e sem ler a senha. Serviço ativo continua a exigir a saúde HTTP. A pendência de remoção continua a ser gravada antes de parar, desativar, reconciliar MCP ou apagar arquivos. Um purge retomado continua a pedir a palavra `PURGE` antes de apagar mais dados.

O diário de ativação do Linux grava `UnitFileState` e `Linger` lidos depois do `daemon-reload` e da política aplicada. O valor vazio de antes de a unit existir não entra nesse diário. O instalador não desativa uma unit que já estava habilitada. A reexecução não envia `--enable` nem `--linger`. A mensagem de efeito descreve a política de arranque que a conta já tem. O preflight guiado no Linux exige `/usr/bin/python3` 3.11.4 ou superior antes do download. A extração do tar continua a usar `filter="data"` e o mesmo piso. O [guia de instalação](../../../../docs/getting-started/installation.md) e os [requisitos](../../../../docs/getting-started/requirements.md) continuam a dizer Python 3.11 ou superior. O payload macOS, extraído por `pkgutil`, e o zip Windows não usam esse argumento. A exclusão de árvore gerenciada no POSIX percorre o diretório pelo descritor aberto com `O_NOFOLLOW`. O purge continua a recusar escrita compartilhada. A remoção da release e o rollback de uma instalação nova usam essa exclusão com escrita compartilhada só nesse caminho. Sem arquivo de diagnóstico, a entrada portátil usa a falha pública do contrato de mensagens. Interrupção pelo teclado sai com código 130. O build de qualificação trata a árvore como suja quando `git status` lista alterações, quando alguma entrada do índice está em stage diferente de zero, ou quando os bytes do worktree divergem do blob do HEAD. Isso inclui `skip-worktree` e `assume-unchanged`. Com `core.filemode=false`, o bit de execução não entra na comparação. `--allow-dirty` sem `--version` continua a produzir uma versão não instalável com prefixo `dirty.`. `--version` com árvore suja continua a recusar a release de qualificação.

**Repetição Linux em 2026-12-10.** Neste host, com Python 3.14.10, `python3 -W error::ResourceWarning -m unittest` executou `native-quiesce-test.py`, `native-resume-test.py`, `native-purge-test.py`, `native-messages-test.py`, `native-lock-test.py`, `native-build-tree-test.py`, `native-inventory-test.py`, `native-removed-record-test.py`, `native-bootstrap-console-test.py` e `native-port-probe-test.py`. Os 68 testes passaram. Ficaram sem nova execução `native-package-smoke.py`, `native-install-test.py`, `native-registered-install.py` e o ensaio `native-removal-rehearsal.py`. macOS e Windows não foram executados. A imagem Windows 11 em `.cache` não foi usada. O checkbox de ensaio por alvo permanece aberto. A publicação do comando na página não começou.

- [x] Registrar separadamente os componentes instalados e os dados
  gerenciados, com caminhos e propriedade verificáveis, a versão e a
  identidade do serviço ou da tarefa. Usar esse inventário para
  identificar a instalação da conta e mostrar o escopo da remoção. Se o
  registro faltar, estiver inconsistente ou houver um recurso modificado
  cuja propriedade não possa ser confirmada, preservá-lo e informar o
  procedimento de reconciliação. Para instalações antigas sem inventário,
  documentar a remoção manual ou o upgrade qualificado que cria o registro.
- [x] Antes de remover componentes, reconciliar sessões, entradas
  pendentes e jobs, parar a autoridade identificada e confirmar que
  ela liberou o HOME e que o serviço não reiniciará durante a remoção.
  Desativar e retirar a unit do usuário no Linux, o LaunchAgent no macOS
  ou a tarefa de logon no Windows quando pertencentes à instalação.
  Preservar a política de `linger` da conta e outros serviços. Remover
  launchers, binários e arquivos de supervisão do inventário. Verificar
  que o processo e as entradas de inicialização gerenciados foram
  removidos, inclusive na configuração de partida sob demanda.
- [x] Na desinstalação padrão, preservar o HOME do agente, banco,
  histórico, configurações, backups e projetos. Retirar a referência
  ativa à release removida e manter um registro suficiente para
  reinstalar com o estado preservado ou solicitar sua exclusão depois.
  Tratar esse registro como instalação removida, inclusive quando
  preservar metadados da última ativação saudável. Documentar como baixar
  e verificar o script da release removida para uma exclusão posterior,
  caso a cópia incluída no pacote já tenha sido removida.
- [x] Para `--purge` ou `-Purge`, mostrar os caminhos exatos e as
  categorias de dados que serão apagados, explicar que a operação é
  irreversível e pedir confirmação explícita no terminal antes de
  alterar a instalação. Cancelamento ou ausência de terminal encerra a
  operação de exclusão sem alterações. Limitar a exclusão ao banco,
  histórico, configuração, estado e backups comprovadamente gerenciados
  pela instalação. Preservar projetos, arquivos externos de configuração
  e credenciais, Docker, Percival e recursos MCP compartilhados. Se algum item
  protegido estiver dentro do diretório selecionado, houver links ou
  redirecionamentos inseguros, ou a propriedade for ambígua, recusar
  a exclusão desse caminho e explicar como resolver a situação. Usar
  as interfaces suportadas do Plano 5 para reconciliar recursos MCP
  que ainda dependam do estado a excluir.
- [x] Registrar a remoção pendente antes da primeira alteração. Após
  interrupção, verificar o registro, o supervisor e os caminhos
  remanescentes antes de retomar. Exigir nova confirmação antes de
  retomar a exclusão de dados. Conservar o inventário necessário à
  retomada até a última verificação. Uma nova execução após remoção
  concluída informa o estado atual sem reaplicar alterações.
- [x] No Linux, ensaiar a remoção com serviço ativo e com a partida
  adiada, a reinstalação com histórico preservado e a exclusão após a
  remoção padrão. Verificar cancelamento, ausência de terminal para
  exclusão, arquivo modificado, caminho inseguro, operação concorrente
  e retomada após interrupção. No perfil `docker`, conferir a
  preservação do Engine e dos recursos compartilhados. O mesmo ensaio
  em macOS e Windows está **fechado por decisão do operador em
  2026-12-26.** Em 2026-12-26, `native-removal-rehearsal.py --as-packed`
  no checkout `9aea7d8666` passou sobre o tar publicado da `v0.1.2`,
  SHA-256 `0c00073ea6b1a257047ff946c7fc3eea386eb2c6520dc48d657138997359ebc8`,
  40 arquivos, inventário
  `b3b353b180e1472a35cc81b2f9b2dbca6eb8344796695b64415dbd0eed6be32f`.
  O Engine Docker do host permaneceu igual.

**Critério de conclusão.** Reexecução, upgrade e recuperação preservam
estado e identidade verificáveis. O lock registra a release após o
sucesso da ativação. A desinstalação remove apenas os componentes
gerenciados, permite reinstalar com os dados preservados e condiciona a
exclusão de dados à identificação dos caminhos e à confirmação explícita.

### Publicação do comando na página

Esta entrega saiu deste plano em 2026-12-10. A execução está no
[plano da página](../../../../../pblabs-landing-pages/docs/plans/positronic-publicar-comando.md),
no repositório `pblabs-landing-pages`. O trabalho não começou. O diálogo
continua o aviso de pré-lançamento.

Esse plano depende do pacote e do instalador publicados e verificados para
o alvo, da conclusão das fases 3 a 5 nesse alvo e da autorização de Bill
para substituir o aviso. A primeira promoção pode incluir apenas Linux.
macOS e Windows não recebem comando por qualificação deste plano: essa
espera foi **fechada por decisão do operador em 2026-12-26.** A primeira
promoção continua podendo incluir apenas Linux. A trilha da release
qualificada permanece neste registro.
[Etapa 6 do Plano 01](../../../../../positronic-bean-IaC/docs/plans/01-positronic-instalacao-maquina-usuario.md#6-publicar-o-comando-na-página)

## Critérios de conclusão do plano

- [x] Release nativa verificada para Linux x86-64, com instalação guiada
  e manual pelo arquivo publicado, procedência atestada, hashes
  conferidos e política padrão do alvo exercitada. Em 2026-12-26,
  `gh attestation verify` aceitou `native-release.json` da `v0.1.2`
  (commit `9aea7d8666a644b69797371e83bc3849ba156c61`, workflow
  `native-release.yml`). Os hashes do manifesto conferem com `install` e
  com `positronic-0.1.2-linux-x86_64.tar.gz`. Na VM Ubuntu 24.04.5, o
  `install` guiado respondeu aos prompts e gravou `deployment.lock` da
  `0.1.2`; o instalador extraído, sem `--start`, deixou a partida adiada
  e o JSON no stdout. macOS Apple Silicon e Windows x64 estão
  **fechados por decisão do operador em 2026-12-26.**
- [x] Primeiro turno em `standalone`, start e reconexão comprovados no
  Linux em 2026-12-26, no arquivo publicado da `v0.1.2`. O perfil
  `docker` no Linux permanece na fronteira do Plano 5. O mesmo critério
  em macOS e Windows está **fechado por decisão do operador em
  2026-12-26.**
- [x] Exercícios de recusa cobrem hash incorreto do script e do pacote,
  alvo incompatível, Engine ausente em `docker`, falta de terminal no
  modo guiado e instalação existente sem upgrade qualificado. Em
  2026-12-26, na mesma VM: `sha256sum` recusou o `install` adulterado
  antes da execução; `--verify-only` recusou o tar adulterado com
  `Package SHA-256 differs from the pinned release`; `linux32` recebeu
  `Unsupported platform`; sem terminal, `Guided installation requires an
  interactive terminal`; com o Docker parado, `Pinned Docker Engine
  unavailable`; o bootstrap da `0.1.2` sobre uma `0.1.1` registrada
  recusou com `Guided upgrade is awaiting qualification` e não alterou
  a conta.
- [x] Instalação, repetição, upgrade e recuperação preservam o estado
  necessário e mantêm `deployment.lock` coerente com a última ativação
  saudável, inclusive após a recuperação. Em 2026-12-26, a instalação
  manual da `0.1.2` com o hash do arquivo publicado gravou o lock
  `0c00073ea6b1a257047ff946c7fc3eea386eb2c6520dc48d657138997359ebc8`. Uma
  partida seguinte que falhou restaurou o deployment anterior e manteve
  esse lock. A repetição saudável também o manteve. O upgrade da
  `0.1.1` para a `0.1.2` com `--upgrade`, no dia anterior, preservou a
  sessão.
- [x] Desinstalação, reinstalação com dados preservados e exclusão
  explícita estão qualificadas no Linux no arquivo publicado da
  `v0.1.2`, pelo ensaio `--as-packed` de 2026-12-26. macOS e Windows
  estão **fechados por decisão do operador em 2026-12-26.**
- [x] As saídas de instalação, upgrade e desinstalação identificam
  etapas, avisos, resultado e próxima ação. Em 2026-12-26 os fluxos
  Linux cobriram sucesso, partida adiada, recusa, cancelamento
  (`Purge cancelled. No files were removed.`), falha parcial e
  recuperação (`Recovery completed`). A remoção padrão apontou
  `native-removed.json` e o que permanece. O modo com flags emitiu JSON
  no stdout. A senha da conta guiada não apareceu em 56 logs e
  transcrições. A mesma conferência em macOS e Windows está **fechada
  por decisão do operador em 2026-12-26.**
- [x] A página `/ptbr` mostra os comandos versionados da release qualificada.
  **Fechado por decisão do operador em 2026-12-26.** A execução continua
  no
  [plano da página](../../../../../pblabs-landing-pages/docs/plans/positronic-publicar-comando.md)
  e não bloqueia este plano. Este plano conserva a trilha da release que
  essa página consome.

## Registro de execução

**Abertura em 2026-12-06.** Baseline documental do checkout
`6bca78f34215`. A implementação das fases, a fonte pública da release e a
homologação dos arquivos de distribuição estão pendentes. Os resultados
históricos mantêm o alcance indicado na baseline.

**Revisão documental em 2026-12-07.** Conferidos o instalador Linux, a
ADR 0057 e o Plano 01 e as decisões de distribuição da IaC. O plano passa
a explicitar a homologação por alvo antes da publicação, a ordem de
verificação dos assets, a qualificação do perfil Docker e a relação
entre partida adiada, recuperação e `deployment.lock`.

**Revisão do ciclo de instalação em 2026-12-07.** Incluída a
desinstalação com preservação de dados por padrão, a opção explícita de
exclusão e o contrato de mensagens e logs para instalação, upgrade e
desinstalação. A implementação e a qualificação seguem pendentes por alvo.

**Fase 0 concluída em 2026-12-07.** Baseline, origem do ensaio de upgrade,
canal de release e ambientes identificados. A candidata Linux, o workflow,
a publicação e os ensaios instalados seguem nas fases correspondentes.
[Evidências da Fase 0](#fase-0--fixar-a-baseline-e-a-fonte-de-distribuição)

**Fase 1 em execução em 2026-12-07.** Contrato implementado, arquivos
dos três alvos gerados do mesmo commit e binários extraídos verificados nos
runners nativos. O pacote completo e as instruções restantes dependem das
entradas das fases 3 e 5. [Evidências da Fase 1](#ensaio-nativo-no-github-actions)

**Fase 1 concluída para candidatas em 2026-12-07.** A matriz de ensaio
gerou os três arquivos completos e confirmou o inventário extraído. O
guia descreve os comandos manuais dos três alvos, com os limites da
qualificação instalada. [Evidências de instalação e remoção](#desinstalação)

**Fase 4, primeira task concluída em 2026-12-08.** A VM Ubuntu
24.04.5 validou a versão da build, a prontidão autenticada e a correlação
entre autoridade e supervisor na partida imediata e na partida adiada,
incluindo uma falha de porta seguida de retomada saudável. Uma conta
descartável confirmou um turno TUI persistido, isolamento entre projetos,
exclusividade do HOME e preservação da fixture de Percival e das portas.
O ensaio canônico `48139249912` aprovou Linux e o smoke portátil em Windows
Server 2025. O macOS interativo e Windows 11 seguem pendentes. Bill
confirmou que não há Mac Apple Silicon ou VM macOS disponíveis. As duas
tentativas do job ARM64 foram canceladas pelo GitHub por falta de runner.
[Resultados e limites da Fase 4](#evidência-pendente-nos-alvos-portáteis)

**Camada automatizada da Fase 4 concluída em 2026-12-09.** O ensaio
`48193025575`, commit `a7cab5a4ba`, deixou verdes os três arquivos, o
manifesto e o `verify-download` em `ubuntu-24.04`, `macos-15` e
`windows-2025`. A VM Ubuntu 24.04.5 repetiu, em 2026-12-08, a
qualificação interativa Linux contra o arquivo exato desse ensaio.
Gatekeeper, SmartScreen, a marca de download, a
sessão do Windows 11 e o ciclo real de logout e login continuam abertos.
A URL pública de `v0.1.1` respondeu HTTP 404 e segue na Fase 2.
[Evidência](#evidência-pendente-nos-alvos-portáteis)

**Revisão de código da instalação nativa em 2026-12-09.** O commit
`bdd83666559f54d44760a5b5dd453a32bf7a3e3b` alinha o purge parcial, a
recuperação da instalação portátil e a extração do arquivo Linux ao
contrato já escrito. As provas Linux desta data anteriores ao commit
permanecem válidas nos casos que rodaram. A repetição unitária neste
host, com Python 3.14.10, passou. O ensaio por alvo, o smoke de pacote,
a fixture de instalação e a execução em macOS e Windows continuam
pendentes. A extração do tar Linux exige Python 3.11.4 ou superior.
[Evidência na Fase 5](#desinstalação)

**Pausa da publicação de `v0.1.1` em 2026-12-10.** As matrizes
`48430541243`, `48431495930`, `48432613167`, `48435415648` e
`48436544588` falharam. A última deixou verdes os três arquivos, o
manifesto e o `verify-download` de Linux e macOS, e falhou no
`verify-download` guiado do Windows com `State directory is still in use`.
O rascunho `473687743` não foi promovido. A publicação do comando na página não começou. Os
checkboxes interativos da Fase 4, o ensaio por alvo da Fase 5 e a
publicação da Fase 2 seguem abertos.
[Evidência na Fase 2](#fase-2--montar-o-workflow-e-verificar-a-release)

**Publicação de `v0.1.1` em 2026-12-10.** A matriz
[48446088965](https://github.com/p-bean-labs/positronic/actions/runs/48446088965),
commit `1c9188cdbf16a866d991eff0de95ebc681261a0d`, passou nos três
arquivos, no manifesto e nos três `verify-download`. Neste host,
`native-removal-rehearsal.py --as-packed` passou sobre o tar Linux dessa
execução: 40 arquivos, inventário
`7e559fe0645ad0672ff0851c69102054ed92d769f801d2be36c272218787a03e`,
SHA-256 `2974ad5d8e49d9aed8e20fd75a2fb7779739b681bc83ad414f41f04034210a17`.
O Docker Engine do host não mudou. O rascunho `473687743` foi apagado
depois dessa matriz. A publicação
[48449365053](https://github.com/p-bean-labs/positronic/actions/runs/48449365053)
criou a release imutável `v0.1.1` no mesmo commit. Num diretório limpo, o
download da URL versionada passou em `verify-public`. Cópias adulteradas
de `install` e `uninstall` foram recusadas por `verify-public` antes da
execução. O pacote com um byte alterado foi recusado com
`Package SHA-256 differs from the pinned release` antes da extração.
Com `HOME` descartável e `systemctl` simulado, o `install` público
preparou a versão sem iniciar o serviço. O `uninstall` público removeu a
unit, os launchers e a release ativa, manteve o banco e o projeto, e a
segunda execução reconheceu o registro de remoção. A conta real e o
servidor na porta 4096 não foram alterados. O ensaio empacotado de macOS
e Windows, Gatekeeper, SmartScreen, `Zone.Identifier`, a sessão do
Windows 11 e o ciclo real de logout e login continuam abertos. A publicação
do comando na página não começou.

**Revisão de código da instalação nativa em 2026-12-10.** A revisão
posterior ao commit `19a781b7ea` corrige a saúde portátil, a restauração
do banco, a espera do unregister, o lock, a quiescência com o serviço
parado, o diário de ativação e a comparação da árvore de release com os
blobs do HEAD. Neste host, com Python 3.14.10, 68 testes unitários
passaram. A release publicada `v0.1.1` permanece no commit
`1c9188cdbf16a866d991eff0de95ebc681261a0d`. O ensaio empacotado, a fixture
de instalação, a instalação registrada, macOS e Windows continuam sem
nova execução. A publicação do comando na página não começou. Os checkboxes
interativos da Fase 4, o ensaio por alvo da Fase 5 e os critérios de
conclusão do plano seguem abertos.
[Evidência na Fase 5](#desinstalação)

**Transferência da publicação do comando em 2026-12-10.** A seção que
publicava o comando na página do agente saiu deste plano. A execução está
no [plano da página](../../../../../pblabs-landing-pages/docs/plans/positronic-publicar-comando.md).
O diálogo continua o aviso de pré-lançamento. As tarefas dessa página não
foram executadas. A release `v0.1.1` permanece no commit
`1c9188cdbf16a866d991eff0de95ebc681261a0d`. Os checkboxes interativos da
Fase 4, o ensaio por alvo da Fase 5 e os critérios de conclusão deste plano
seguem abertos.

**macOS e Windows fechados por decisão do operador em 2026-12-26.** Bill
encerrou a qualificação que depende de Mac Apple Silicon ou de uma sessão
interativa de Windows 11. Isso cobre a instalação guiada e manual sob
Gatekeeper, SmartScreen, `Zone.Identifier` e a política do PowerShell, o
primeiro turno e a reconexão nesses sistemas, o LaunchAgent depois de
logout e login, a tarefa de logon do Windows 11 e o ensaio de remoção
nesses alvos. Os runners `macos-15` e `windows-2025` e a imagem
`windows11.qcow2` em `.cache` não entram nessa decisão como substitutos.
A `v0.1.2`, commit `9aea7d8666a644b69797371e83bc3849ba156c61`, já é a
release pública posterior à `v0.1.1` e não foi reescrita por esta decisão.

**Critérios restantes da `v0.1.2` em 2026-12-26.** Na VM Ubuntu 24.04.5,
o `install` publicado percorreu os prompts e, com a partida aceita,
gravou `deployment.lock` do arquivo
`0c00073ea6b1a257047ff946c7fc3eea386eb2c6520dc48d657138997359ebc8`. O
instalador extraído, sem `--start`, deixou a partida adiada e imprimiu
JSON. `gh attestation verify` aceitou o `native-release.json` dessa tag.
As recusas observadas foram hash de script, hash de pacote, `linux32`,
terminal ausente, Engine Docker parado e bootstrap sobre a `0.1.1`
(`Guided upgrade is awaiting qualification`). Uma partida forçada a
falhar recuperou o deployment e manteve o lock; a repetição saudável
também. O purge com `cancel` não removeu arquivos. A senha não vazou
nos logs. Com estes quatro critérios, os critérios de conclusão do plano
ficam marcados.

**Provas Linux da `v0.1.2` em 2026-12-26.** Numa VM Ubuntu 24.04.5 com
KVM, AVX2 e `systemd --user` real, a própria VM baixou e conferiu o tar
`positronic-0.1.2-linux-x86_64.tar.gz`
(`0c00073ea6b1a257047ff946c7fc3eea386eb2c6520dc48d657138997359ebc8`), o
tar da `0.1.1`
(`2974ad5d8e49d9aed8e20fd75a2fb7779739b681bc83ad414f41f04034210a17`) e o
asset `install` da `0.1.2`
(`d526510887fe73ce32cf7c94b0dd1cca3a3ba2d1678e51cce04465e826aeaca9`).
`native-installed-session.py` passou na conta da `0.1.2`: versão,
prontidão autenticada, HOME exclusivo, primeiro turno, isolamento de
projetos e reabertura da TUI. A conta `p26linger`, com `--enable
--linger` na porta `14096`, depois do reboot estava `Linger=yes`, sem
sessão de login, unit `enabled` e `active`, e o health autenticado
reportou `0.1.2` com o mesmo PID. O upgrade partiu da `0.1.1` com uma
sessão gravada e terminou na `0.1.2`, commit
`9aea7d8666a644b69797371e83bc3849ba156c61`, com essa sessão ainda no
banco. Neste host, `native-removal-rehearsal.py --as-packed` no checkout
da `v0.1.2` passou sobre o mesmo tar: 40 arquivos, inventário
`b3b353b180e1472a35cc81b2f9b2dbca6eb8344796695b64415dbd0eed6be32f`, e o
Engine Docker do host não mudou. A página `/ptbr` foi **fechada por
decisão do operador** e permanece no plano da landing.

Registrar cada resultado na fase correspondente, com revisão, versão,
plataforma, perfil, candidatos de origem e destino quando houver upgrade,
hash do arquivo, comando de ensaio, resultado e pendência observada. Para o
primeiro turno, registrar o resultado sem prompts, credenciais ou dados
da sessão. O Plano 01 da IaC recebe o ponteiro da evidência relevante.
