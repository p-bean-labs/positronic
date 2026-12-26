# ADR 0044 — Alvos do pacote nativo

Adendo de 2026-12-07 à decisão de build e workspaces, família `build-support`.

O build incorporado aceita `--target=<alvo>` para selecionar um alvo da
matriz existente e `--outdir=<diretório novo>` para isolar a compilação.
O build do Positronic usa essas opções com Bun 1.4.2 e o lockfile do
monorepo. O empacotador do Positronic monta os arquivos de distribuição
fora do fluxo de upload do OpenCode e mantém o diretório `release/` como
entrada do instalador local.

O alvo Windows x64 usa a variante `baseline` para manter o requisito de
CPU do Windows 11 x64. O alvo Linux continua com glibc, AVX2 e OpenSSL 3.
O executável macOS arm64 pode ser compilado em outro alvo. A montagem do
`.pkg` usa `pkgbuild` no macOS. [Contrato e evidência por alvo](../plans/closed/26-POSITRONIC_NATIVE_INSTALLATION_EXECUTION_PLAN.md#fase-1--fechar-o-contrato-do-arquivo-por-alvo)
