# Tarefa recorrente — Publicar uma release nativa

**Modelo de execução.** Rodar uma vez para cada versão pública nova. O
[Plano 26](../closed/26-POSITRONIC_NATIVE_INSTALLATION_EXECUTION_PLAN.md) construiu
o instalador, a matriz e o contrato. Esta tarefa repete, no commit
escolhido, a matriz, a qualificação, a publicação imutável e a
documentação. Não reimplementa o instalador e não reescreve uma release
já publicada.

A página do produto continua no
[plano da landing](../../../../../pblabs-landing-pages/docs/plans/positronic-publicar-comando.md).
Esta tarefa não o inicia.

## O que permanece entre versões

Estas regras já estão no Plano 26 e no workflow. Uma versão nova as
reaplica. Mudar uma delas é trabalho de produto, num commit anterior à
seleção desta tarefa.

- O repositório canônico é `p-bean-labs/positronic`. A matriz é
  [native-release.yml](../../../../.github/workflows/native-release.yml),
  disparada em `refs/heads/main`. A publicação é
  [native-publish.yml](../../../../.github/workflows/native-publish.yml),
  no environment `native-release`. A tag de confiança é `v<versão>`.
  Não há tag `latest` nem URL flutuante.
- Os três alvos saem do mesmo commit: Linux x86-64 com glibc e AVX2,
  macOS Apple Silicon e Windows x64. Ampliar ou reduzir o conjunto
  publicado usa outra versão e preserva os assets das versões anteriores.
- A procedência pública é a atestação do workflow canônico, o manifesto
  SHA-256 e a release imutável. Certificado de plataforma, notarização
  do PKG e Authenticode não são requisitos. Gatekeeper, SmartScreen e a
  política do PowerShell continuam valendo na máquina de quem instala.
  A variável `NATIVE_RELEASE_IMMUTABILITY_CONFIRMED` permanece `true`.
- Cada release publica oito assets: `install`, `install.ps1`,
  `uninstall`, `uninstall.ps1`, `native-release.json` e os três arquivos
  `positronic-<versão>-linux-x86_64.tar.gz`,
  `positronic-<versão>-macos-arm64.pkg` e
  `positronic-<versão>-windows-x64.zip`.
- O comando público baixa o asset da tag, confere o SHA-256 e só então
  executa. Não usar `curl | sh`. O `install` na raiz do repositório é o
  instalador upstream do OpenCode. Os scripts do Positronic são os assets
  da tag. No PowerShell, `Get-FileHash` compara o digest em maiúsculas.
- Instalação nova: perfil `standalone`, porta de loopback 4096, HOME da
  conta como pai de `Projects/`. Início no login e, no Linux, lingering
  são escolhas separadas. `standalone` não sobe Docker.
- A remoção preserva o HOME do agente, o banco, o histórico, a
  configuração, os backups e os projetos. Apagar esse estado usa o
  `uninstall` da mesma tag e a palavra exata `PURGE`.
- As mensagens seguem
  [positronic_native_diagnostics.py](../../../scripts/positronic_native_diagnostics.py):
  rótulo `[Install|Upgrade|Uninstall] [etapa] STATUS`, com `OK`,
  `WARNING` e `ERROR`. A apresentação compacta pode usar cor em um
  terminal POSIX compatível, respeitando `NO_COLOR`.
- `positronic/docs` está no `.gitignore`. Um plano já rastreado entra no
  stage pelo caminho do arquivo. Um arquivo novo sob esse diretório entra
  com `git add -f`. As notas em `docs/reference/release/` ficam fora
  desse ignore.

## Baseline histórica da 0.1.1

A [v0.1.1](https://github.com/p-bean-labs/positronic/releases/tag/v0.1.1)
foi a release anterior à 0.1.2. Tag imutável, commit
`1c9188cdbf16a866d991eff0de95ebc681261a0d`, matriz
[48446088965](https://github.com/p-bean-labs/positronic/actions/runs/48446088965),
publicação
[48449365053](https://github.com/p-bean-labs/positronic/actions/runs/48449365053).
Commits posteriores, inclusive a revisão `2dbffd245b`, estão fora dessa
release. O rascunho `473687743` foi apagado e não volta.

No commit `1c9188cd`, a matriz faz o seguinte:

| Job | Linux `ubuntu-24.04` | macOS `macos-15` | Windows `windows-2025` |
| --- | --- | --- | --- |
| Arquivo | Build, pacote `--require-complete` e smoke de identidade: versão, commit, inventário, bibliotecas e `positronic --version`. O ciclo instalado não entra nesse job. | O mesmo smoke e, em seguida, o ciclo instalado sem o bootstrap guiado, mais `native-registered-install.py`. | O mesmo que o macOS, no Windows Server 2025. |
| `verify-download` | Atestação, hashes e `--verify-only` de `install` e `uninstall`. | O mesmo e o ciclo guiado de `native-package-smoke.py --distribution`: instalação, prontidão, sessão, parada, reinstalação, remoção e purge. | O mesmo ciclo guiado, com a recusa sob `ExecutionPolicy Restricted`. |

A remoção empacotada do tar publicado passou no host Linux com
`native-removal-rehearsal.py --as-packed`. A sessão guiada com partida
adiada, início no login e primeiro turno da TUI existe para o commit
`a7cab5a4ba` numa VM Ubuntu 24.04.5. Ela não qualifica os bytes da
`v0.1.1`. Gatekeeper, download pelo navegador e LaunchAgent depois de
sair e entrar continuam abertos no macOS. SmartScreen,
`Zone.Identifier` e a tarefa de logon continuam abertos no Windows 11.
O pacote da Apple não tem assinatura nem notarização. O executável
Windows não tem Authenticode. Upgrade guiado entre pacotes publicados e Docker em macOS
e Windows continuam sem qualificação registrada.

A ficha da próxima versão descreve os jobs da própria execução. A coluna
do que foi exercitado não se copia da release anterior. Hashes de
rascunho e de tentativa falha também não entram na documentação.

## Quando executar

Consultar o registro abaixo e a API para identificar a última release publicada;
a baseline histórica de 0.1.1 não determina a release anterior da próxima
execução. Bill escolhe a versão `X.Y.Z` e o commit completo em `main`. A versão
ainda não tem tag publicada. O artefato da matriz vive 7 dias. A
publicação usa o artifact id dessa execução, sem recompilar.

Se o delta alterar instalação, preservação, mensagens, piso de Python ou
o verificador, esse commit precisa estar em `main` antes da seleção. Um
acerto descoberto depois da matriz troca o commit e a matriz roda de
novo. O artifact anterior não é publicado.

## Execução

### 1. Selecionar a versão

- [ ] Registrar versão, tag `v<versão>`, commit completo e o que esta
  release entrega em relação à anterior.
- [ ] Confirmar que a tag não existe e que a release anterior continua
  imutável.
- [ ] Anotar quais alvos Bill pretende anunciar. Um alvo só recebe
  instrução de instalação para um percurso já demonstrado nos bytes
  desta versão.

### 2. Ler o contrato no commit

No SHA selecionado, reler o extractor, o preflight e os dois workflows.
Registrar o piso real de Python, o modo de extração de cada alvo e se o
ciclo guiado continua fora do job Linux.

- [ ] Linux: anotar a versão mínima com que o tar deste commit extrai.
  Na 0.1.1 esse piso é 3.11.4, por `filter="data"`. macOS usa `pkgutil`.
  Windows expande um zip. O texto inicial do bootstrap pode continuar
  pedindo 3.11 ou superior. A documentação usa o piso da extração.
- [ ] Confirmar que publicação, preservação, `PURGE` e o perfil padrão
  seguem a seção de invariantes. Uma divergência volta ao trabalho de
  produto antes desta tarefa continuar.

### 3. Produzir a matriz

Disparar em `main` do repositório canônico:

```sh
gh workflow run native-release.yml --ref main -f version=X.Y.Z
```

A versão embutida não leva o prefixo `v`. Os três arquivos, o manifesto
e os três `verify-download` precisam ficar verdes na mesma tentativa.
Guardar o id da execução, a tentativa, o id do artifact
`native-release-rehearsal-<tentativa>` e o SHA-256 de cada asset no
manifesto atestado.

- [ ] Matriz verde no commit selecionado.
- [ ] Manifesto com status de release, três pacotes completos e os quatro
  scripts de ciclo de vida.
- [ ] Atestação conferida para o repositório, o workflow, `refs/heads/main`
  e o commit esperado.
- [ ] Ficha preenchida com o que cada job desta tentativa executou, lido
  no workflow desse SHA e no log. Runner `macos-15` não fecha
  Gatekeeper nem logout/login. Runner `windows-2025` é Windows Server
  2025 e não fecha Windows 11, SmartScreen nem `Zone.Identifier`.

### 4. Qualificar o que a versão anuncia

Separar a publicação da qualificação de cada percurso. Antes da promoção,
executar as provas disponíveis com os bytes da matriz e identificar os
percursos ainda abertos. A publicação autorizada pode ocorrer com esses
limites explícitos; não descrevê-los como qualificados. Depois da promoção,
conferir os assets públicos e realizar as provas que dependem da URL pública.
Uma falha ou ausência de prova deve ficar registrada com seu ambiente e não
impede os demais percursos independentes.

Preparar a conta ou VM descartável, systemd de usuário e conectividade antes
do ciclo Linux. Estimar o tempo de download pelo tamanho do asset e pela taxa
observada; ajustar o prazo total do harness ao ambiente, especialmente sob
emulação, sem confundi-lo com o timeout de inatividade do instalador. Registrar
qual prazo expirou e a última evidência observada, sem atribuir causa não
comprovada. Quando necessário, executar em etapas independentes a instalação,
a prontidão do serviço e o primeiro turno da TUI, preservando seus resultados.

Se o download direto do pacote não terminar, o bootstrap da release pode ser
exercitado com `--archive` e o pacote da matriz atestada, desde que seu
SHA-256 coincida com o digest do asset publicado. Registrar origem e digest.
Essa alternativa qualifica somente o percurso efetivamente executado; o
download direto do pacote permanece aberto até ser concluído pela URL pública.
Não substituir a verificação do script público ou dos digests dos assets.

Repetir uma prova quando o delta ou os bytes novos a atingem. Reusar
evidência antiga só quando artefato, configuração e ambiente coincidem.
Prova de outro commit não fecha o checkbox destes bytes.

- [ ] Linux, se a remoção empacotada for anunciada: repetir
  `native-removal-rehearsal.py --as-packed` no tar desta matriz.
- [ ] Linux, para cada percurso anunciado: conta descartável, arquivo
  conferido por SHA-256, partida imediata, partida adiada e início no
  login quando essa opção for anunciada. Registrar separadamente o primeiro
  turno da TUI no perfil `standalone` e o download direto do pacote público.
- [ ] macOS Apple Silicon, quando houver máquina: download pelo navegador
  com a marca preservada, Gatekeeper na política padrão, instalação
  guiada e manual, partida imediata e adiada, e LaunchAgent depois de
  sair e entrar se o início no login for anunciado.
- [ ] Windows 11 x64, quando houver sessão interativa: `Zone.Identifier`,
  SmartScreen, `Get-ExecutionPolicy -List`, instalação guiada e manual,
  partida imediata e adiada, e a tarefa de logon depois de sair e entrar
  se essa opção for anunciada. Não abrir a VM Windows 11 nem uma sessão
  macOS sem pedido explícito de Bill.
- [ ] Upgrade guiado a partir da release publicada anterior, no alvo em
  que o guia passar a descrevê-lo. Sem esse registro, o texto diz que a
  qualificação ainda não existe.
- [ ] Perfil `docker` somente no alvo cujo Engine real e a integração MCP
  tiverem prova nesta versão. `standalone` continua o padrão.
- [ ] Recusa de hash incorreto de script e de pacote quando o bootstrap
  ou o verificador tiverem mudado desde a última prova registrada.

### 5. Publicar os mesmos bytes

Bill autoriza a publicação. O workflow republica o artifact da matriz.
Não há build novo dentro de `native-publish.yml`.

```sh
gh workflow run native-publish.yml --ref main \
  -f version=X.Y.Z \
  -f commit=<sha completo> \
  -f run_id=<id da matriz> \
  -f artifact_id=<id do artifact final> \
  -f draft_only=true
```

`draft_only=true` deixa a release em rascunho depois da verificação dos
digests. A promoção repete o mesmo comando com `draft_only=false` e os
mesmos quatro identificadores. O job recusa tag apontando para outro
commit, digest divergente e publicação sem imutabilidade confirmada.

- [ ] Verificação de leitura verde antes do job com `contents: write`.
- [ ] Rascunho conferido, ou promoção direta se Bill dispensar o rascunho.
- [ ] Tag `vX.Y.Z` resolvida para o commit da matriz.
- [ ] Release imutável. A release anterior não foi editada.

### 6. Conferir o download público

Depois da promoção, ler os digests na API. O digest do rascunho não
substitui o da tag publicada.

```sh
gh api repos/p-bean-labs/positronic/releases/tags/vX.Y.Z \
  --jq '.target_commitish, (.assets[] | {name, digest})'
```

Baixar `install` num diretório temporário, conferir o SHA-256 e rodar
`--describe` ou `-Describe`. A identidade impressa precisa ser a versão,
o commit e o arquivo desta tag. O script para antes do download.

- [ ] Oito digests da API iguais aos do manifesto da matriz.
- [ ] `--describe` / `-Describe` coerente com a tag.
- [ ] Nenhum hash de rascunho ou de execução falha copiado para o guia.

### 7. Atualizar a documentação desta versão

Escrever a documentação depois dos digests públicos. Os três READMEs, o
guia, os requisitos e as notas da versão contam a mesma evidência.

| Arquivo | O que a versão nova substitui |
| --- | --- |
| `README.md` | Seção `## Install`, âncora `#install`, links de entrada. |
| `README.br.md` | Seção `## Instalar`, âncora `#instalar`. |
| `README.es.md` | Seção `## Instalar`, âncora `#instalar`. |
| `docs/getting-started/installation.md` | Comandos, tabela de assets, tabela de evidência e a frase que aponta os arquivos macOS e Windows para a tag nova. |
| `docs/getting-started/requirements.md` | Tabela do que a instalação exige e do que continua aberto nestes bytes. |
| `docs/reference/release/<versão>.md` | Notas novas. As notas da versão anterior permanecem o registro daquela tag. |
| `docs/reference/release/README.md` | Linha do índice. |

A tabela de evidência tem duas colunas de fato: o que esta execução
exerceu neste commit, e o que continua aberto. Nomear o runner e o
ambiente. Não usar a expressão "totalmente validado". Não chamar o
runner de Windows 11. Manter visíveis o estado de assinatura, o upgrade
guiado e o Docker em macOS e Windows enquanto não houver registro.

O comando documentado segue o formato da 0.1.1: `curl` para um arquivo,
`sha256sum -c` ou `shasum -a 256 -c`, depois `sh ./positronic-install`.
No Windows, `Invoke-WebRequest`, comparação em maiúsculas e
`powershell -NoProfile -File .\install.ps1`.

- [ ] Os sete arquivos acima descrevem a tag nova e os mesmos oito hashes.
- [ ] A coluna em aberto lista só o que esta execução não provou.
- [ ] O plano da página não foi iniciado.

### 8. Encerrar a ficha

- [ ] A ficha no registro abaixo está completa: ids, hashes, jobs, provas
  de host, limites e os commits da documentação.
- [ ] Checkboxes desta execução permanecem na ficha. A próxima versão
  copia o modelo em branco. Não reabrir os itens da versão anterior.

## Critério de saída

A tag imutável aponta para o commit da matriz. O download público
coincide com o manifesto. A documentação nos três idiomas e nas notas
dessa versão distingue o que os jobs e as sessões provaram do que
continua aberto. A release anterior permanece intacta. A página só muda
quando o plano da landing for executado com autorização de Bill.

## Modelo de ficha

Copiar este bloco para o registro a cada versão. Preencher durante a
execução. Apagar as linhas que não se aplicarem só depois de registrar
por que não se aplicam.

```markdown
### vX.Y.Z

- Seleção: versão X.Y.Z, commit `<sha completo>`, data, decisão de Bill.
- Matriz: run `<id>`, tentativa `<n>`, artifact `<id>`.
- Publicação: run `<id>`, rascunho sim ou não, tag resolvida para o mesmo commit.
- Python neste commit: piso do bootstrap e piso da extração Linux.
- Jobs, lidos no log: arquivo Linux, arquivo macOS, arquivo Windows, verify-download de cada alvo.
- Provas fora da matriz: comando, ambiente, origem e SHA-256 do arquivo,
  resultado por percurso e limites; separar download público, instalação,
  prontidão do serviço e primeiro turno da TUI.
- Timeouts ou interrupções: etapa, prazo do harness ou do instalador,
  última evidência observada e causa apenas quando comprovada.
- Upgrade desde a release anterior: registro ou "sem qualificação".
- Docker por alvo: registro ou "sem qualificação".
- Digests públicos: os oito nomes e SHA-256 conferidos na API.
- Documentação: commits que atualizaram READMEs, guia, requisitos e notas.
- Continua aberto: uma linha por alvo.
- Página: não iniciada.
```

## Registro de execução

A 0.1.1 é a baseline da seção acima, produzida pelo Plano 26 em 2026-12-10.

**Revisão da documentação pública da 0.1.1 em 2026-12-10.** Os três READMEs
foram reescritos com a mesma estrutura: posição do produto, linha de fatos da
release, escopo, sessão de ponta a ponta, instalação com os digests
publicados, verificação por atestação, remoção e upgrade, custo e dados,
relação com o OpenCode e desenvolvimento. As três traduções contam a mesma
evidência e as mesmas afirmações verificáveis. O diretório
`docs/reference/realease/` passou a `docs/reference/release/`, com as
referências do repositório atualizadas. O check
`positronic/scripts/positronic-docs-release-sync.py` compara versão, commit
e digests publicados com os três READMEs e roda no workflow `check`; falha
quando um digest, a tag ou o commit divergem.

Digests conferidos na API da release `v0.1.1`: `install`
`73f91d56402e7932741a79d3fbf5e4d72ce1a1ad71c9fdd6db300c9d110a459b`,
`install.ps1` `4af242654e8adc23815711b15a3f025a7516d04e2919d5b235b40da28258f1b8`,
`native-release.json` `bef51f886b1e9bfaec9bfdeb7faa235431b52f7a6844cdf6a0e0b25902fa323e`,
`uninstall` `1e9e5b9d6c65143665c8ee519235579e83e23a1ab12c38417e6f37df2e2297bf`,
`uninstall.ps1` `3e8160417d75a05d7e482d94c3a320d32a86422fd30a77592bc887af3781ff7b`,
`positronic-0.1.1-linux-x86_64.tar.gz`
`2974ad5d8e49d9aed8e20fd75a2fb7779739b681bc83ad414f41f04034210a17`,
`positronic-0.1.1-macos-arm64.pkg`
`9e2568b873953266f139029e08129718377cdd2dad4cb4fcb2b43c1ea6180cf5` e
`positronic-0.1.1-windows-x64.zip`
`6f3b91db71b482ee75bae39c3b75b5e945098056fb945d83e300989ba7f82986`.
A atestação existe para os arquivos compactados e para
`native-release.json`; `gh attestation verify native-release.json --repo
p-bean-labs/positronic` saiu com código 0 neste host. Os scripts de ciclo de
vida não são atestados. A cópia local do tar Linux baixada nesta revisão
estava truncada (67.039.356 de 96.404.195 bytes) e por isso não prova o
digest publicado; o digest vem da API da release.

Limites: o workflow `check` já falhava em `main` antes desta revisão
(`check:arch` e os shards de regressão), e o badge do README reflete esse
estado. `positronic-fork.py verify` também já falhava antes, e o catálogo
não foi regenerado: a decisão é do owner. As figuras arquiteturais geradas
para EN e ES foram descartadas por erros de texto e não são referenciadas;
`docs/assets/readme/arquitetura.webp` continua em uso. Nada foi commitado
nem publicado.

### v0.1.2

- [x] Seleção em 2026-12-10, horário de Brasília. Bill pediu a promoção da
  `0.1.2` para testar a instalação pelo GitHub em Ubuntu. A versão inclui
  as três etapas do [Plano 27](../closed/27-POSITRONIC_INSTALLATION_UX_PLAN.md).
  O commit selecionado é `9aea7d8666a644b69797371e83bc3849ba156c61`,
  confirmado em `origin/main`. A tag estava livre e a `v0.1.1` imutável.
- [x] Contrato lido nesse commit. O bootstrap exige Python 3.11. O tar
  Linux requer 3.11.4 pelo filtro `data`, macOS usa `pkgutil --expand-full`
  e Windows usa `zipfile`. O job Linux verifica a identidade e o download,
  e o ciclo guiado Linux é exercitado fora da matriz. O padrão é
  `standalone` e a remoção preserva estado até confirmação com `PURGE`.
- [x] Corrigir a validação de arquivos de link no checkout do Windows.
  As execuções `48684887787` e `48685605846` falharam antes do build
  Windows. A matriz agora fixa `core.symlinks=false` e `core.filemode=false`
  nesse alvo. A verificação exige que o arquivo de texto materializado
  pelo Git contenha exatamente os bytes do alvo registrados no blob.
  Passaram os cinco testes de checkout, inclusive a recusa de um arquivo
  alterado com `skip-worktree`. Os artefatos das duas tentativas foram descartados
  da publicação.
- [x] Identidade do artefato selecionado. Matriz
  [48685960299](https://github.com/p-bean-labs/positronic/actions/runs/48685960299),
  tentativa 1, artefato
  [16473708816](https://github.com/p-bean-labs/positronic/actions/runs/48685960299/artifacts/16473708816).
  O manifesto de release foi verificado contra a atestação do workflow
  canônico, `refs/heads/main` e o commit selecionado. O manifesto lista
  três pacotes completos e quatro scripts de ciclo de vida.
- [x] Matriz verde na mesma tentativa. Os três jobs de arquivo conferiram
  versão, commit, inventário, bibliotecas e executável. macOS 15 arm64 e
  Windows Server 2025 também rodaram os ciclos de instalação empacotada e
  registrada. Os três `verify-download` verificaram a atestação, os hashes
  e os dois scripts com o pacote correspondente. Nos dois alvos portáteis,
  o ciclo guiado conferiu prontidão, resolução de `positronic`, primeiro turno,
  reabertura da TUI, parada, reinstalação, remoção e purge. O Windows recusou
  a execução na política `Restricted`.
- [x] Integridade antes de instalar. Em conta descartável Ubuntu 24.04.5,
  o SHA-256 do instalador adulterado falhou e `install --verify-only`
  recusou um pacote adulterado antes de extrair ou registrar a instalação.
- [x] Rascunho `477534611` criado pela execução
  [48688007567](https://github.com/p-bean-labs/positronic/actions/runs/48688007567).
  O job `verify`, de leitura, passou antes de `publish`. Os oito digests
  do rascunho coincidiram com o manifesto atestado da matriz.
- [x] Promoção pública pela execução
  [48689543697](https://github.com/p-bean-labs/positronic/actions/runs/48689543697).
  Os jobs `verify` e `publish` passaram. A release imutável `v0.1.2`
  resolve para `9aea7d8666a644b69797371e83bc3849ba156c61`; a `v0.1.1`
  continua com o mesmo ID, commit e digests.
- [x] Download público. A API confirma que os oito digests da release
  coincidem com o manifesto atestado. `install` e `native-release.json`
  foram baixados da URL pública. `sh install --describe` saiu com código 0,
  mostrou a tag, o commit, o pacote Linux, seu digest e a URL imutável, sem
  baixar o pacote.
- [x] Instalação guiada em conta nova `releasegithub`, numa VM Ubuntu
  24.04.5 com systemd de usuário, sob QEMU TCG. O bootstrap `install`,
  baixado da URL pública, passou a conferência do SHA-256
  `d526510887fe73ce32cf7c94b0dd1cca3a3ba2d1678e51cce04465e826aeaca9`.
  A primeira tentativa de download do tar na VM foi interrompida pelo
  prazo total do harness enquanto o download estava em andamento; não há
  evidência de que o limite de inatividade de 60 segundos do instalador
  tenha sido atingido. Para
  completar a qualificação do instalador, foi usado `--archive` com o tar
  do artifact atestado; seu digest `0c00073ea6b1a257047ff946c7fc3eea386eb2c6520dc48d657138997359ebc8`
  é idêntico ao asset publicado. A interface completou a partida imediata,
  orientação de PATH e resumo legível. `positronic --version` imprimiu
  `0.1.2`; o unit ficou ativo e saudável segundo o instalador e o journal.
  O serviço e os caminhos registrados foram conferidos. O primeiro turno
  completo da TUI não foi qualificado: o harness expirou ao testar a
  exclusividade do HOME sob TCG. Não inferir esse resultado da sessão
  aprovada nos runners macOS e Windows.
- [x] Remoção Linux com `native-removal-rehearsal.py --as-packed` no tar
  de SHA-256 `0c00073ea6b1a257047ff946c7fc3eea386eb2c6520dc48d657138997359ebc8`.
  Passaram preservação e reinstalação do histórico, recusa de alteração,
  retomada concorrente e cancelamento e confirmação do purge. A fixture
  Docker preservou o Engine e os recursos compartilhados. As consultas ao
  Engine do host retornaram o mesmo inventário antes e depois.
- [x] Documentação pública atualizada depois da promoção: três READMEs,
  guia, requisitos e notas da `0.1.2` usam a mesma tag, commit e oito
  digests da API. `positronic-docs-release-sync.py` passou. O registro do
  trabalho e seus limites está nesta ficha; commits dos documentos e desta
  ficha são anotados abaixo depois do commit.
- [ ] Concluir um primeiro turno da TUI e o download direto do pacote
  numa instalação Linux nativa com conectividade adequada. Estes são os
  limites restantes para qualificar a sessão Linux e o caminho de rede
  ponta a ponta. Lingering após reboot e upgrade guiado da `0.1.1`
  também não foram qualificados.

Digests públicos conferidos na API e iguais ao manifesto atestado:

| Asset | SHA-256 |
| --- | --- |
| `install` | `d526510887fe73ce32cf7c94b0dd1cca3a3ba2d1678e51cce04465e826aeaca9` |
| `install.ps1` | `5d6f46108d4c2ab7c75be7c4ac8c8ded3d3409056c395b05c74194edd1d3d52d` |
| `uninstall` | `c79d45d16ecb627536c15fadd8bfcd9ed355c0219cfdc62c48652a5b6a6204c7` |
| `uninstall.ps1` | `92294ada59f439ae32cd20172f97d40e3940986027831202b64390bc4985a319` |
| `native-release.json` | `f4b9b399290c893e9193311763a9121dcbd6f0dba6fea898acec2dab7e4dc74b` |
| `positronic-0.1.2-linux-x86_64.tar.gz` | `0c00073ea6b1a257047ff946c7fc3eea386eb2c6520dc48d657138997359ebc8` |
| `positronic-0.1.2-macos-arm64.pkg` | `ed93a0b73da086aca7c571af9fe843a0982cc229b69951ad8332911e15265d0f` |
| `positronic-0.1.2-windows-x64.zip` | `444438a64e6d7f2af5df2ba35f17f1e6bc4df6efeab8d1d472791414746eec0e` |

- Versão, tag e matriz: `0.1.2`, `v0.1.2`, run `48685960299`, tentativa 1.
- Artifact: `16473708816`, `native-release-rehearsal-1`, SHA-256 externo
  `9458c4457eb83f553d647d3281d1007e039a9890a05edf08dd9004184d3832f8`.
- Publicação: rascunho e promoção usam os mesmos bytes; promoção run
  `48689543697`. O tag imutável aponta para o mesmo commit da matriz.
- Piso Python: bootstrap 3.11; extração Linux 3.11.4 (`filter="data"`).
- Jobs: arquivos Linux `ubuntu-24.04`, macOS `macos-15` arm64, Windows
  `windows-2025`; verificação de download e atestação nos três alvos.
  Ciclos guiados completos rodaram nos dois runners portáteis. A prova
  adicional Ubuntu está detalhada acima.
- Upgrade da `0.1.1`: sem qualificação. Docker em macOS e Windows: sem
  qualificação. Gatekeeper/notarização e Authenticode: permanecem conforme
  os limites da baseline.
- A documentação pública e a ficha principal entraram no commit
  `c707bcc26` (`docs(release): publish native 0.1.2 qualification`). Esta
  atualização registra esse ID para fechar a ficha.
- [x] Execução da promoção e atualização documental encerradas. Permanece
  aberta apenas a qualificação Linux explicitada acima; não bloqueia o
  teste e a instalação guiada já concluídos nem altera os bytes imutáveis.

## Registro da 0.1.3

- [x] Matriz verde no commit `97610268b951f422924c04e90f68a9d947e516c7`.
  Run `52026788925`, tentativa 1. As tentativas anteriores neste ciclo
  ficaram de fora: `52013703886`, `52015542382` e `52017354822` cancelaram
  o macOS por falta de runner; `52019134525` também; `52020836463` falhou
  no smoke de desinstalação do Windows porque o diretório de estado ainda
  estava em uso; `52021292898` e `52023926476` falharam em
  `verify-download` e motivaram os commits seguintes; `52025070230`
  repetiu a falta de runner. Nenhuma delas foi publicada.
- [x] Manifesto `native-release.json` com status `release`, três pacotes
  sem arquivos faltantes e os quatro scripts. Artifact
  `17942724120`, `native-release-rehearsal-1`.
- [x] Atestação no manifesto: `p-bean-labs/positronic`,
  `.github/workflows/native-release.yml`, `refs/heads/main`, commit acima.
- [x] Rascunho `498995303` conferido. Promoção run `52036096812`. A tag
  `v0.1.3` é imutável e aponta para o mesmo commit. A `v0.1.2` permanece
  imutável em `9aea7d8666a644b69797371e83bc3849ba156c61`.
- [x] Oito digests da API iguais ao manifesto e ao `install --describe`
  baixado da tag. O ensaio `native-removal-rehearsal.py --as-packed`
  passou no tar Linux, inventário
  `ec0f8cd9dfa18220f9b9b9680e69753056e7208791eaacf444693e2b769a09b6`.
- [x] Jobs da tentativa verde: arquivos em `ubuntu-24.04`, `macos-15` e
  `windows-2025`; manifesto; `verify-download` nos três. O ciclo guiado
  completo rodou nos runners macOS e Windows. No Linux, o runner instalou
  por flags, com partida adiada e início no login, e conferiu os scripts
  com `--verify-only`. `macos-15` não fecha Gatekeeper nem logout/login.
  `windows-2025` não fecha Windows 11, SmartScreen nem `Zone.Identifier`.
- [ ] Instalação guiada numa conta Linux, primeiro turno da TUI, lingering
  após reboot, download direto do pacote e upgrade guiado da `0.1.2`.
  Docker em macOS e Windows permanece sem qualificação.
- [x] Documentação pública no commit `dde00dd81ed76924243e46fb126f808dad144dd7`.
  `positronic-docs-release-sync.py` passou. Esse commit não altera os
  bytes da tag.

| Asset | SHA-256 |
| --- | --- |
| `install` | `9ec0f560bdf84c240c99653bf4402d8314bd9ad7d744a3cc2b39133ce69e698f` |
| `install.ps1` | `e28126d0d20211cdcd55bb1ed94186bce9aa6bcfa92c259b526f91a6b88be443` |
| `uninstall` | `136161d615f5c3f76d61ca8c7deded67c9b87c8b7b485100657c488ec3d6a068` |
| `uninstall.ps1` | `d01d80568f49c04c2dcc2aae9850f353cb79fff4839f613b7e44a23b3fa7e7fa` |
| `native-release.json` | `aa133524f9a0215a6d4ccb358438282d48b0d4f7d1923aa5dcf2b7de84ad379f` |
| `positronic-0.1.3-linux-x86_64.tar.gz` | `156645cd48d14942e0daf7925d933c6ab4de7f3037057167bf171f1df7b6039c` |
| `positronic-0.1.3-macos-arm64.pkg` | `261c2160700dc27725984d099e80969f2eb3a1e1852e4307f5e4d4d3a91cfdbc` |
| `positronic-0.1.3-windows-x64.zip` | `2cfc4ba36a3daefb7a614010b197fc0fe238b9df8113168b369a1c4c2b1fd293` |
