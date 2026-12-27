# Plano 31 — Execução das melhorias no instalador do Positronic

**Proposto em 2026-12-15.** Uma pessoa instalando o Positronic pela primeira
vez deve conseguir entender a configuração recomendada, verificar se o
agente está pronto, abrir a instalação certa e receber uma primeira resposta
seguindo apenas o guia e as instruções do produto.

A primeira entrega prioriza instalação nova no Linux x86-64 via SSH. Inclui
configuração recomendada, recuperação de erros antes da instalação, abertura
da TUI e orientação para conectar um modelo. A apresentação é compartilhada
onde couber. A qualificação em macOS Apple Silicon e Windows x64 está
concluída por decisão do operador em 2026-12-26, sem acesso a essas máquinas.

O [Plano 27](27-POSITRONIC_INSTALLATION_UX_PLAN.md#revisão-da-experiência-da-v012-em-2026-12-15)
registra os achados e a evidência da v0.1.2. O [Plano 26](26-POSITRONIC_NATIVE_INSTALLATION_EXECUTION_PLAN.md)
continua sendo a referência para pacote, instalação, supervisão, upgrade,
reconciliação e recuperação. Este plano registra a execução da revisão de UX.
Novos alvos, upgrade guiado entre releases, mudanças no formato do pacote ou
assinatura e promoção na página do produto seguem os planos aplicáveis.

## Contratos durante a execução

- O Positronic continua nativo e usa `opencode serve` como autoridade. A
  configuração recomendada usa `standalone`. Docker é uma escolha avançada no
  Linux, sujeita à autorização e à identidade do Engine. Na reexecução, usar os
  registros existentes, incluindo instalações com `~/.positronic-new`, e manter
  dados, projetos, configuração, backup e propriedade da implantação.
- Manter as verificações de versão, commit, SHA-256 e inventário. O instalador
  empacotado continua revalidando a implantação sob o lock da conta. Instalação
  e recuperação usam as mesmas rotinas de registro, ativação e rollback.
- Preservar as opções de linha de comando, a semântica do modo explícito, os
  códigos de saída, o formato JSON e a proteção dos logs. O texto guiado vai
  para stderr. Em modo guiado, omitir o JSON com stdout interativo e entregá-lo
  quando stdout é capturado. Manter a saída técnica de `--describe`,
  `--verify-only` e dos equivalentes em PowerShell.
- Usar contas e diretórios descartáveis nos ensaios. Qualificar o instalador
  empacotado com os assets da mesma candidata. A publicação de uma nova
  release segue a [tarefa recorrente](../recurring-tasks/PUBLICAR_RELEASE_NATIVA.md)
  quando autorizada.

- [x] Confirmar o commit atual e os scripts gerados que entram em cada
  plataforma. Reusar a revisão de `9aea7d86` e a evidência equivalente do
  Plano 27. Capturar só os trechos necessários para comparar o percurso
  padrão, porta ocupada, falha de download e launcher ausente ou homônimo.
  **Feito em 2026-12-26.** Registro abaixo.
- [x] Identificar as fronteiras entre o script de entrada, o preflight, o
  instalador do pacote e o resumo. Conferir onde as opções são interpretadas,
  onde começam os efeitos na implantação e onde são emitidos JSON e códigos
  de saída. Registrar os testes que cobrem cada contrato e as regressões a
  acrescentar às fixtures existentes.
  **Feito em 2026-12-26.** Registro abaixo.
- [x] Preparar uma conta Linux comum com systemd de usuário e acesso SSH para
  o ensaio integrado. Reservar um ambiente nativo capaz de executar a TUI e
  um provedor de teste para o primeiro turno. Um ciclo com supervisor simulado
  continua adequado às regressões de console e recuperação.
  **Feito em 2026-12-26.** A conta `plan31` está no registro abaixo. O
  primeiro turno na TUI não foi executado nesta etapa.

### Referência fixada em 2026-12-26

O checkout está em `12df518d971a93cafe3e8edb6004b21ae303e573`. Os arquivos do
fluxo revisado no Plano 27 não diferem de `9aea7d8666a644b69797371e83bc3849ba156c61`
(`v0.1.2`): `install.in`, `install.ps1.in`, `positronic-native-release.py`,
`positronic_native_bootstrap.py`, `positronic_native_guided.py`,
`positronic-native-install.py`, `positronic-native-portable.py` e as fixtures
de console, mensagens e porta. A revisão de 2026-12-15 e o ensaio SSH da
`v0.1.2` no Plano 27 continuam descrevendo o código atual.

O gerador embute o bootstrap e emite quatro scripts. `install` e `uninstall`
carregam os pacotes `linux-x86_64` e `macos-arm64`. `install.ps1` e
`uninstall.ps1` carregam `windows-x64`. O script POSIX sai com 127 se `python3` faltar. O PowerShell sai com 127 se
`py.exe` faltar. A recusa de Python anterior a 3.11 fica no bootstrap
embutido. O bootstrap escolhe o alvo por `sys.platform` e `platform.machine()`.

Trechos que a Etapa 1 em diante vai comparar:

- Percurso padrão, Linux, instalação nova e guiada. O estado sugerido é
  `~/.positronic`, a pergunta de projetos usa `~/Projects` e exige esse nome,
  o perfil sugerido é `standalone` e a porta sugerida é `4096`. Iniciar agora
  vem marcado. Início automático e lingering vêm desmarcados, salvo lingering
  já ativo. São sete confirmações antes do download.
  `positronic_native_guided.py`, `preflight`.
- Porta ocupada. O caminho inválido repete o mesmo prompt. A porta inválida
  ou ocupada levanta `DiagnosticError` e encerra. A ação padrão pede repetir
  o comando. `choose_path` e o `probe.bind` em `preflight`.
- Falha de download. A próxima ação cita `--archive` ou `-Archive` e não
  monta o comando com o nome do pacote. `positronic_native_bootstrap.py`,
  estágio `Download`.
- Launcher ausente ou homônimo. O aviso e o caminho absoluto saem antes do
  resumo. O bloco de abertura continua imprimindo `positronic`.
  `posix_launcher_guidance` e `tui_commands`.

### Fronteiras e contratos

| Trecho | O que faz | Efeito na implantação |
| --- | --- | --- |
| `install.in` / `install.ps1.in` | Recusa Python ausente ou antigo e executa o bootstrap embutido. | Nenhum. |
| Bootstrap, `DiagnosticParser` | Lê `--describe`, `--verify-only`, `--archive` e, na instalação, o restante depois de `--`. | `--describe` só imprime o pacote. |
| `preflight` | Interpreta as flags do instalador ou faz as perguntas. Recusa root, terminal não interativo no modo guiado, registro incompatível e pré-requisito ausente. | Não baixa e não grava o registro. A sondagem de porta só faz `bind` e solta o socket. |
| Bootstrap, estágios `Download` e `Integrity` | Copia o arquivo local ou baixa, confere SHA-256, extrai e confere o inventário. | Arquivo temporário. A conta ainda não muda. |
| Instalador empacotado | `positronic-native-install.py` no Linux. `positronic-native-portable.py install` no macOS e no Windows. Relê as flags já resolvidas, inclusive `--home`, `--projects`, `--port` e `--bootstrap-mode`. | Aqui começam os efeitos: diretórios, lock, pendência, publicação e serviço. |
| Resumo | Depois da publicação. No Linux, `posix_launcher_guidance`, `install_result` e `tui_commands`. | Não altera a implantação. |

JSON e códigos de saída a preservar:

- O texto guiado vai para stderr. O JSON sai em stdout só quando o modo não é
  guiado ou stdout não é um terminal. Os campos Linux são `release`,
  `package`, `sha256`, `backup`, `unit` e `database`.
- `0` conclui. `1` é falha de diagnóstico, rede, integridade ou instalador.
  `130` é interrupção. `127` é o script POSIX sem `python3`. O status do
  processo empacotado é repassado quando é positivo. `--describe` e
  `--verify-only` continuam sem o resumo de implantação.

Testes que já cobrem esses contratos, no checkout:

- `tests/native-bootstrap-console-test.py`, 10 métodos. Padrão Linux igual
  nos dois modos, root antes das checagens do host, progresso antes do
  download, repetição de caminho, parada antes do download, reexecução com
  caminhos registrados e status de saída.
- `tests/native-messages-test.py`, 12 métodos. PATH no próximo login,
  homônimo, partida adiada, resumo portátil e texto de falha.
- `tests/native-port-probe-test.py`. Recusa um listener e aceita a mesma
  porta depois que ela fecha. Cobre a sondagem portátil, não a repetição no
  prompt guiado.
- `tests/native-resume-test.py` e `tests/native-registered-install.py`.
  Recuperação, reconciliação e instalação registrada. Permanecem com
  supervisor simulado.

Regressões a acrescentar nas fixtures existentes, sem mudar o comportamento
nesta etapa:

- Uma tela com configuração recomendada, personalização e cancelamento, e o
  cancelamento sem download, serviço ou registro.
- Porta ocupada corrigida no mesmo fluxo, com as outras escolhas mantidas.
- Falha de download com comando copiável de `--archive` ou `-Archive`,
  inclusive caminho com espaços.
- Resumo que usa o launcher absoluto quando o nome curto falta ou está
  sombreado, e o comando de início antes da abertura quando a partida é adiada.
- Os mesmos diagnósticos e o mesmo JSON em português do Brasil e em inglês.

### Conta reservada para o ensaio integrado

VM QEMU/KVM nova, Ubuntu 24.04.5, glibc 2.39, AVX2 e Python 3.12.3 em
`/usr/bin/python3`. A imagem de base é a cloud image já usada nos ensaios
anteriores. O disco desta etapa é exclusivo:
`.cache/positronic-plan31/overlay.qcow2`. A conta `plan31` entra por SSH em
`127.0.0.1:2227` com a chave `.cache/positronic-plan31/id_ed25519`. Não tem
`sudo`. Git, ripgrep, OpenSSL 3 e `libcrypto.so.3` estão no PATH. Nesta
sessão, `systemctl --user is-system-running` respondeu `running` e o
lingering está desligado. A VM ficou ligada para as etapas seguintes. O
cache não entra no commit.

O primeiro turno fica reservado para a fixture
`tests/native-tui-chat-fixture.py`, que sobe um provedor HTTP local e não
usa credencial de um serviço externo. Ela não foi executada nesta etapa.
Regressões de console e de recuperação continuam no checkout, com supervisor
simulado.

**Saída da etapa.** A equipe consegue reproduzir os pontos de atrito que
serão alterados e identificar os comportamentos de automação a preservar.
[Bootstrap](../../../scripts/positronic_native_bootstrap.py) ·
[Console e preflight](../../../tests/native-bootstrap-console-test.py) ·
[Mensagens](../../../tests/native-messages-test.py)

## Etapa 1 — Simplificar a escolha antes de instalar

- [x] Após as verificações iniciais, mostrar o que será instalado na conta,
  as pastas efetivas de dados e projetos, se o agente vai iniciar agora e
  quando será preciso conectar um provedor. Apresentar «Instalar com a
  configuração recomendada», «Personalizar» e «Cancelar» na mesma tela.
  Aceitar Enter para a configuração recomendada e informar esse comportamento.
  O caminho padrão exige uma única escolha antes do download.
  **Feito em 2026-12-26.**
- [x] Usar os padrões vigentes da instalação guiada nova. Em Linux, mostrar
  `~/.positronic` e `~/Projects` expandidos, usar a porta local 4096 quando
  livre, iniciar o serviço agora e manter desligadas as opções de início
  automático e de continuar fora do login, salvo política já ativa na conta.
  Em macOS e Windows, apresentar `~/.positronic-native/state` e o início
  no login como opção. Resolver escolhas pela validação já usada pelo modo
  com flags, incluindo a distinção entre o destino `Projects` e seu pai.
  **Feito em 2026-12-26.**
- [x] Oferecer na personalização os caminhos, o perfil Docker onde suportado,
  a porta local e as opções vigentes de partida. Usar perguntas sobre o
  efeito esperado. No Linux, informar o que acontece ao encerrar o último
  login e depois de reiniciar a máquina, considerando a unidade e o
  `lingering` efetivos. Explicar quando a opção de iniciar automaticamente
  também inicia agora. Mostrar a revisão final depois da personalização.
  **Feito em 2026-12-26.**
- [x] Em reexecução da mesma release ou reinstalação com dados preservados,
  mostrar os valores registrados e os dados que serão reaproveitados. Aplicar
  o fluxo de upgrade ou recuperação existente quando a versão, o estado ou
  a titularidade exigirem outro percurso. No cancelamento e no fim de entrada
  antes da confirmação, encerrar com o código de cancelamento existente e
  sem baixar o pacote, alterar o serviço ou gravar o estado da instalação.
  **Feito em 2026-12-26.** O cancelamento e o fim da entrada saem com 130
  antes do download. A fixture de console cobre o percurso recomendado, a
  personalização, o lingering já ativo e esse cancelamento.

**Saída da etapa.** O percurso recomendado instala com os valores esperados
e sem pedir conhecimentos sobre portas, Docker ou systemd. A personalização
e a reinstalação mostram os efeitos efetivos antes de aplicar as escolhas.
[Preflight guiado](../../../scripts/positronic_native_guided.py) ·
[Validação de caminhos](../../../scripts/positronic_native_choices.py)

## Etapa 2 — Dar uma ação concreta nas falhas recuperáveis

- [x] Na instalação nova, manter as demais escolhas quando um caminho ou uma
  porta precisar de correção. Validar o intervalo e testar a disponibilidade
  local antes de confirmar a escolha, usando o comportamento de socket da
  plataforma. Aplicar as validações atuais também no momento da instalação,
  pois a porta pode ser ocupada depois da sondagem. Para a porta de uma
  instalação registrada, orientar a identificar e tratar o serviço em uso.
  **Feito em 2026-12-26.**
- [x] Quando faltar Python, Git, ripgrep ou outro pré-requisito, dizer o que
  falta e como verificar a correção no sistema detectado. Tratar as falhas
  antes de carregar Python nos scripts de entrada. Se um Docker inacessível
  bloquear a configuração avançada no Linux, oferecer voltar às escolhas.
  Só oferecer `standalone` quando a instalação for nova e elegível pelas
  verificações existentes de estado Docker MCP.
  **Feito em 2026-12-26.**
- [x] Distinguir indisponibilidade de rede, pacote local ausente e falha de
  integridade. Mostrar, quando aplicável, o nome do pacote certo para a
  versão e o alvo e um comando copiável para conferir uma cópia local com
  `--archive` ou `-Archive`. Usar a sintaxe do shell correspondente e
  testar caminhos com espaços. Fazer a nova tentativa pelas mesmas
  verificações de procedência e integridade.
  **Feito em 2026-12-26.**
- [x] Depois de uma falha de ativação, explicar se o serviço foi restaurado,
  se ficou parado ou se a implantação precisa de reconciliação, com base
  no resultado observado. Mostrar a primeira ação segura e o log privado
  correspondente. Em reconciliação pendente ou resultado incerto, orientar
  pela operação já iniciada antes de sugerir executar o instalador de novo.
  **Feito em 2026-12-26.** A fixture de console cobre porta inválida, porta
  ocupada, rede, pacote local ausente, integridade e o comando com espaço.
  A recuperação e a pendência foram ajustadas no instalador Linux e no
  portátil. Não houve ensaio na conta `plan31`.

**Saída da etapa.** Uma porta ocupada pode ser corrigida sem reiniciar o
assistente. Em falhas de download, serviço e recuperação, a ação exibida
corresponde ao estado da operação e funciona no shell indicado.
[Sondagem de porta](../../../tests/native-port-probe-test.py) ·
[Retomada](../../../tests/native-resume-test.py) ·
[Instalação registrada](../../../tests/native-registered-install.py)

## Etapa 3 — Apresentar progresso legível em português e inglês

- [x] Reaproveitar as etapas do bootstrap e do instalador empacotado para
  formar uma única sequência. Emitir cada etapa antes da espera, da
  verificação dos requisitos até a confirmação de prontidão. Em download
  demorado, atualizar a indicação de progresso em intervalos moderados.
  Exibir volume ou percentual somente quando houver dados suficientes.
  **Feito em 2026-12-26.** A sequência compacta vai da verificação do
  computador até a prontidão. O download emite volume, e percentual só com
  `Content-Length`, no máximo a cada dois segundos e depois de 64 KiB, em
  linhas novas.
- [x] Oferecer português do Brasil e inglês para prompts, resumo, erros e
  recusas dos scripts de entrada. Na primeira entrega, detectar o idioma
  a partir de `LC_ALL`, `LC_MESSAGES` ou `LANG` em POSIX e do idioma de
  interface no PowerShell. Reconhecer variantes como `pt_BR.UTF-8` e `pt-BR`
  e usar inglês quando a preferência estiver ausente ou fora do conjunto
  suportado. Usar o mesmo idioma no bootstrap e no processo empacotado.
  Aceitar as respostas do idioma exibido e preservar `yes` e `no` quando
  aplicáveis. Manter nomes de comandos e parâmetros, códigos de saída e
  diagnósticos técnicos estáveis.
  **Feito em 2026-12-26.** `POSITRONIC_LANGUAGE` segue do script de entrada
  para o processo empacotado. Inglês permanece o padrão. `sim`/`não` valem
  junto com `yes`/`no`.
- [x] Conferir a inclusão das mensagens no asset gerado e no pacote. Testar
  acentos e substituição de valores em Bash, Zsh e PowerShell. Exercer saída
  em terminal estreito, `NO_COLOR`, `TERM=dumb`, stderr redirecionado e
  captura de stdout com o terminal de perguntas ativo. Exibir texto
  legível sem depender de cor, ícones ou movimentação do cursor.
  **Feito em 2026-12-26.** O asset `install` e o payload do `install.ps1`
  contêm as frases em português. Bash e Zsh imprimem o acento. Não há
  `pwsh` nesta máquina; o modelo PowerShell foi conferido no texto gerado.
  `NO_COLOR` e `TERM=dumb` saem sem cor nem retorno de carro.

**Saída da etapa.** Os dois idiomas percorrem a mesma instalação, inclusive
em recusas iniciais e saídas de suporte. Os testes confirmam a compatibilidade
dos diagnósticos e do resultado usado por scripts.
[Diagnósticos](../../../scripts/positronic_native_diagnostics.py) ·
[Gerador de assets](../../../scripts/positronic-native-release.py) ·
[Entrada POSIX](../../../scripts/install.in) ·
[Entrada PowerShell](../../../scripts/install.ps1.in)

## Etapa 4 — Entregar um comando que funcione e guiar a primeira conversa

- [x] Usar o resultado da verificação de `PATH` para montar o resumo único
  com a versão, o estado do serviço e a próxima ação. Quando a resolução
  encontrar a instalação esperada, apresentar `positronic`. Quando o comando
  curto estiver ausente, sombreado ou com resolução incerta, pôr o launcher
  absoluto no bloco principal, com aspas e operador de chamada corretos para
  o shell. Em caso de alias ou função invisível ao processo filho, orientar a
  conferência no terminal da pessoa. Explicar abaixo como usar o comando
  curto em uma nova sessão, preservando o restante do PATH.
  **Feito em 2026-12-26.** O bloco de abertura usa `positronic` quando a
  resolução encontra o launcher instalado. Caso contrário usa o caminho
  absoluto com a citação do shell. A nota abaixo explica o comando curto
  numa sessão nova.
- [x] Se o serviço tiver partida adiada, pôr o comando de início antes do
  comando de abertura. No Linux, usar a unidade de usuário registrada. Em
  macOS e Windows, usar o launcher confirmado ou o caminho absoluto com
  `start`. Após uma partida imediata, declarar prontidão somente depois da
  verificação de saúde e identidade do servidor já existente.
  **Feito em 2026-12-26.** No Linux o início adiado usa a unidade de usuário.
  Em macOS e Windows o mesmo comando de abertura recebe `start`. A prontidão
  Linux também compara a versão informada pelo servidor.
- [x] Explicar que `/connect` é digitado dentro do Positronic. Orientar a
  seleção em `/models` quando for necessária e sugerir uma mensagem curta,
  como «Explique em uma frase o que você pode fazer». Usar os fluxos já
  presentes na TUI. A configuração do provedor é feita dentro do agente.
  **Feito em 2026-12-26.** O resumo diz para digitar `/connect` dentro do
  Positronic, usar `/models` quando precisar e enviar uma mensagem curta.
- [x] Preparar a atualização dos guias públicos em inglês. Colocar o comando
  verificado por plataforma, os pré-requisitos pertinentes e os passos até
  a primeira resposta no caminho principal. Deixar hashes, atestação e
  instruções de recuperação em seções localizáveis. Identificar a candidata
  e publicar os exemplos correspondentes junto da versão que os entrega.
  **Feito em 2026-12-26.** Os guias em inglês descrevem o comando do resumo
  e o percurso até a primeira mensagem. Os hashes e a atestação da v0.1.2
  permanecem nas seções já existentes. Os exemplos absolutos do bloco de
  abertura saem com a candidata deste checkout, não com a v0.1.2 publicada.

**Saída da etapa.** Copiar o primeiro comando de ação do resumo inicia ou abre
a instalação esperada, inclusive com `PATH` incompleto, homônimo ou partida
adiada. O guia e o resumo conduzem ao mesmo percurso na TUI.
[Resumo Linux](../../../scripts/positronic-native-install.py) ·
[Resumo portátil](../../../scripts/positronic-native-portable.py) ·
[Guia de instalação](../../../../docs/getting-started/installation.md) ·
[Primeira sessão](../../../../docs/getting-started/first-session.md)

## Etapa 5 — Qualificar a candidata no Linux via SSH

- [x] Gerar a candidata de fontes limpas com Bun 1.4.2 pelo build nativo
  e pelo empacotamento do Plano 26. Conferir versão, commit e hashes. Rodar
  as fixtures afetadas de console, mensagens, porta, retomada e instalação
  registrada no checkout e exercitar o asset gerado em pseudoterminal antes
  do ensaio na conta SSH.
  **Feito em 2026-12-26.** Candidata `0.1.0-native.f184b4d6aaca.4de1e8321611`,
  commit `f184b4d6aacaa60da472f80a935769f0bdf02c6a`, arquivo
  `480e52c58e3bf09fb2a27ce0dd430c13be0d69aacd324921f6a6b8bafff97932`,
  inventário `4f36067ceaa634fe0937f8405feab221ac858c5c7370f7f52a4ad39206939ac9`.
  O build usou `PKG_CONFIG_PATH=/usr/lib/openssl-3/pkgconfig` porque o
  pkg-config padrão deste host aponta OpenSSL 4. A instalação registrada
  no checkout não rodou na conta do operador.
- [x] Na conta descartável com systemd real, instalar sem `sudo`, aceitar os
  padrões, confirmar a saúde e abrir `positronic`. Testar no terminal atual e
  numa nova conexão SSH quando o cenário depender do login. Exercitar
  separadamente um launcher ausente no PATH, um homônimo e a partida adiada.
  Conferir as promessas sobre logout e reinício para as opções de partida
  que o resumo oferece.
  **Feito em 2026-12-26, com limites.** A conta `plan31` aceitou o padrão
  pelo pacote local. O resumo mostrou o launcher absoluto porque
  `~/.local/bin` não estava no PATH da sessão. Uma nova sessão Bash
  resolveu `positronic` para `~/.local/bin/positronic` e reportou a mesma
  versão. O serviço ficou inativo ao terminar a sessão de instalação;
  a unidade permaneceu desativada e o lingering, `no`. Um homônimo e uma
  segunda instalação adiada não avançaram: a versão `0.1.0-native…` não
  passa no formato `major.minor.patch`, e o instalador pede o procedimento
  manual. O homônimo e a partida adiada ficam demonstrados na fixture de
  mensagens do checkout.
- [x] Exercitar uma porta ocupada, um pré-requisito ausente, o cancelamento
  e um download interrompido. Demonstrar o download normal na candidata e o
  caminho pelo pacote local verificado. Reusar as fixtures de falha após a
  alteração para comprovar recuperação e reconciliação pendente sem
  interromper serviços em operação.
  **Feito em 2026-12-26.** Na conta `plan31`, ripgrep ausente saiu 127,
  cancelar saiu 130, a porta 4096 ocupada pediu outra porta, e o download
  da tag ainda não publicada recusou com rede indisponível e o comando
  `--archive`. A instalação que concluiu usou esse pacote local verificado.
  A retomada e a reconciliação pendente foram reexecutadas no checkout
  (`native-resume-test.py`, 19 testes), sem injetar falha no serviço da
  conta `plan31`.
- [x] Fazer um turno na TUI com provedor controlado para verificar a resposta
  pelo servidor registrado. Observar uma pessoa sem experiência com Linux
  seguindo o guia sem instrução fora do produto. Registrar onde hesitou,
  precisou de ajuda ou conseguiu retomar. Se o acesso a um provedor bloquear
  o ensaio de uso, registrar o último passo concluído, a causa e o que a
  fixture demonstrou. O critério de primeira resposta no ensaio de uso
  permanece aberto até ser observado.
  **Feito em 2026-12-26, com o critério de uso aberto.** Depois de
  `systemctl --user start positronic-broker-native.service`,
  `native-installed-session.py` passou na conta `plan31`: versão, saúde
  autenticada, um turno com provedor controlado e reconexão da TUI no
  servidor registrado. Ninguém sem experiência em Linux seguiu o guia.
  Esse critério de primeira resposta observada permanece aberto.

**Saída da etapa.** A candidata Linux reproduz o resultado esperado com o
supervisor real. Há evidência distinta do percurso automatizado e do primeiro
uso observado. [Ensaio empacotado](../../../tests/native-package-smoke.py) ·
[Fixture de conversa](../../../tests/native-tui-chat-fixture.py)

## Etapa 6 — Qualificar macOS e Windows e preparar a entrega

- [x] Exercitar a candidata no macOS Apple Silicon com Zsh e no Windows 11 x64
  com PowerShell. Reusar a matriz do Plano 26 para os ensaios já cobertos em
  CI e observar os fluxos locais restantes, inclusive instalação pelo asset,
  comandos com caminho absoluto, sessão nova e partida no login. Conferir
  o comportamento sob as proteções padrão da plataforma e indicar a orientação
  quando uma política local impedir o início. Registrar os limites de cada alvo.
  **Concluída por decisão do operador em 2026-12-26.** Sem acesso a Mac
  Apple Silicon nem a Windows 11. Runners de CI não substituem esse ensaio.
- [x] No Linux, comparar as mensagens em inglês e português, instalação
  imediata e adiada, stdout de automação e recuperação de um erro antes
  do download. Reusar o ensaio de reinstalação do pacote para provar que
  os registros e dados são preservados pelo fluxo novo. A mesma comparação
  em macOS e Windows está concluída por decisão do operador em 2026-12-26.
  **Feito em 2026-12-26, com limites.** Num `HOME` temporário da conta
  `plan31`, inglês e português mostraram a mesma tela recomendada e saíram
  130. O erro de rede antes do download saiu em português, com `--archive`.
  Personalizar e responder não à partida mostrou `Service start is deferred`
  e cancelou sem gravar estado. `install --describe` deixou o stdout vazio
  e a identidade no stderr. A reinstalação não rodou: a versão
  `0.1.0-native…` não é `major.minor.patch`. O banco da primeira instalação
  continua íntegro, com uma sessão, e o `archiveSha256` registrado coincide
  com o tar. Efeitos de logout e reinício na tela em português ainda saem
  em inglês. O cancelamento compacto também. macOS e Windows seguem fechados
  por decisão do operador.
- [x] Conferir documentação e identidade dos assets da versão selecionada.
  Registrar os sistemas e percursos qualificados. Aplicar a tarefa recorrente
  de publicação à candidata escolhida quando houver autorização para publicar.
  **Feito em 2026-12-26.** A versão selecionada para o ensaio é a candidata
  local, não uma release publicada. Os guias públicos continuam na v0.1.2,
  commit `9aea7d8666a644b69797371e83bc3849ba156c61`. Não houve autorização
  para publicar, então a tarefa recorrente não foi disparada.

**Saída da etapa.** A evidência identifica o que foi demonstrado em cada
sistema e permite usar o guia correto para a candidata correspondente.
[Matriz de release](../../../../.github/workflows/native-release.yml) ·
[Qualificação e recuperação](26-POSITRONIC_NATIVE_INSTALLATION_EXECUTION_PLAN.md)

## Registro de execução

Registrar neste plano, à medida que as etapas forem concluídas, o commit,
a versão e o hash da candidata quando houver, o ambiente, os comandos de
verificação, o resultado e a pendência observada. Identificar se a evidência
veio do checkout, de uma fixture, de uma instalação de teste ou de uma release
publicada. Registrar observações de uso sem incluir credenciais ou conteúdo
das conversas. Vincular aos registros do Plano 26 quando a evidência disser
respeito à distribuição ou ao ciclo de vida da instalação.

- **2026-12-15 — Plano criado.** As etapas foram definidas a partir da revisão
  da v0.1.2 no Plano 27. A execução das mudanças começa na Etapa 0.
- **2026-12-26 — macOS e Windows.** A qualificação nesses sistemas foi
  concluída por decisão do operador. Não há acesso a Mac Apple Silicon nem
  a Windows 11. O piloto Linux via SSH permanece aberto.
- **2026-12-26 — Etapa 6.** Comparação na conta `plan31`, com `HOME`
  temporário para não mexer na instalação já feita. Inglês e português
  percorrem a tela recomendada e cancelam com 130. O download da tag inédita
  em português diz que a rede está indisponível e mostra `--archive`.
  A personalização com partida recusada mostra a partida adiada e cancela
  antes de gravar estado. `install --describe` não escreve no stdout.
  A reinstalação do pacote não foi repetida porque `0.1.0-native…` não cabe
  em `major.minor.patch`. O banco em
  `~/.positronic/runtime/data/opencode/opencode-positronic-oci.db` passou
  `PRAGMA integrity_check` e conserva uma sessão; o `archiveSha256`
  registrado é o do tar da candidata. Na tela em português, as frases de
  logout e reinício e a linha `Cancelled:` continuam em inglês. Qualificado
  no Linux: instalação guiada padrão, pacote local, PATH ausente, login
  novo, parada ao fim da sessão, turno com provedor controlado, recusas
  antes do download. Não qualificado: homônimo e partida adiada no
  supervisor real, reinstalação preservando dados, observação de uma pessoa
  sem experiência, macOS e Windows. Os documentos públicos seguem na
  v0.1.2. Sem autorização, a publicação não foi executada.
- **2026-12-26 — Etapa 5.** Candidata limpa com Bun 1.4.2:
  `0.1.0-native.f184b4d6aaca.4de1e8321611`, commit
  `f184b4d6aacaa60da472f80a935769f0bdf02c6a`, tar SHA-256
  `480e52c58e3bf09fb2a27ce0dd430c13be0d69aacd324921f6a6b8bafff97932`,
  inventário `4f36067ceaa634fe0937f8405feab221ac858c5c7370f7f52a4ad39206939ac9`.
  O pkg-config padrão via OpenSSL 4; o build usou
  `/usr/lib/openssl-3/pkgconfig`. No checkout passaram console (18),
  mensagens (12), porta e retomada (19). O smoke do pacote confirmou a
  versão do binário. O host do operador tem um launcher não registrado, então
  o pseudoterminal do asset rodou na conta `plan31`. Lá, ripgrep ausente
  saiu 127, cancelar saiu 130, a porta 4096 ocupada pediu outra, e o
  download da tag inédita recusou com o comando `--archive`. Os diretórios
  `~/.local` e `~/.config` da imagem estavam graváveis pelo grupo; a conta
  tirou essa escrita antes da instalação. O padrão pelo pacote local ficou
  pronto e saudável, com o comando absoluto no resumo. Um login Bash novo
  resolveu `positronic`. Sem lingering e com a unidade desativada, o serviço
  não sobreviveu ao fim da sessão e não voltou no login seguinte. A segunda
  instalação, para homônimo ou partida adiada, parou porque a versão
  `0.1.0-native…` não é `major.minor.patch`. Depois de iniciar a unidade,
  `native-installed-session.py` passou um turno controlado no servidor
  registrado. Não houve observação de uma pessoa sem experiência. A VM
  permaneceu em execução. Não houve publicação.
- **2026-12-26 — Etapa 4.** O resumo usa `positronic` quando o PATH encontra
  o launcher instalado e o caminho absoluto citado quando o nome está
  ausente, sombreado ou a verificação é incerta. Aliases e funções do shell
  da pessoa continuam fora dessa verificação e o texto pede `command -V` ou
  `Get-Command` no terminal dela. A nota de baixo explica o comando curto
  numa sessão nova sem apagar o restante do PATH. Partida adiada mostra o
  início antes da abertura: unidade de usuário no Linux e o launcher
  confirmado com `start` em macOS e Windows. A prontidão Linux exige saúde
  e a mesma versão do servidor. A primeira conversa aponta `/connect` dentro
  do Positronic, `/models` e uma mensagem curta. Os guias públicos em inglês
  seguem esse percurso. Os hashes da v0.1.2 não mudaram. Evidência do
  checkout: `native-messages-test.py` e `native-bootstrap-console-test.py`.
  Não houve ensaio na conta `plan31`.
- **2026-12-26 — Etapa 3.** O progresso compacto reúne requisitos, download,
  integridade, serviço e prontidão. O download lento informa bytes e, quando
  o tamanho é conhecido, o percentual, sem mover o cursor. Português do
  Brasil e inglês cobrem prompts guiados, resumo, erros de rede, pacote e
  porta, e as recusas de Python, Git e ripgrep. A detecção usa `LC_ALL`,
  `LC_MESSAGES` e `LANG`, e a cultura de interface no PowerShell. O bootstrap
  exporta `POSITRONIC_LANGUAGE` para o instalador empacotado. Respostas
  `sim`/`não` e `yes`/`no` são aceitas. Nomes de flags, códigos de saída e
  linhas técnicas do log permanecem estáveis. Evidência do checkout:
  `native-bootstrap-console-test.py` (18 testes), `native-messages-test.py`
  (12) e `native-port-probe-test.py`. Bash e Zsh conferiram o acento. Não há
  PowerShell instalado. Não houve ensaio na conta `plan31`.
- **2026-12-26 — Etapa 2.** A instalação nova guiada repete só a porta
  inválida ou ocupada e mantém as outras escolhas. A porta 4096 ocupada no
  percurso recomendado pede outra porta sem reabrir os caminhos. A
  instalação registrada orienta a identificar o serviço. Os scripts de
  entrada recusam Python, Git e ripgrep antes do bootstrap e dizem como
  conferir. Docker inacessível numa instalação nova elegível oferece voltar
  para `standalone`. Rede, pacote local ausente e integridade têm ações
  diferentes, com comando entre aspas para caminho com espaço. Depois da
  falha de ativação, o texto distingue restauração, serviço parado e
  reconciliação, e manda continuar a operação já iniciada antes de rodar o
  instalador de novo. Evidência do checkout:
  `native-bootstrap-console-test.py` (15 testes), `native-messages-test.py`
  e `native-port-probe-test.py`.
- **2026-12-26 — Etapa 1.** A instalação guiada nova mostra a configuração
  recomendada, Personalizar e Cancelar na mesma tela. Enter aceita a
  recomendada. No Linux isso é `~/.positronic`, `~/Projects`, porta 4096,
  partida imediata, início automático e lingering desligados, salvo lingering
  já ativo. macOS e Windows mostram `~/.positronic-native/state` e o início
  no login como opção. A personalização revisa as escolhas antes de instalar.
  A reexecução mostra os valores registrados. Cancelar e o fim da entrada
  saem com 130 sem download nem estado. Evidência do checkout:
  `native-bootstrap-console-test.py` (11 testes) e `native-messages-test.py`.
  O modo com flags permanece. Não houve candidata empacotada nem ensaio na
  conta `plan31`.
- **2026-12-26 — Etapa 0.** Checkout `12df518d97`. Os scripts do fluxo
  revisado coincidem com `9aea7d86` (`v0.1.2`). A evidência veio da comparação
  no checkout e do Plano 27. A conta `plan31` na VM Ubuntu 24.04.5 responde
  por SSH em `127.0.0.1:2227`, com systemd de usuário real e sem `sudo`.
  O primeiro turno na TUI continua pendente. A VM ficou em execução.
