# Guia de releases nativas do Positronic

Use este guia para preparar uma candidata, promovê-la a uma release pública
e atualizar o botão **Download** da página do agente. O procedimento cobre
a CLI e a TUI nativas. As evidências de execução ficam no
[Plano 26](../plans/closed/26-POSITRONIC_NATIVE_INSTALLATION_EXECUTION_PLAN.md).

O checkout já dispõe do build e do instalador nativos Linux. O Plano 26
acompanha a implementação do workflow de distribuição, dos scripts guiados,
da verificação de procedência e da matriz multiplataforma. Confira o registro
de execução antes de usar o fluxo público. Enquanto uma peça estiver
pendente, avance com a candidata e os ensaios locais pertinentes.

## 1. Definir a versão e os alvos

- Registre a versão escolhida por Bill, o commit completo, os alvos da
  entrega e a release anterior usada no ensaio de upgrade. Use fontes
  commitadas e checkout limpo. Confirme o repositório público, o workflow
  de confiança e a tag que deverá apontar para o commit.
- Ao publicar a partir de um checkout novo ou reconfigurado, confira as
  URLs de fetch e push, as identidades efetivas de autor e committer e a
  conta SSH. O repositório canônico é `p-bean-labs/positronic` e o destino
  de pushes autorizados é `origin/main`. Siga as
  [instruções do monorepo](../../../AGENTS.md).
- Registre a versão pública e a versão reportada pelo executável. O build
  Linux atual gera uma identificação a partir do commit e da árvore de
  fontes. O contrato da release precisa vincular essa identificação à
  tag, ao commit e aos assets publicados.
- Prepare as [notas de release](../../../docs/reference/realease/README.md)
  em inglês, com mudanças para o usuário, requisitos, alvos disponíveis,
  compatibilidade de upgrade e limitações conhecidas.

| Alvo da matriz | Requisitos e supervisão a qualificar | Entrada guiada |
| --- | --- | --- |
| Linux x86-64 | glibc, AVX2 e `systemd --user`. Consulte os [requisitos Linux](../../../docs/getting-started/requirements.md). | `install` |
| macOS Apple Silicon | Pacote arm64 assinado e notarizado. Servidor por usuário sob demanda e LaunchAgent opcional para iniciar no login. | `install` |
| Windows 11 x64 | Arquivo ZIP com executável assinado via Authenticode. Servidor por usuário sob demanda e tarefa opcional no logon. | `install.ps1` |

A release pode começar por Linux. Cada alvo anunciado precisa da sua
evidência. O perfil `standalone` funciona sem Docker. A oferta do perfil
`docker` requer a qualificação do Engine e da integração MCP por alvo.
[ADR 0057](../decisions/0057-native-agent-runtime.md) ·
[Plano 5](../plans/05-POSITRONIC_F6_0_EXECUTION_PLAN.md)

## 2. Construir a candidata e fixar a identidade dos assets

Use Bun `1.4.2` no build e na CI. No Linux de ensaio, partindo da raiz
do checkout limpo, execute o build existente com um diretório de saída
novo fora do checkout.

```sh
BUN=/caminho/absoluto/para/bun-1.4.2
BUILD_DIR="/tmp/positronic-native-$(date -u +%Y%m%dT%H%M%SZ)"
[ "$("$BUN" --version)" = "1.4.2" ] &&
  python3 positronic/scripts/positronic-native-build.py --bun "$BUN" --output "$BUILD_DIR"
```

Confira `release/build.json`, `build-record.json`, a versão emitida, o
commit, a árvore de fontes e o inventário. O resultado desse comando é
o diretório de release Linux. O empacotamento do arquivo público e a
produção dos equivalentes macOS e Windows seguem o Plano 26. Use o
mesmo commit para todos os alvos da versão. Artefatos de
`--allow-dirty` são de desenvolvimento e o instalador Linux os recusa.
[Script de build](../../scripts/positronic-native-build.py)

Prepare os assets na seguinte ordem.

1. Monte cada arquivo com executável, assets, instalador e componentes
   necessários. Confira permissões, arquitetura, bibliotecas e dependências
   do host no pacote extraído. Mantenha estado, configuração, banco,
   projetos e credenciais fora da distribuição.
2. Assine o executável Windows antes de montar o ZIP. Complete a
   assinatura e a notarização do pacote macOS. Calcule o SHA-256 externo
   de cada arquivo depois de todas as operações que alteram seus bytes.
3. Vincule os pacotes finais a repositório, workflow, tag e commit no
   registro de release. Use a evidência de procedência definida para o
   canal. O inventário interno e o hash do executável são úteis para
   verificar o conteúdo instalado. O hash informado na página para o
   pacote é o do arquivo completo que será baixado.
4. Gere `install` e, quando houver Windows, `install.ps1` com vínculo à
   release explícita e aos hashes dos pacotes que podem instalar. Calcule
   os hashes desses scripts depois de gerá-los. Guarde os bytes finais,
   o registro, as evidências de assinatura e os resultados do workflow.
   Use as permissões de publicação no job autorizado e mantenha as
   credenciais de assinatura fora de execuções de PR.

## 3. Qualificar os mesmos arquivos que serão publicados

Use uma conta de ensaio e o supervisor real do alvo. No Linux, trocar
apenas o HOME do Positronic mantém compartilhados o launcher e a unit da
conta. Use outra conta para o ensaio de instalação limpa.

- **Integridade e instalação.** Confira procedência e hash do pacote
  antes da extração. Verifique a assinatura do pacote macOS antes de
  abri-lo. No Windows, extraia o ZIP verificado em diretório temporário,
  valide a assinatura do executável e só então prossiga. Exercite a
  entrada guiada, o procedimento manual e, no Linux, o modo com flags.
- **Prontidão.** Confira a versão instalada e a resposta do servidor
  `opencode serve`. Faça um primeiro turno em `standalone` sem Docker.
  Feche e reabra a TUI e confirme a persistência da sessão. Exercite
  partida imediata, partida adiada e as opções de supervisão anunciadas.
- **Upgrade e recuperação.** Comece com a release anterior identificada.
  Reconcilie sessões, entradas pendentes e jobs. Confirme que a
  autoridade anterior liberou o HOME e mantenha backup consistente e
  pacote anterior disponíveis antes da troca. Teste reexecução,
  interrupção, falha de prontidão e retorno à versão anterior com banco
  compatível. Confira a preservação do HOME, projetos, configuração e
  referências de credenciais. O `deployment.lock` registra a última
  ativação saudável conforme o contrato do Plano 26.
- **Recusas.** Teste hash incorreto do script antes de executá-lo e
  hash incorreto do pacote antes de extraí-lo. Cubra alvo incompatível,
  ausência de terminal no modo guiado e instalação existente sem upgrade
  qualificado. Onde o perfil Docker estiver em qualificação ou disponível,
  cubra também Engine ausente.
- **Evidência.** Registre versão, commit, hashes, ambiente, perfil,
  comandos, resultados e limites no Plano 26. Identifique a origem e o
  destino do upgrade. Reuse resultados equivalentes para artefatos e
  ambientes inalterados. Preserve credenciais, prompts e dados de sessão
  fora do registro.

Se a correção de uma falha mudar algum asset, recalcule os hashes na ordem
da etapa 2 e repita os checks afetados. Promova os arquivos exatos
homologados. Uma recompilação, nova assinatura ou recompactação pode
produzir bytes diferentes.

## 4. Publicar a release e verificar o download

1. Com a versão selecionada por Bill e os alvos homologados, confirme que
   a tag resolve para o commit registrado. Publique os pacotes, os
   instaladores correspondentes, os hashes, a evidência de procedência e
   as notas no GitHub Releases da fonte confirmada.
2. Em ambiente limpo, baixe os assets pelas URLs da tag explícita com o
   mesmo acesso que a pessoa terá na página. Confira os hashes baixados
   contra o registro verificado e valide as assinaturas aplicáveis.
   Confirme o vínculo do script com o pacote do alvo e com o commit da
   release.
3. Registre as URLs, os identificadores e os resultados no Plano 26.
   Preserve as tags e os bytes dos assets já publicados. Use uma nova
   versão para corrigir arquivos ou ampliar a matriz depois da publicação.

Se a release pública já contém os instaladores verificados, siga para
a página. Se ainda estiver em rascunho e contiver apenas os pacotes,
confira a identidade desses arquivos, gere os instaladores correspondentes
e qualifique o conjunto antes de publicá-lo. Se uma release pública saiu
sem os instaladores, use uma nova versão para entregar o conjunto
completo pelo canal guiado.

## 5. Promover a versão no botão Download

Trabalhe no projeto da página em
`/home/bill/Projects/pblabs-landing-pages/positronic`. Para sair do aviso
de pré-lançamento, vale a autorização de Bill registrada no Plano 26.
Para uma nova versão, atualize os dados do diálogo no lote da promoção.

- Em `src/components/sections/DownloadDialog.astro`, atualize em conjunto
  o alvo, a versão, o commit, o SHA-256 do pacote, o SHA-256 do script e a
  URL versionada do comando. Deixe os alvos pendentes identificados e sem
  comando.
- Mantenha `content/positronic/ptbr.md` e `src/data/positronic/faq.ts`
  coerentes com a versão e os alvos que a página oferece.
- Use `sha256sum` no Linux, `shasum -a 256` no macOS e
  `Get-FileHash -Algorithm SHA256` no Windows. Em todos os casos o comando
  baixa o script para um arquivo e só o executa após verificar seu hash.
  A URL segue o formato `/releases/download/<tag>/<asset>`.
- Na página publicada, navegue nas abas e use o controle de cópia pelo
  teclado. Confira as URLs e os dois hashes e execute o comando copiado
  em conta de ensaio para verificar a versão instalada. O instalador
  determina a elegibilidade da máquina.

Comandos copiados anteriormente continuam instalando a versão da própria
tag. Uma mudança no diálogo afeta os comandos copiados a partir da
publicação da página.
[Plano 26, fase 6](../plans/closed/26-POSITRONIC_NATIVE_INSTALLATION_EXECUTION_PLAN.md#fase-6--publicar-o-comando-na-página-do-agente)

## 6. Responder a falhas após a publicação

| Situação | Ação |
| --- | --- |
| URL ou hash incorreto no diálogo | Compare o asset baixado com o registro verificado. Corrija o diálogo se o erro estiver na página e teste novamente o comando copiado. |
| Pacote ou instalador publicado com defeito | Retire o comando afetado da página ou volte a oferecer a última release verificada para o alvo. Prepare a correção com nova versão e preserve a identidade da publicação anterior. |
| Upgrade falhou em uma instalação | Use o procedimento de recuperação da instalação. Confirme a autoridade, preserve backups e verifique a compatibilidade do banco antes de voltar à release anterior. Revalide a prontidão e reabra a TUI. |

A atualização da página muda a oferta para novos downloads. Uma
instalação existente é recuperada pelo procedimento do seu deployment.
No Linux nativo, se houver `.install-pending`, reconcilie a instalação
com o backup apontado pelo marcador antes de reexecutar o instalador.
[Procedimento nativo](../../../AGENTS.md#native-release-build-and-installation) ·
[Guia de operação e recuperação Linux](../guides/native-broker.md)
