# Plano 27 — Experiência de instalação e primeiro uso do Positronic

**Fechado em 2026-12-26.** Melhorar o fluxo do instalador nativo desde o primeiro comando até
a abertura da TUI. Começar pelo Linux via SSH, onde o problema foi observado,
e aplicar a apresentação e o comando de abertura aos demais alvos suportados.

## Evidência e resultado esperado

Em 2026-12-10, a release `v0.1.1` foi instalada com sucesso no Ubuntu 24.04
x86-64 de uma VPS. A tentativa como root parou antes de alterar a implantação.
Na sessão SSH com a conta comum, o instalador validou o pacote, habilitou
lingering e confirmou a saúde do serviço. O usuário escolheu não habilitar
a inicialização automática.

A instalação ofereceu `/home/bill/.positronic-new` para o estado, mostrou
`/home/bill` como pai de `Projects` e orientou a abrir a TUI com
`/home/bill/.local/bin/positronic`. A saída repetiu checagens do bootstrap
e do instalador do pacote. O JSON e a mensagem de encerramento do bootstrap
apareceram depois da instrução de abertura.

| Escolha ou ação | Resultado em uma instalação Linux nova |
| --- | --- |
| Diretório de estado privado | `~/.positronic`, por exemplo `/home/bill/.positronic` |
| Diretório de projetos | `~/Projects`, por exemplo `/home/bill/Projects` |
| Abrir a TUI | Digitar `positronic` no terminal |

## 1. Corrigir os caminhos apresentados

- [x] Usar `~/.positronic` como padrão Linux de primeira instalação, com
  a mesma resolução nos modos guiado e com flags. Aceitar um caminho
  alternativo explícito. Se o padrão já estiver ocupado, for um link ou
  tiver permissões incompatíveis, explicar o problema e oferecer a escolha
  de outro diretório privado. Em automação, retornar um erro acionável
  antes do download ou de alterações na implantação.
- [x] Perguntar pelo diretório de projetos efetivo e mostrar `~/Projects`
  expandido no prompt e no resumo. Resolver essa escolha para o pai
  esperado pelo runtime. Pela ADR 0005, `POSITRONIC_PROJECTS=$HOME` produz
  `$HOME/Projects/<name>`. Gravar `$HOME/Projects` como pai produziria
  `Projects/Projects`. Para uma escolha personalizada no fluxo guiado,
  aceitar um caminho de destino como `/dados/Projects`, explicar a
  convenção do nome e validar o pai mesmo quando `Projects` ainda não
  existe. Preservar o significado das flags existentes que recebem o
  pai e documentar a diferença.
- [x] Reutilizar os caminhos registrados em upgrade, reinstalação com
  dados preservados e recuperação. Preservar estado em
  `~/.positronic-new` de instalações existentes, projetos, histórico e
  credenciais. Para macOS e Windows, manter as regras de localização e
  privacidade do estado e mostrar o destino efetivo dos projetos.

[ADR 0005 — Organização de projetos](../../decisions/0005-project-organization.md) ·
[Seleção guiada](../../../scripts/positronic_native_guided.py) ·
[Validação de caminhos](../../../scripts/positronic_native_choices.py)

Em 2026-12-10, Bill autorizou a etapa 1 e o commit. As fixtures Linux do
checkout cobriram os padrões nos dois modos, a nova tentativa após um caminho
inválido, um destino personalizado sem `Projects` criado, a recusa antes do
download e a reexecução com registros ativos e removidos em
`~/.positronic-new`. As mesmas fixtures verificaram a seleção portátil em
processo Linux. Os testes de mensagens, retomada e remoção passaram.
O ensaio guiado via SSH foi feito em 2026-12-26 e está registrado abaixo.
A execução em macOS e Windows está concluída por decisão do operador em
2026-12-26, sem acesso a essas máquinas.

## 2. Fazer o comando `positronic` funcionar

- [x] Padronizar a abertura da TUI com `positronic`, conforme a convenção
  dos agentes. No Linux, verificar a resolução do launcher instalado em
  `~/.local/bin`. Distinguir o PATH da sessão atual do PATH de uma nova
  sessão SSH. Para macOS, validar no shell suportado. Para Windows,
  validar a resolução de `positronic.cmd` como `positronic` no
  PowerShell.
- [x] Se o diretório do launcher estiver fora do PATH, orientar a correção
  no escopo da conta para o shell ou sistema detectado e indicar se é
  preciso abrir uma nova sessão. Explicar como identificar e resolver um
  comando homônimo que sombreie o launcher. Exibir o caminho absoluto
  como recurso de recuperação quando necessário. Qualquer registro
  persistente provido pelo instalador deve ser idempotente, preservar
  configurações e entradas preexistentes e ter remoção limitada ao que o
  Positronic controla.
- [x] Usar `positronic` no resumo e nos guias de instalação e primeira
  sessão correspondentes ao artefato que entregar a mudança. Dar a
  instrução de partida do serviço quando ela estiver adiada. Após a
  primeira abertura, apresentar `/connect` para configurar o provedor.

Em 2026-12-10, Bill autorizou a etapa 2 e o commit. O instalador verifica
a resolução com o PATH herdado e orienta o ajuste na sessão atual e na
conta. A configuração persistente fica a cargo do usuário. A orientação
inclui a consulta de aliases e funções no shell que os definiu.

O checkout passou 43 testes de mensagens, bootstrap, retomada, registro
removido e quiescência. Os testes de mensagens exercitaram a correção no
shell atual, a resolução num novo login Bash, um homônimo encontrado
antes do launcher e a sequência de partida adiada, abertura e `/connect`.
O ensaio Linux confirmou `positronic --version` e abriu a TUI pelo comando
`positronic` em um login Bash. A fixture usou um supervisor descartável,
o binário v0.1.1 em cache e os scripts atuais. O ensaio empacotado portátil
ganhou consultas ao Zsh e ao PowerShell para conferir o launcher e a versão.
A qualificação via SSH foi feita em 2026-12-26 e está registrada abaixo.
A execução em macOS e Windows está concluída por decisão do operador em
2026-12-26, sem acesso a essas máquinas.

[Comando de abertura](../../../../docs/getting-started/installation.md#open-positronic) ·
[Primeira sessão](../../../../docs/getting-started/first-session.md)

## 3. Tornar a saída do instalador legível

- [x] Usar perguntas curtas que expliquem as escolhas. No Linux,
  distinguir iniciar agora, habilitar a unidade para iniciar com o
  gerenciador de usuário e manter o gerenciador ativo fora do login
  com lingering. Mostrar as consequências após sair do SSH e após
  reiniciar a máquina, com base na combinação efetiva das opções.
  Habilitar a unidade com lingering desativado pode exigir que o usuário
  volte a entrar na conta após o reboot. Manter os padrões de perfil,
  porta e ativação já suportados.
- [x] Apresentar o fluxo do bootstrap e do instalador do pacote como uma
  única sequência. Mostrar a etapa atual antes de esperas, como download,
  partida do serviço e verificação de saúde. Usar rótulos curtos e
  legíveis, com cor e símbolos opcionais, respeitando `NO_COLOR` e
  usando texto simples em terminais limitados ou saídas redirecionadas.
- [x] Encerrar uma vez, com a versão, o estado do serviço, as opções
  efetivas de inicialização e o próximo comando. Mostrar «running and
  healthy» somente quando a prontidão tiver sido confirmada. Distinguir
  uma instalação preparada com partida adiada. Referenciar os logs
  privados de forma discreta no sucesso e junto à ação corretiva em
  caso de falha.
- [x] Manter hashes, commit, inventário e detalhes de recuperação no
  diagnóstico privado, com a proteção e a filtragem atuais. Preservar
  o JSON em stdout, os códigos de saída e os contratos de automação
  existentes. No uso guiado em terminal, evitar que o JSON ou uma
  mensagem redundante do bootstrap apareçam depois do resumo. Verificar
  também o caso em que stderr é interativo e stdout é capturado.
- [x] Dar aos erros uma causa e uma ação concreta. Para a conta root,
  orientar a entrar com a conta comum e executar sem `sudo`. Informar
  «nenhuma alteração aplicada» apenas em recusa anterior à implantação.
  Diferenciar recuperação concluída de reconciliação pendente.

Exemplo do encerramento esperado no cenário da VPS.

```text
Positronic 0.1.1 is ready

  Service                 Running and healthy
  Automatic startup       Disabled
  Lingering               Enabled
  After SSH disconnect    Keeps running
  After reboot            Start manually

Open Positronic
  positronic

Use /connect to configure your provider.
```

[Bootstrap](../../../scripts/positronic_native_bootstrap.py) ·
[Diagnóstico](../../../scripts/positronic_native_diagnostics.py) ·
[Instalador Linux](../../../scripts/positronic-native-install.py) ·
[Instalador macOS e Windows](../../../scripts/positronic-native-portable.py)

Em 2026-12-10, Bill autorizou a etapa 3. O fluxo normal mostra o progresso
em stderr e um resumo após confirmar a prontidão ou concluir a instalação
com partida adiada. As opções explícitas de diagnóstico continuam exibindo
a identidade do pacote. No Linux, a mensagem após o reboot usa o estado da
unidade e o lingering observados. A instalação guiada omite o JSON com
stdout interativo e conserva os mesmos campos quando stdout é capturado.

Passaram 74 testes de console, mensagens, retomada, quiescência, registro
removido, purge e inventário no checkout. Uma fixture Linux com o
executável v0.1.1 em cache e os scripts atuais gerou e executou o bootstrap
em PTY e com stderr interativo e stdout capturado. O ensaio confirmou
progresso antes das esperas, resumo único, JSON, prontidão, partida adiada
e permissões e filtragem dos logs. Com um supervisor descartável, a fixture
também exercitou a abertura da TUI, a recuperação e a reconciliação. O teste
de recusa de root usou um UID simulado. A candidata via SSH foi ensaiada
em 2026-12-26, como registrado abaixo. Os terminais nativos de macOS e
Windows estão concluídos por decisão do operador em 2026-12-26, sem
acesso a essas máquinas.

## Candidata Linux para ensaio

Em 2026-12-10, Bill pediu que a versão com as três etapas ficasse
disponível para teste. A candidata local `0.1.2` foi construída em
Ubuntu 24.04 x86-64 com glibc 2.39 e Bun 1.4.2 a partir de um
checkout limpo e isolado no commit `e07ed6346819a7257d91ada59b3224c61094fce2`.
O commit foi preservado em `source.bundle`, ao lado do registro de build.

Os arquivos estão em `dist/positronic-plan27/e07ed634/`. Transfira
`positronic-0.1.2-plan27-linux-x86_64-test.tar` e seu `.sha256` para o
host de ensaio. O SHA-256 do bundle é
`9f053e7208302576c3f0f29b82bc8877dc0ec588077f3d203f5d501e5c8872ff`.
O bundle contém o bootstrap, o arquivo da candidata, os hashes e as
instruções para uma conta de teste sem instalação registrada. Use
`sh ./install --archive ./positronic-0.1.2-linux-x86_64.tar.gz` após
extrair o bundle e conferir seus hashes.

O executável extraído reportou `0.1.2` em Ubuntu 24.04, e os dois
bootstraps verificaram os hashes e o inventário do pacote. O instalador
e o tar entregues passaram em PTY Linux com supervisor descartável,
inclusive com stderr interativo e stdout capturado. A fixture também
confirmou a abertura da TUI, partida adiada, reconciliação, upgrade,
rollback e remoção. Os 74 testes de regressão passaram no checkout
isolado. O ensaio por SSH numa conta com o gerenciador systemd real
foi feito em 2026-12-26 e está registrado abaixo. Os ensaios nativos em
macOS e Windows estão concluídos por decisão do operador em 2026-12-26,
sem acesso a essas máquinas.

## Verificação e critérios de conclusão

- [x] Exercitar o asset guiado de uma candidata em conta Linux descartável
  via SSH, aceitando os caminhos padrão. Confirmar o estado gravado em
  `~/.positronic`, a raiz efetiva `~/Projects` e a abertura da TUI com
  `positronic` em uma nova sessão, apontando para a versão e o serviço
  esperados. Cobrir uma conta com `~/.local/bin` fora do PATH atual e a
  presença de um comando homônimo. Feito em 2026-12-26 com a `v0.1.2`
  publicada. O registro está na seção seguinte.
- [x] Cobrir com as fixtures existentes o padrão por flags, a escolha
  personalizada, a recusa de estado padrão ocupado e a reexecução usando
  os caminhos registrados, inclusive `~/.positronic-new`. Confirmar que
  a resolução dos projetos acrescenta `Projects` uma única vez.
- [x] Comparar a saída em PTY com a de automação. Verificar a presença de
  progresso antes das esperas, um único resumo nos casos ativo e adiado,
  a distinção entre as políticas de inicialização, a recusa como root e
  os resultados de falha após alteração. Conferir que stdout capturado
  continua produzindo o JSON esperado e que os logs privados conservam
  proteção e filtragem.
- [x] Ensaiar o comando e a apresentação nos terminais dos alvos macOS e
  Windows antes de declarar a experiência qualificada nesses sistemas.
  Registrar os resultados por checkout, fixture ou release instalada.
  Reusar a evidência do pacote e da recuperação quando o delta permitir.
  **Concluída por decisão do operador em 2026-12-26.** Sem acesso a Mac
  Apple Silicon nem a Windows 11. Runners de CI não substituem esse ensaio.

[Testes de mensagens](../../../tests/native-messages-test.py) ·
[Testes de console](../../../tests/native-bootstrap-console-test.py) ·
[Ensaio empacotado](../../../tests/native-package-smoke.py) ·
[Instalação registrada](../../../tests/native-registered-install.py)

## Ensaio SSH em 2026-12-26

Conta `plan27` em uma VM Ubuntu 24.04.5 nova, acessada por SSH em
`127.0.0.1:2226`. O asset foi o `install` publicado da `v0.1.2`, SHA-256
`d526510887fe73ce32cf7c94b0dd1cca3a3ba2d1678e51cce04465e826aeaca9`, com o
tar Linux `0c00073ea6b1a257047ff946c7fc3eea386eb2c6520dc48d657138997359ebc8`.
O fluxo guiado aceitou os sete padrões com Enter. O `PATH` dessa sessão era
`$HOME/shadow:/usr/bin:/bin`, e `shadow/positronic` era um comando homônimo.

O registro gravou o estado em `/home/plan27/.positronic` e o pai dos
projetos em `/home/plan27`, com a raiz efetiva `/home/plan27/Projects`.
O resumo mostrou `Positronic 0.1.2 is ready`, serviço saudável na porta
4096, início automático desligado e lingering desligado. O instalador avisou
que o homônimo vinha antes do launcher e deu
`/home/plan27/.local/bin/positronic` como caminho absoluto.

Com lingering desligado, o serviço parou quando a sessão de instalação
encerrou, como o resumo descreve. Num login Bash novo, `positronic` resolveu
para `~/.local/bin/positronic` e reportou `0.1.2`. Depois de
`systemctl --user start`, a TUI abriu nessa versão e mostrou `/connect`.
Numa sessão sem `~/.local/bin` no `PATH`, o nome curto não foi encontrado e
o launcher absoluto reportou `0.1.2`. A VM e a conta foram descartadas ao
fim do ensaio.

## Revisão da experiência da v0.1.2 em 2026-12-15

A execução das propostas está no [Plano 31](31-POSITRONIC_INSTALLER_UX_EXECUTION_PLAN.md), arquivado com a `v0.1.3`.

A v0.1.2 publicada já mostra o progresso, confirma a saúde do serviço,
verifica como o terminal encontra `positronic` e aponta para `/connect`.
A revisão comparou o código do instalador do commit publicado `9aea7d86`
com o checkout. Os scripts do fluxo revisado são os mesmos. A evidência
da release registra instalação guiada e serviço saudável via SSH em Ubuntu,
com um pacote previamente obtido e verificado. O download direto na VM
atingiu o limite de inatividade e o primeiro turno na TUI não foi concluído
naquele ensaio. Os ciclos de macOS e Windows rodaram em ambientes de CI.
[Notas da v0.1.2](../../../../docs/reference/release/0.1.2.md#evidence-and-limits)

No checkout, passaram 10 testes de console, 12 de mensagens e a fixture
que recusa uma porta ocupada e aceita a mesma porta depois de liberada.
Esses testes exercitam o comportamento atual em fixtures Linux.

### Achados da revisão

- **Antes de instalar.** O guia apresenta comandos de verificação, requisitos
  técnicos e notas de remoção antes de indicar como abrir o agente. No
  terminal, a primeira instalação já pede caminhos, `Profile`, `Loopback port`
  e, no Linux, decisões sobre iniciar agora, iniciar automaticamente e
  `lingering`. O modo compacto exibe os caminhos escolhidos no preflight,
  omite o resumo dos efeitos no serviço e segue para o download logo após as
  escolhas. [Guia de instalação](../../../../docs/getting-started/installation.md#install-release-012) ·
  [Escolhas guiadas](../../../scripts/positronic_native_guided.py) ·
  [Apresentação no terminal](../../../scripts/positronic_native_diagnostics.py)
- **Durante uma falha.** A escolha de caminho inválido já permite tentar de
  novo no mesmo prompt. Porta inválida ou ocupada encerra o fluxo mesmo quando
  a pessoa poderia corrigir só a porta. A orientação padrão pede para repetir
  o comando. Se o download parar, a saída menciona a opção de pacote local,
  mas não monta o comando para o asset em uso. [Escolhas guiadas](../../../scripts/positronic_native_guided.py) ·
  [Bootstrap](../../../scripts/positronic_native_bootstrap.py)
- **Depois de instalar.** A orientação para `PATH` ausente ou um comando
  homônimo aparece antes do resumo. O bloco final continua indicando
  `positronic` como comando de abertura em ambos os casos. Em macOS e
  Windows, com a partida adiada, o bloco também indica `positronic start`.
  O serviço pode estar saudável enquanto a pessoa ainda precisa descobrir
  qual comando abre a instalação certa e como conectar um modelo.
  [Finalização no Linux](../../../scripts/positronic-native-install.py) ·
  [Finalização portátil](../../../scripts/positronic-native-portable.py) ·
  [Primeira sessão](../../../../docs/getting-started/first-session.md)

### Proposta para a próxima revisão do fluxo

1. **Começar com uma configuração recomendada.** Explicar que o agente será
   instalado na conta atual e roda diretamente na máquina, sem exigir Docker
   para o uso básico. Informar que a conta do provedor será conectada depois,
   dentro do Positronic. Mostrar as pastas efetivas de dados e projetos e
   o que acontecerá com o serviço. Oferecer «Instalar», «Personalizar» e
   «Cancelar» na mesma tela de revisão. Em uma reinstalação, mostrar quais
   pastas e configurações serão reaproveitadas. Na documentação, deixar visíveis
   o comando verificado, os requisitos por sistema e o caminho até a primeira
   conversa, com instruções de suporte disponíveis em seções próprias.
2. **Perguntar pelo efeito que a pessoa deseja.** Usar rótulos como «Iniciar
   agora», «Continuar rodando depois que eu sair do SSH» e «Iniciar
   automaticamente», com a consequência após sair e após reiniciar. Manter
   as opções atuais de inicialização como opt-in. Oferecer Docker somente
   entre as escolhas personalizadas do Linux. Usar a porta padrão quando
   estiver livre e apresentar a escolha de outra porta quando necessário.
3. **Mostrar progresso em linguagem comum.** Reaproveitar a sequência que
   já existe, com textos como «Verificando o que seu computador precisa»,
   «Baixando o Positronic» e «Verificando se o Positronic está pronto».
   Durante esperas longas, informar que o processo continua ativo e exibir
   volume baixado quando houver dados para isso. Usar mensagens curtas,
   legíveis em SSH e em terminais estreitos. A apresentação deve funcionar
   em texto simples e respeitar `NO_COLOR`. Propor inglês e português do
   Brasil para as mensagens guiadas, incluindo as recusas dos scripts de
   entrada, com comandos, opções e diagnósticos técnicos estáveis.
4. **Resolver no ponto da falha sempre que for seguro.** Pedir outra porta
   mantendo as escolhas feitas. Se o Docker estiver inacessível em uma
   instalação nova e elegível, oferecer voltar e escolher o modo sem Docker.
   Identificar pré-requisitos em falta e oferecer orientação para o sistema
   detectado. Em falha de download, mostrar uma tentativa copiável com o
   pacote local verificado, quando disponível. Em falhas após alterações,
   indicar o estado observado, a ação segura e o caminho do log privado.
   Se a recuperação ainda estiver pendente, orientar a reconciliação antes
   de qualquer nova tentativa.
5. **Terminar com um comando que funcione.** Quando o terminal identificar
   o launcher esperado, destacar `positronic`. Caso ele esteja ausente ou
   sombreado, usar o caminho absoluto com a sintaxe do shell no próprio
   bloco de abertura e explicar como habilitar o comando curto depois. Se a
   partida foi adiada, mostrar primeiro um comando de início utilizável.
   Apresentar `Positronic instalado` e o estado do serviço, incluindo se ainda
   será preciso iniciá-lo. No primeiro uso, mostrar onde digitar `/connect`,
   como escolher um modelo quando necessário e uma primeira mensagem simples,
   como «Explique em uma frase o que você pode fazer».

Preservar as verificações de procedência e integridade, as decisões de
privilégio por conta, os códigos de saída, a estrutura JSON, as flags e a
proteção dos logs. A primeira entrega proposta é o caminho recomendado no
Linux via SSH, com a falha recuperável e a abertura pelo comando correto.
Reusar os textos e a estrutura nos outros alvos. A qualificação nativa em
macOS e Windows está concluída por decisão do operador em 2026-12-26,
nas mesmas condições do [Plano 26](26-POSITRONIC_NATIVE_INSTALLATION_EXECUTION_PLAN.md).

### Como validar a proposta

- Observar uma pessoa sem experiência em Linux seguindo o guia em uma conta
  descartável via SSH. Conferir se ela explica o que será instalado, escolhe
  os padrões e chega a uma primeira resposta com apenas o guia e as mensagens
  do produto. Registrar etapas confusas e pedidos de ajuda sem coletar
  credenciais ou o conteúdo da sessão.
- Exercitar porta ocupada, download interrompido, comando ausente ou
  homônimo e partida adiada. Em cada cenário, confirmar que a ação exibida
  pode ser seguida e leva ao resultado descrito. Conferir terminal estreito,
  `NO_COLOR`, idiomas, saída capturada e paridade dos contratos de automação.
