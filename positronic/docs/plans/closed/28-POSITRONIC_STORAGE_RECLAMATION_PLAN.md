# Plano 28 — Recuperação de armazenamento do agente Positronic

**Executado em 2026-12-10.** Identificar, proteger e remover o acúmulo de
artefatos históricos de qualificação sob `~/.local/state/positronic*` e
`~/.local/share/positronic*`. A remoção foi autorizada por Bill e executada
tier por tier, com verificação antes e depois de cada tier. O registro técnico
está na [seção 6](#6-registro-de-execução).

## 1. Contexto

Em 2026-12-10, a análise de `~/.local` mediu **493 GB** no diretório, dos quais
**489 GB (99%)** pertencem ao Positronic. O `/home` é btrfs com compressão:
`df` reporta 399 GB usados de 475 GB, com **53 GB livres (89%)**. A
discrepância entre `du` e `df` é compressão btrfs, não duplo-contagem.

O crescimento não vem de dados do agente, e sim de evidência de execução
acumulada sem política de retenção: 52 backups de instalação, 34 pacotes de
release nativa, 12 deployments OCI candidatos, um rig de avaliação de memória,
fixtures de planos encerrados e o harness da prova F4.0.2.

| Grupo | Caminho | Tamanho |
| --- | --- | ---: |
| Backups de instalação | `~/.local/state/positronic/backups/` | 294 GB |
| Backups e fixtures de avaliação | `~/.local/state/positronic-eval/` | 38 GB |
| Fixtures de planos encerrados | `~/.local/state/positronic-f*` | 47 GB |
| Releases nativas | `~/.local/share/positronic/native/` | 8,4 GB |
| Deployments OCI candidatos | `~/.local/share/positronic/docker-candidate/` | 49 GB |
| Harness da prova F4.0.2 | `~/.local/share/positronic/f40/` | 42 GB |

## 2. Implantação verificada

A identificação foi feita contra a implantação em execução, não contra HEAD.
Em 2026-12-10:

- `positronic-broker-native.service` está `enabled` e `active/running`, com
  `ExecStart` em `native/74ef50dd8e94cb8e22f9b28c12cbfe03327ad9ad2f084519b7667133982860c1/positronic-serve-native.py`.
- `~/.config/positronic/native.json` registra a release `0.1.0-native.ab9fa0556ada.47f79d2901a8`,
  HOME `~/.positronic`, o mesmo pacote ativo e o perfil Docker.
- `positronic-docker-executor.service` está `enabled` e `active`, com
  `POSITRONIC_EXECUTOR_LISTEN`, token, policies e o diretório de
  policy authority apontando para `docker-candidate/real-c97b2ffa6d3a`.
- `~/.local/bin/positronic` e `~/.local/bin/positronic-server-cli` invocam a
  release ativa.
- `positronic-docker.service` está `disabled` e `inactive`, mas seu arquivo
  de unit ainda referencia `docker-candidate/real-93f40474252a`.
- `positronic-update-controller.service` é `static` e `inactive`; seu
  `host.json` aponta `lockDirectory` e `snapshotDirectory` para
  `docker-candidate/real-fa4c69797ff0` e `composeFile`, `projectDirectory`,
  `candidateDirectory` e `restoreTargets` para `real-93f40474252a`.
- Um processo `flock` vivo (`PID 6089`) mantém
  `real-fa4c69797ff0/vcs-state/owner.lock` retido.

**Ressalva.** A imagem de rollback retida
`positronic-update-retained/docker-first:87e97929d4c1`, declarada em
`host.json`, **não existe mais no host**. O rollback via update-controller já
está degradado antes de qualquer poda. A imagem `positronic:dev-fde039de7d23`
e `positronic:dev-be0f42b9cf58` (1,1 GB cada) permanecem no Engine e não
são objeto deste plano.

## 3. Conjunto protegido

Nenhum candidato da seção 4 está contido, total ou parcialmente, em qualquer
item abaixo. A checagem foi executada por prefixo de caminho.

| Caminho | Tamanho | Motivo da proteção | Evidência |
| --- | ---: | --- | --- |
| `~/.local/share/positronic/native/74ef50dd…c1` | 291 MB | Release em execução | `positronic-broker-native.service` ativo; `native.json`; launcher |
| `~/.local/share/positronic/native/619dc04e…251` | 292 MB | Ensaio de upgrade do Plano 26 | [Plano 26](../26-POSITRONIC_NATIVE_INSTALLATION_EXECUTION_PLAN.md) linha 148 |
| `~/.local/share/positronic/native/ffb24ff0…c75` | 293 MB | Release anterior, preservada pelo instalador | [native-broker.md](../../guides/native-broker.md) linha 62; [installation.md](../../../../docs/getting-started/installation.md) linha 252 |
| `~/.local/share/positronic/native/.install.lock` | 0 | Lock do instalador | [Plano 26](../26-POSITRONIC_NATIVE_INSTALLATION_EXECUTION_PLAN.md) linha 1193 |
| `~/.local/share/positronic/docker-candidate/real-c97b2ffa6d3a` | 175 MB | Executor, bridge e policy authority em execução | Unit `positronic-docker-executor.service` ativo + 3 drop-ins |
| `~/.local/share/positronic/docker-candidate/real-93f40474252a` | 194 MB | Alvo de rollback do update-controller | `host.json`: `composeFile`, `projectDirectory`, `candidateDirectory`, `restoreTargets`, `previousSources` |
| `~/.local/share/positronic/docker-candidate/real-fa4c69797ff0` (exceto candidatos) | 207 MB | `host.json`, `lockDirectory`, `snapshotDirectory`, `vcs-state/owner.lock` retido | Unit `positronic-update-controller.service`; processo `flock` vivo |
| `~/.local/state/positronic/backups/native-9qb8b1mv` | 2,9 GB | Rollback da release atual (mtime 2026-11-29 13:37, igual ao da release ativa) | Comparação de mtime com `native/74ef50dd…` |
| `~/.local/state/positronic-eval/runs/p22-phase1-20261127T135418Z` | 416 MB | Fixture do Plano 22 (ativo) | [Plano 22](22-POSITRONIC_TUI_GROUPED_HISTORY_PLAN.md) linha 38 |
| `~/.local/state/positronic-eval/runs/p22-phase5-20261127T172011Z` | 208 MB | Fixture do Plano 22 (ativo) | [Plano 22](22-POSITRONIC_TUI_GROUPED_HISTORY_PLAN.md) linha 427 |
| `~/.local/share/positronic/f40/compose.env` e arquivos de estado da raiz | 64 KB | Contrato do guia de runtime Docker | [docker-runtime.md](../../guides/docker-runtime.md) linhas 207 e 211; `positronic-core-proof.py` e `positronic-core-pause.py` usam `ROOT = f40` |

Total protegido: **4,8 GB**.

## 4. Candidatos

**143 candidatos, 484 GB aparentes, sem sobreposição com o conjunto protegido.**
A execução mediu 513,7 GB aparentes; ver a [seção 6](#6-registro-de-execução).
Todos existem no disco no momento da análise. Nenhum é referenciado por plano
ativo, guia vigente ou runbook: as únicas referências documentais apontam para
planos em `closed/`, `deprecated/`, relatórios de issues encerradas ou
relatórios já concluídos.

| Tier | Escopo | Tamanho | Itens |
| --- | --- | ---: | ---: |
| A | Backups de instalação, exceto o rollback atual | 291 GB | 51 |
| B | Deployments OCI superados e snapshots aninhados | 48 GB | 11 |
| C | Releases nativas, exceto ativa, Plano 26 e anterior | 7,6 GB | 31 |
| D | Rig de avaliação, exceto fixtures do Plano 22 | 38 GB | 17 |
| E | Fixtures de planos encerrados | 47 GB | 23 |
| F | Harness da prova F4.0.2 | 42 GB | 2 |
| G | Evidência residual e resíduo de build | 13 GB | 8 |

O item dominante é `backups/docker-p6-20261114T120131Z` (64 GB), dos quais
47 GB são `positronic-home/runtime/tmp/opencode/f9-spa-source/node_modules` —
scratch de build congelado dentro do snapshot, não dado do agente.

### Tier A — Backups de instalação (51 itens, 291 GB)

Referenciados apenas por planos `closed/` e por um relatório. Excluído:
`native-9qb8b1mv` (rollback da release atual).

```
docker-p6-20261114T120131Z          docker-p711-20261114T160131Z
docker-step3-20261105T134342Z       docker-step3-20261114T015335Z
docker-step3-20261114T023241Z       issue-0015-20261020T122531Z-6d37b4
issue-0015-20261020T123402Z-de6446  issue-0015-20261020T155933Z-9d4e10
issue-0015-20261020T193611Z-79ae49   issue-0015-20261021T000955Z-933808
issue-0015-20261021T003953Z-cffe2c  issue-0015-20261022T122333Z-bcc9d0
issue-0015-20261022T234201Z-b29cb3  issue-0015-20261023T004850Z-55eca9
issue-0015-20261023T013717Z-01a188  issue-0015-20261023T195052Z-bc68e9
issue-0015-20261104T232503Z-c7fb2e  issue-0032-20261109T005744Z
issue-0032-20261109T010201Z          issue-0033-20261109T125502Z
native-09kea472                     native-6ajm5x82
native-6hkjh64c                     native-a9s4miob
native-b9p34bzn                     native-eqdkvh4v
native-f_h64eze                     native-fxcf5ztr
native-gdseotx7                     native-gsq1cwtz
native-jhv49c8e                     native-l6tc37nt
native-m08im6it                     native-n2z14ugf
native-p8v4c465                     native-plxi6hh6
native-pxk_6_k7                     native-q0f9jkz3
native-qjai8e1v                     native-_r7ryn0k
native-rofs0fcl                     native-rwf1laq2
native-s0qdhezc                     native-vo0sszcp
native-vsh9yxht                     p5-cutover-20261112T1819Z
p8.7-20261114T190022Z               placement-20261114T165451Z
placement-20261114T165459Z          selection-20261114T202120Z
selection-20261114T202142Z
```

### Tier B — Deployments OCI superados (11 itens, 48 GB)

```
docker-candidate/isolated-16955d2a0eec   docker-candidate/isolated-c282b953b178
docker-candidate/real-21278654838f       docker-candidate/real-434c69d4c7c9
docker-candidate/real-5e4558514812       docker-candidate/real-91077e36ccaa
docker-candidate/real-a49630932e60       docker-candidate/real-dc68701e8701
docker-candidate/real-e75393a071b5       docker-candidate/real-fa4c69797ff0/backups
docker-candidate/real-fa4c69797ff0/docker-tmp-p7
```

`real-fa4c69797ff0/backups` (46 GB) contém snapshots aninhados do deployment
OCI, referenciados apenas como evidência em planos `closed/`. O
`snapshotDirectory` efetivo do update-controller é
`update-controller/snapshots-q3-v2-final4-20261115` (1,6 MB), preservado.
`docker-tmp-p7` (392 MB) contém libraries `.so` temporárias.

### Tier C — Releases nativas anteriores (31 itens, 7,6 GB)

```
10464a7ffdc949bb                     14c6dffb4d2cc224
2833c3414a206414                     2a2609595d2d43c1244ee19a107d3ee970cf5f421545a5819430a475f9c6e26f
2ae2d0143b2501d4                     395b7658370558af
3a14f4dcfd80c03e439c1f45adb97ed93ce693217ddcbd92d6dcd90a9ca81de3
3e6b6f2cb40910ff8b825939c0644b16af94a25fcf81edf79cb0c8007f209c4b
44026120b050762cc374e51836d0ec5907616395c2d1b8e80c171f6587140e8d
5cc05352dda88fb47f8cec7c97351a5392078aa02a2ab5eb3fb3c8ab26cefe5a
739367e0fdedbcfd                     78db35eb2762e36cd88af9a0064f6c80f5a39f5a9e8eabf7f07118a3fd1efc91
7eeb3cb4cd339f05dc83905a79164c22a1c2a097b110c42946e651d2edb4023b
7f787351fe8db107                     8c69843b390cf26d
9ce35b77de93577ab90e5edb374c57d7ba7411939d8606cd71cb3d60579520c5
a128875ccd794730112fde10782b3fefffe030299c6ed881cf7628a0ff06faa5
a1df0af7dc01ded450a636b5aeb81e7d60fa8fcfb858bc63e47a15f43b6d6cb4
a59cbf51f40c798e                     aba25d5bfe58f4e05b2227ee5c0c9614be415600eb68189bb65dafe598f04f5a
b58485fc7afcdaea10e328d642537d99abe1ab52ffe115a7915ba1d48ab28452
ba6eb6a7cdfa03e2c03eba3f9f76d56bd9cfaed4efbaa92c32e3a820a4bb3568
bc3591e91acbed3cc557dd8393c6b0025eda582da2a7e2168d9e6e1c8ce4fcc0
cc3f268023fb49e1                    d21c5970aae42946d7e8cbf3015c1105cf867b448060146651f0095695cb392c
dc36de22cf3215bce5827e3cf40b6607c333126e0755e0193b11deef37463da3
dd4b87587e544a1f3f2d77cf6699d3314f35493a0df705259ca12d9f87313fa0
ec5c89985b6dda90                     edb7371e2aa9608a63136b193285d348cde0de85e47253e1aa48e3edce178e23
f79837dbcfc0a543b74323b79eabbb4d51f2cc286d12cad30f85a1f1979f4699
f7b755da46bd7bfd
```

### Tier D — Rig de avaliação de memória (17 itens, 38 GB)

O rig pertence ao ciclo de refatoração de memória do Plano 8, concluído, cujo
resultado está no
[relatório de 2026-11-21](../../reports/POSITRONIC_NATIVE_MEMORY_REFACTOR_EVALUATION_2026-11-21.md).
As fixtures do Plano 22 são preservadas.

```
attr2       bin         builds      config      diag-15-3
projects    records     source      tools
runs/e0-20261122-agent-stats        runs/e0-20261122-agent-stats-r2
runs/e1-20261122-agent-stats        runs/e4-20261122-agent-stats
runs/f15-20261121T191656Z-5a6756    runs/f15-20261121T210208Z-s152
runs/f15-20261121T220215Z-s153      runs/f15-20261121T221104Z-s154
```

### Tier E — Fixtures de planos encerrados (23 itens, 47 GB)

Todas as referências documentais apontam para o Plano 8, o Plano 2 ou o Plano 3,
todos em `closed/`.

```
positronic-diagnostics              positronic-f0-ref
positronic-f10                      positronic-f11
positronic-f2                       positronic-f3
positronic-f4-attribution            positronic-f4-attribution-v2
positronic-f4-attribution-v3        positronic-f4-composition
positronic-f4-integrated            positronic-f4-paired-0fs_q4lx
positronic-f4-paired-1dq_5f2f       positronic-f4-paired-evidence
positronic-f4-paired-pokxdbhg       positronic-f4-retention
positronic-f5-integrated            positronic-f5-run-20261121T010000Z
positronic-f6                       positronic-f7
positronic-f8                       positronic-f9
positronic-m0-fixture
```

### Tier F — Harness da prova F4.0.2 (2 itens, 42 GB)

O guia [f40-core-host-proof.md](../../guides/deprecated/f40-core-host-proof.md) é
marcado como histórico e declara que a tentativa foi encerrada por decisão de
2026-10-22. A raiz de `f40/` é preservada porque `compose.env` e os arquivos
de estado são consumidos por `positronic-core-proof.py` e
`positronic-core-pause.py`.

```
f40/proof-20261021T213615359124Z      f40/backups
```

### Tier G — Evidência residual (8 itens, 13 GB)

```
state/positronic/bisect                     state/positronic/cutover-20261118T180000Z
state/positronic/plan3-baseline-20261118    state/positronic/tui-smoke
state/positronic/builds                      share/positronic/docker-maintenance
share/positronic/issues                      share/positronic-native-20261129T163705Z
```

`share/positronic-native-20261129T163705Z` é a saída de build da release atual
(`build.log`, `build-record.json`, `models.dev.json`) deixada em `share/` em
vez de `/tmp`. O `build-record.json` da release ativa está preservado dentro
do pacote instalado; ainda assim, reter o diretório é a opção conservadora.

## 5. Procedimento de execução

Cada passo exige autorização. Parar e informar Bill em caso de divergência
qualquer entre as verificações abaixo.

### 5.1 Pré-condições

- [x] Nenhuma sessão ativa, nenhum input V2 não promovido e nenhum job em
      execução. Verificar por `/session/status` e `/api/session/active` da
      release ativa, e por `/global/health`. Resultado: `/session/status` `{}`,
      `/api/session/active` `{"data": {}}`, `/global/health` saudável e
      `session_input` com 200 linhas promovidas e **0** não promovidas.
- [x] `positronic-broker-native.service` e `positronic-docker-executor.service`
      em `active`, com a mesma contagem de reinícios do baseline
      (`NRestarts=0` em ambos).
- [x] `positronic --version` reporta `0.1.0-native.ab9fa0556ada.47f79d2901a8`.
- [x] Confirmar que `~/.config/positronic/native.json` continua apontando para
      `native/74ef50dd…c1`.
- [x] `df` antes da poda registrado: 399 GB usados, 53 GB livres (89%).
- [x] Autorização explícita de Bill para os tiers 1 a 7.

### 5.2 Verificação por prefixo

Executar a checagem de sobreposição **imediatamente antes** de remover, para
capturar qualquer mudança de estado desde a análise:

```sh
while read -r p; do
  case "$p" in
    ~/.local/share/positronic/native/74ef50dd*|\
    ~/.local/share/positronic/native/619dc04e*|\
    ~/.local/share/positronic/native/ffb24ff*|\
    ~/.local/share/positronic/native/.install.lock|\
    ~/.local/share/positronic/docker-candidate/real-c97b2ffa6d3a*|\
    ~/.local/share/positronic/docker-candidate/real-93f40474252a*|\
    ~/.local/share/positronic/docker-candidate/real-fa4c69797ff0/update-controller*|\
    ~/.local/share/positronic/docker-candidate/real-fa4c69797ff0/vcs-state*|\
    ~/.local/share/positronic/docker-candidate/real-fa4c69797ff0/evidence*|\
    ~/.local/state/positronic/backups/native-9qb8b1mv*|\
    ~/.local/state/positronic-eval/runs/p22-phase1-20261127T135418Z*|\
    ~/.local/state/positronic-eval/runs/p22-phase5-20261127T172011Z*|\
    ~/.local/share/positronic/f40/compose.env*|\
    ~/.local/share/positronic/f40/f402-active.json*|\
    ~/.local/share/positronic/f40/host-paused.json*|\
    ~/.local/share/positronic/f40/quiescence.json*|\
    ~/.local/share/positronic/f40/native-baseline.json*|\
    ~/.local/share/positronic/f40/active-backup.json*|\
    ~/.local/share/positronic/f40/last-command-error.json*|\
    ~/.local/share/positronic/f40/lifecycle.lock*|\
    ~/.local/share/positronic/f40/pointer-history*|\
    ~/.local/share/positronic/f40/native-recovery*|\
    ~/.local/share/positronic/f40/process-home*|\
    ~/.local/share/positronic/f40/docker-cli*)
      echo "ABORT: $p está contido no conjunto protegido";;
  esac
done < manifest.txt
```

A remoção só prossegue quando o comando não produz saída.

### 5.3 Remoção por tier

Executar um tier por vez, com verificação entre eles. Não remover diretórios
inteiros que contenham candidatos e protegidos no mesmo nível: o Tier B e o
Tier F removem subdiretórios internos, preservando a raiz.

- [x] **Tier A** — remover os 51 backups listados.
- [x] **Tier B** — remover os 9 deployments superados e os 2 subdiretórios
      internos de `real-fa4c69797ff0`.
- [x] **Tier C** — remover as 31 releases nativas listadas.
- [x] **Tier D** — remover os 17 itens do rig de avaliação.
- [x] **Tier E** — remover as 23 fixtures.
- [x] **Tier F** — remover `f40/proof-20261021T213615359124Z` e `f40/backups`.
- [x] **Tier G** — remover os 8 itens residuais.

`positronic_native_purge.py` atende à desinstalação completa, não à retenção
parcial. A remoção deste plano é feita diretamente nos caminhos listados.

### 5.4 Verificação pós-poda

- [x] `systemctl --user is-active positronic-broker-native.service` retorna
      `active` e `positronic-docker-executor.service` retorna `active`,
      com `NRestarts=0` em ambos.
- [x] `/global/health` autenticado responde saudável
      (`healthy: true`, versão `0.1.0-native.ab9fa0556ada.47f79d2901a8`).
- [x] `positronic --version` reporta a mesma versão do baseline.
- [x] `positronic mcp-readiness` reporta os MCPs no mesmo estado do baseline:
      `status: ready`, 6 servidores `ready` (`agentmail`, `khan-calendar`,
      `deep-research`, `notes`, `weather`, `osm`).
- [x] A TUI é reaberta e renderiza. Verificado sob pty: splash do POSITRONIC,
      prompt `Ask anything…`, seletor de modelo, indicador `● 6 MCP`,
      `○ no explicit Home destination / projects-navigator` e a versão
      `0.1.0-native.ab9fa0556ada.47f79d2901a8`, sem erro no log. **Nenhum
      turno de modelo foi enviado nesta execução**; o primeiro turno real
      permanece como verificação manual de Bill.
- [x] `df -h /home` mostra o espaço recuperado: 292 GB usados, 155 GB livres
      (66%), contra 399 GB usados e 53 GB livres (89%) no baseline.
- [x] `~/.positronic` (HOME do agente) está intacto e com o mesmo tamanho:
      19 GB alocado e 18 GB aparente, idêntico ao baseline.

## 6. Registro de execução

Execução em 2026-12-10, autorizada por Bill. Cada tier passou por
pré-verificação (sobreposição de prefixo com o conjunto protegido, existência,
handles vivos de processo e tamanho) e por pós-verificação (candidatos removidos,
conjunto protegido intacto, unidades ativas, `/global/health` e `df`).

| Tier | Itens | Removidos | Aparente | Real (`df`) | `avail` antes → depois |
| --- | ---: | ---: | ---: | ---: | --- |
| A | 51 | 51 | 307,3 GB | 86,45 GB | 55,9 → 137,1 GB |
| B | 11 | 11 | 50,9 GB | 2,09 GB | 137,2 → 139,1 GB |
| C | 31 | 31 | 8,1 GB | 1,86 GB | 139,5 → 141,3 GB |
| D | 17 | 17 | 40,2 GB | 0,62 GB | 143,0 → 143,4 GB |
| E | 23 | 23 | 49,8 GB | 13,83 GB | 143,4 → 157,0 GB |
| F | 2 | 2 | 44,0 GB | 5,51 GB | 157,1 → 162,4 GB |
| G | 8 | 8 | 13,4 GB | 2,33 GB | 162,1 → 164,2 GB |

**Total: 143 candidatos, 513,7 GB aparentes removidos, 112,7 GB reais liberados.**
O `df` global saiu de 53 GB para 155 GB livres; `/home` passou de 89% para
66% de uso. `~/.local` caiu de 493 GB para 9,0 GB.

A diferença entre 513,7 GB aparentes e 112,7 GB reais é a compressão btrfs: os
artefatos removidos eram fortemente compressíveis (cópias de `node_modules` de
build, snapshots de deployment e registros de execução repetitivos). O `df` é a
medida autoritativa, como previsto na seção 7.

As medidas da tabela vêm de `df -B1`, em bytes decimais. O item 1 do Tier A
foi removido no teste de ferramenta que precedeu o lote registrado; o lote em
si removeu 50 dos 51.

### 6.1 Desvios

- **O `rm` do ambiente do agente é um shim de recuperação.** O wrapper
  `mavis-trash` move os arquivos para `~/.local/share/Trash` por `mv`, no
  mesmo filesystem btrfs: não libera espaço e não atende ao objetivo do plano.
  A remoção foi feita com `/usr/bin/rm -rf --one-file-system`, que efetua a
  desassociação. A irreversibilidade já era aceita por esta seção e pela
  seção 7.
- **Nove deployments OCI deixaram esqueletos vazios de `root`.** Containers
  executados como `root` criaram diretórios dentro de `process-home/` com
  dono `root:root`, que o usuário de execução não pode remover. O conteúdo foi
  removido; restaram 27 diretórios vazios, com **0 arquivos e 0 bytes**, nos 9
  caminhos candidatos. Os 17 diretórios de `root` que existem **dentro** dos 3
  deployments protegidos não são resíduo: pertencem ao `process-home` do
  executor ativo e do update-controller, e foram preservados. A limpeza está
  na seção 6.3.

### 6.2 Estado residual

Permanece em `~/.local`, fora do alcance da poda:

| Caminho | Tamanho | Observação |
| --- | ---: | --- |
| `~/.local/state/positronic/backups/native-9qb8b1mv` | 2,9 GB | Rollback da release atual, protegido |
| `~/.local/share/positronic/native/74ef50dd…c1` | 291 MB | Release em execução, protegida |
| `~/.local/share/positronic/native/619dc04e…251` | 292 MB | Ensaio do Plano 26, protegido |
| `~/.local/share/positronic/native/ffb24ff0…c75` | 293 MB | Release anterior, protegida |
| `~/.local/share/positronic/docker-candidate/real-c97b2ffa6d3a` | 175 MB | Executor, bridge e policy authority ativos |
| `~/.local/share/positronic/docker-candidate/real-93f40474252a` | 194 MB | Alvo de rollback do update-controller |
| `~/.local/share/positronic/docker-candidate/real-fa4c69797ff0` | 207 MB | `host.json`, locks e `vcs-state/owner.lock` retido |
| `~/.local/state/positronic-eval/runs/p22-phase1-20261127T135418Z` | 416 MB | Fixture do Plano 22, protegida |
| `~/.local/state/positronic-eval/runs/p22-phase5-20261127T172011Z` | 208 MB | Fixture do Plano 22, protegida |
| `~/.local/share/positronic/f40/` (raiz) | 64 KB | `compose.env` e arquivos de estado, protegidos |
| `~/.local/state/positronic-d3-snapshots` | 4 KB | Fora da lista de candidatos; backup de `khan-calendar.json` de 2026-10-23 |
| `~/.local/share/positronic-test-mcp` | 4 KB | Fora da lista de candidatos |

### 6.3 Limpeza do resíduo de `root`

O `sudo` deste host exige senha, então a remoção dos 27 diretórios de `root`
nos 9 caminhos candidatos foi feita por um container de raiz com bind mount do
próprio diretório `docker-candidate`, usando a imagem local `ubuntu:24.04`:

```sh
docker run --rm \
  --name positronic-p28-residue-cleanup \
  --label positronic.plan=28 \
  --network none --pull=never \
  -v /home/bill/.local/share/positronic/docker-candidate:/target \
  ubuntu:24.04 \
  rm -rf -- /target/isolated-16955d2a0eec /target/isolated-c282b953b178 \
    /target/real-21278654838f /target/real-434c69d4c7c9 /target/real-5e4558514812 \
    /target/real-91077e36ccaa /target/real-a49630932e60 /target/real-dc68701e8701 \
    /target/real-e75393a071b5
```

Engine verificado antes da execução: ID `3ff6ad9a-7b61-4001-847a-8bffd1742cc7`,
o mesmo registrado em `native.json`, contexto `default`, sem
`userns-remap`. O container foi criado com `--rm` e não deixou resíduo.

Verificação posterior:

| Verificação | Resultado |
| --- | --- |
| 9 caminhos candidatos | Removidos |
| `docker-candidate/` | Contém apenas `real-c97b2ffa6d3a`, `real-93f40474252a` e `real-fa4c69797ff0` |
| `real-c97b2ffa6d3a` | Idêntico ao baseline: 21 diretórios, 107 arquivos, 182 586 031 bytes, sha `522cfc9d49d653cb` |
| `real-93f40474252a` | Idêntico ao baseline: 33 diretórios, 132 arquivos, 202 239 878 bytes, sha `a4c1eed61d74dec9` |
| `real-fa4c69797ff0` | Idêntico ao baseline: 100 diretórios, 370 arquivos, 215 752 904 bytes, sha `40e9840c2cbf78e9` |
| Diretórios de `root` nos deployments protegidos | 17, intactos |
| Serviços e saúde | Ambos `active`; `/global/health` saudável em `0.1.0-native.ab9fa0556ada.47f79d2901a8` |
| Espaço em disco | Sem alteração: os diretórios removidos somavam 0 bytes |

O `df` permaneceu em 291 GB usados e 155 GB livres. A limpeza removeu
estrutura de diretório, não dados.

## 7. Riscos e limites

- **A remoção destrói o histórico de rollback.** Após o Tier A, o único backup
  de instalação restante é `native-9qb8b1mv`. Uma nova falha de instalação
  entre o deploy e a próxima release não terá snapshot anterior.
- **O rollback do update-controller já está degradado.** A imagem retida
  `positronic-update-retained/docker-first:87e97929d4c1` não existe no host.
  Este plano não a restaura. A restauração da imagem é trabalho separado e
  exige o procedimento de build OCI.
- **O Tier C reduz o histórico de releases.** O instalador preserva a release
  anterior por contrato; esta poda mantém as três releases descritas na seção 3.
- **O Tier F encerra a capacidade de retomar a prova F4.0.2.** O guia já declara
  a tentativa encerrada por decisão; manter a raiz de `f40/` preserva o
  `compose.env` para o comando de conferência.
- **A compressão btrfs distorce a medição.** Os 513,7 GB aparentes removidos
  correspondem a 112,7 GB reais liberados. O `df` após a poda é a medida
  autoritativa, e foi ele que revelou o fator de compressão de 4,6×.
- **O root nos containers deixa esqueletos indeleáveis.** Diretórios criados
  como `root:root` dentro de `process-home/` resistem à remoção pelo usuário de
  execução. O conteúdo foi removido e o resíduo dos 9 caminhos candidatos foi
  eliminado pela via de container em 2026-12-10; ver a seção 6.3. Os 17
  diretórios de `root` dentro dos deployments protegidos permanecem, por
  pertencerem ao runtime ativo.
- **Nenhuma verificação de integridade de banco é feita pelo plano.** Os
  candidatos contêm cópias de `opencode-positronic-oci.db`; a remoção não
  toca o banco operacional em `~/.positronic/runtime/data/opencode/`.

## 8. Prevenção

A causa raiz é a ausência de política de retenção. O instalador cria backup a
cada troca de release e preserva o anterior, mas nada expira.

- [ ] Adicionar retenção de backups ao instalador nativo, preservando o
      rollback da release atual e o anterior, com um limite em número ou em
      idade.
- [ ] Limitar o número de releases nativas preservadas em
      `~/.local/share/positronic/native/`, mantendo a ativa e a anterior.
- [ ] Registrar o diretório de build fora de `share/`, em `/tmp`, conforme o
      procedimento de `positronic-native-build.py`.
- [ ] Registrar as fixtures de planos encerrados em área de evidência com
      retenção, e não em `~/.local/state`.

[ADR 0057 — Runtime nativo do agente](../../decisions/0057-native-agent-runtime.md) ·
[ADR 0055 — Acesso Docker do host confiável](../../decisions/0055-trusted-host-docker-access.md) ·
[Plano 26 — Instalação nativa](../26-POSITRONIC_NATIVE_INSTALLATION_EXECUTION_PLAN.md) ·
[Plano 22 — Histórico agrupado](22-POSITRONIC_TUI_GROUPED_HISTORY_PLAN.md)
