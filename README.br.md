<p align="center">
  <img src="docs/assets/readme/banner.webp" width="880" alt="Marca Positronic. Scientific R&D operating system. More science. Less busywork. Connected scientific intelligence.">
</p>

<h1 align="center">Positronic</h1>

<p align="center">
  <strong>Um agente persistente para equipes de pesquisa e desenvolvimento.</strong><br>
  Projetos, ferramentas autorizadas, procedimentos reutilizáveis e o registro do trabalho ficam no mesmo lugar, e a decisão científica continua com quem conduz a pesquisa.
</p>

<p align="center">
  <a href="README.md">English</a>
  &nbsp;·&nbsp;
  <strong>Português</strong>
  &nbsp;·&nbsp;
  <a href="README.es.md">Español</a>
  &nbsp;·&nbsp;
  <a href="docs/README.md">Documentação</a>
  &nbsp;·&nbsp;
  <a href="LICENSE">MIT</a>
</p>

<p align="center">
  <a href="https://github.com/p-bean-labs/positronic/actions/workflows/check.yml"><img src="https://github.com/p-bean-labs/positronic/actions/workflows/check.yml/badge.svg" alt="estado do workflow check"></a>
  <a href="https://github.com/p-bean-labs/positronic/releases/latest"><img src="https://img.shields.io/github/v/release/p-bean-labs/positronic?label=release" alt="Release mais recente"></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/p-bean-labs/positronic" alt="licença MIT"></a>
</p>

<p align="center">
  <strong>Release 0.1.4</strong> (em preparação) · Linux x86-64 · macOS Apple Silicon · Windows x64 · <a href="#instalar">Instalar</a> · <a href="docs/README.md">Documentação</a>
</p>

> **Escopo.** Esta página descreve o produto, a release 0.1.4 em preparação e a instalação publicada. O que uma instalação faz depende da versão instalada, da configuração e das permissões; o [guia de arquitetura](docs/concepts/architecture.md) e a [referência de capacidades](docs/reference/capabilities/README.md) são onde um contrato é declarado. A release **0.1.4** está nas [notas de versão](docs/reference/release/0.1.4.md); a **0.1.3** continua sendo a instalação publicada, e [Instalar](#instalar) registra o que já foi e o que ainda não foi exercitado nesses arquivos.

A interface de terminal se conecta à instância configurada do `opencode serve`, o servidor que é a autoridade das sessões e dos serviços Positronic. A tela abaixo é uma captura de desenvolvimento desse terminal, pronta para receber um pedido.

<p align="center">
  <img src="docs/assets/readme/launcher.webp" width="880" alt="Terminal do Positronic com o campo de pedido vazio.">
</p>

## O que o Positronic faz

Documentos, dados, scripts, protocolos e decisões de um laboratório costumam viver separados. O Positronic é a camada operacional que os coloca no contexto de um projeto, com uma pessoa nos dois extremos: a equipe define os limites e a equipe revisa o resultado.

<table>
  <tr>
    <td width="33%" align="center" valign="top">
      <img src="docs/assets/readme/icon-connections.png" width="84" alt="Três nós conectados."><br><br>
      <strong>Capacidade</strong><br>
      <sub>Projetos, arquivos e as ferramentas que a equipe autoriza compartilham o mesmo contexto de trabalho.</sub>
    </td>
    <td width="33%" align="center" valign="top">
      <img src="docs/assets/readme/icon-modularity.png" width="84" alt="Uma grade de módulos com um nó em foco."><br><br>
      <strong>Método</strong><br>
      <sub>Procedimentos reutilizáveis são skills. Uma skill proposta espera revisão humana.</sub>
    </td>
    <td width="33%" align="center" valign="top">
      <img src="docs/assets/readme/icon-knowledge.png" width="84" alt="Um grafo de conhecimento pequeno."><br><br>
      <strong>Continuidade</strong><br>
      <sub>O journal registra o trabalho. A memória global guarda evidência autorizada, com escopo e proveniência.</sub>
    </td>
  </tr>
</table>

<p align="center">
  <img src="docs/assets/readme/fragmentado.webp" width="880" alt="Desenho conceitual: recursos de P&D dispersos ao lado dos mesmos recursos ligados pelo contexto do projeto, com revisão humana.">
</p>

> Desenho conceitual. É uma proposta de coordenação do trabalho; não é uma captura da aplicação.

- **Projetos e identidade.** Um registro e um navegador escolhem o projeto da sessão. Instruções globais e a cápsula do projeto carregam contexto e política.
- **Journal, memória e Dream.** O journal registra notas. A memória global guarda e recupera evidência. Dream é a consolidação opcional de fontes autorizadas.
- **Objetivos e rotinas.** Um objetivo pertence a uma sessão. Agendamentos persistem trabalho para mais tarde. O heartbeat, opcional, repete uma instrução na própria sessão global.
- **Skills.** O Skill Workshop deixa mudanças em revisão até um operador publicá-las.
- **Ferramentas conectadas.** Servidores MCP gerenciados expõem ferramentas por um catálogo e um ciclo de vida, com controles separados para operações no host e para política.

<p align="center">
  <img src="docs/assets/readme/journal.webp" width="880" alt="Journal Navigator com a lista de notas e o conteúdo da nota selecionada.">
</p>

> Journal Navigator em uma versão de desenvolvimento. O que uma instalação retém depende da configuração; a tela não estabelece auditoria externa.

A documentação de referência está em inglês. [Projetos](docs/reference/capabilities/projects/README.md) · [Journal, memória e Dream](docs/reference/capabilities/memory/README.md) · [Objetivos, agendamentos e heartbeat](docs/reference/capabilities/automation/README.md) · [Skills](docs/reference/capabilities/skills/README.md) · [Runtime e MCP](docs/reference/capabilities/runtime/README.md)

## Uma sessão, de ponta a ponta

1. Execute `positronic` para abrir o terminal conectado ao servidor configurado.
2. Digite `/connect` e siga o fluxo de autenticação do provedor. Mantenha as credenciais privadas e revise os termos e os custos do provedor.
3. Digite `/models` e escolha um modelo disponível.
4. Comece com um pedido pequeno, como pedir ao agente que explique o que ele pode acessar. Revise as ações propostas ou concluídas e as permissões efetivas.
5. Use `/projects-navigator` para escolher um projeto registrado, ou `/project-create` para criar um com o agente.

Digite `/` para descobrir os comandos disponíveis no contexto atual. [Primeira sessão](docs/getting-started/first-session.md) traz os mesmos passos com as observações que importam em uma máquina real.

## A forma do trabalho

A equipe define o contexto. Os módulos ajudam a organizar a execução. Cientistas validam. O desenho é a arquitetura conceitual do produto. O [guia de arquitetura](docs/concepts/architecture.md) descreve o sistema em execução, em inglês.

<p align="center">
  <img src="docs/assets/readme/arquitetura.webp" width="880" alt="Arquitetura conceitual: a equipe define limites, apps, skills e memória contribuem para uma saída documentada, e a equipe revisa a decisão.">
</p>

> Representação conceitual. Os componentes ilustram uma visão de arquitetura; não provam funcionalidades já publicadas.

Uma skill segue um caminho explícito: proposta, revisão humana, verificação prevista, aprovação humana e uso condicionado. Os gates do desenho descrevem a governança pretendida.

<p align="center">
  <img src="docs/assets/readme/skills.webp" width="880" alt="Caminho conceitual de uma skill, da proposta à revisão humana, ao teste previsto, à aprovação humana e ao uso condicionado.">
</p>

> Desenho conceitual da governança pretendida de uma skill. Não é uma captura da aplicação.

Um resultado que vale guardar pode ser seguido da fonte, passando pela ferramenta e pelo método, até os parâmetros, a saída documentada e a leitura humana. O registro efetivo depende do fluxo e da implantação.

<p align="center">
  <img src="docs/assets/readme/rigor.webp" width="880" alt="Fluxo conceitual de rastreabilidade, da fonte e do método aos parâmetros, à saída documentada e à revisão humana.">
</p>

> Desenho conceitual de rastreabilidade. O registro efetivo depende do fluxo e da implantação.

## Instalar

A release **0.1.3** instala em Linux x86-64 com glibc e AVX2, em macOS Apple Silicon e em Windows x64. A tag [v0.1.3](https://github.com/p-bean-labs/positronic/releases/tag/v0.1.3) é imutável e aponta para o commit `97610268b951f422924c04e90f68a9d947e516c7`. Commits posteriores ficam fora desta release.

Uma instalação nova mostra uma tela. Enter instala a configuração recomendada. Personalizar pergunta cada escolha. Cancelar para antes do download. A tela nomeia o diretório efetivo de projetos. O instalador exibe o progresso e termina com o estado do serviço e o comando para abrir `positronic`. O texto segue `POSITRONIC_LANGUAGE` quando essa variável está definida e, caso contrário, o idioma da conta.

Faça isto em dois passos. Primeiro instale as ferramentas do sistema abaixo. Depois baixe o instalador, confira o SHA-256 e execute. O instalador não instala Git, ripgrep nem Python. Ele para quando um deles falta. A mesma lista está nos [requisitos](docs/getting-started/requirements.md).

### 1. Instalar as ferramentas do sistema

| Sistema | Coloque isto na máquina | O instalador também exige |
| --- | --- | --- |
| Linux x86-64 | `/usr/bin/python3` 3.11.4 ou mais novo, `git`, `rg`, `openssl` e `libcrypto.so.3` | glibc, uma CPU com AVX2 e uma sessão de usuário do systemd. Execute com o seu próprio usuário. |
| macOS Apple Silicon | `python3` 3.11 ou mais novo, `git` e `rg` | macOS 15 ou mais novo, a partir de um login gráfico. `pkgutil` e `launchctl` já estão presentes. |
| Windows x64 | `py -3` com Python 3.11 ou mais novo, `git` e `rg` | Windows com build 22000 ou mais novo. PowerShell e o serviço do Agendador de Tarefas em execução já estão presentes. |

#### Linux

Estes comandos instalam as ferramentas do sistema. Eles não instalam o Positronic. `curl` serve só para o download do passo seguinte. `systemctl` e `loginctl` vêm com o systemd.

Ubuntu 24.04, e outros sistemas da família Debian cujo `/usr/bin/python3` já seja 3.11.4 ou mais novo:

```sh
sudo apt-get update
sudo apt-get install python3 git ripgrep openssl curl
```

Fedora, quando o `python3` já é 3.11.4 ou mais novo:

```sh
sudo dnf install python3 git ripgrep openssl curl
```

Arch Linux. O pacote `openssl` hoje fornece o comando `openssl` como OpenSSL 4, e o `openssl-3` fornece `libcrypto.so.3`. Instale os dois.

```sh
sudo pacman -S --needed python git ripgrep openssl openssl-3 curl
```

O Ubuntu 22.04 traz o Python 3.10. O Debian 12 traz o Python 3.11.2. Nesses sistemas o pacote `python3` da distribuição é antigo demais para extrair o arquivo da release. Use um sistema cujo `/usr/bin/python3` seja 3.11.4 ou mais novo.

Abra uma sessão de login normal e confira:

```sh
/usr/bin/python3 --version
command -v git rg systemctl loginctl openssl
/usr/bin/python3 -I -c 'import ctypes; ctypes.CDLL("libcrypto.so.3"); print("libcrypto.so.3 ok")'
loginctl show-user "$UID" -p Linger --value
systemctl --user --version
```

`/usr/bin/python3 --version` precisa mostrar 3.11.4 ou mais novo. A checagem do libcrypto precisa imprimir `libcrypto.so.3 ok`. `loginctl` e `systemctl --user` precisam executar. O instalador recusa rodar como root, numa CPU sem AVX2 ou num sistema cuja biblioteca C não seja a glibc.

#### macOS Apple Silicon

`pkgutil` e `launchctl` fazem parte do macOS. Instale Git, ripgrep e Python:

```sh
brew install git ripgrep python
```

Quando `brew` não existir, instale o Homebrew em [brew.sh](https://brew.sh) e rode o comando de novo. Abra um terminal novo quando as checagens abaixo não enxergarem as ferramentas novas.

```sh
python3 --version
command -v git rg pkgutil launchctl
sw_vers
```

`python3 --version` precisa mostrar 3.11 ou mais novo, e `sw_vers` precisa mostrar macOS 15 ou mais novo. Execute o instalador num terminal de uma sessão gráfica de login. O instalador aceita Apple Silicon e recusa outra arquitetura de Mac. O pacote segue sem assinatura de Developer ID e sem notarização.

#### Windows x64

O PowerShell e o Agendador de Tarefas fazem parte do Windows. Instale Git, ripgrep e Python 3.13, que inclui o lançador `py`:

```powershell
winget install --id Git.Git -e --accept-package-agreements --accept-source-agreements
winget install --id BurntSushi.ripgrep.MSVC -e --accept-package-agreements --accept-source-agreements
winget install --id Python.Python.3.13 -e --accept-package-agreements --accept-source-agreements
```

Feche o terminal e abra outro para que os comandos novos entrem no `PATH`. Mantenha o lançador do Python habilitado. Depois confira:

```powershell
py -3 --version
git --version
rg --version
(Get-Service Schedule).Status
```

`py -3 --version` precisa mostrar 3.11 ou mais novo. O serviço Schedule precisa estar `Running`. O instalador recusa o Windows 10. O executável segue sem assinatura Authenticode, e a política local do PowerShell pode bloquear o script.

### 2. Instalar o Positronic

Baixe o instalador dessa tag, confira o SHA-256 e só então execute. O script mostra o alvo, a versão, o commit e o hash do arquivo, confere o arquivo e inicia o instalador empacotado. `sh ./positronic-install --describe` no Linux ou no macOS, e `.\install.ps1 -Describe` no Windows, mostra essa identidade e para antes do download.

Uma instalação nova recomenda o perfil `standalone`, a porta de loopback 4096 e a pasta da conta como pai de `Projects/`. Enter na primeira tela instala essa configuração, inicia o serviço agora e deixa o início automático desligado. O lingering permanece desligado, a menos que já esteja habilitado. Personalizar pergunta as escolhas abaixo. Cancelar para antes do download. Servidores MCP gerenciados rodam em Docker. O perfil `standalone` não sobe o Docker e não pode ser usado com servidores MCP em Docker configurados. Usar um modelo exige conta e credenciais de um provedor suportado.

**Opções do serviço no Linux.** Personalizar pergunta cada uma de forma independente, exceto que habilitar o início automático também inicia o serviço agora:

| Pergunta | Padrão | Efeito |
| --- | --- | --- |
| `Enable automatic startup` | `no` | Habilita o serviço para iniciar com o gerenciador de usuário e também o inicia agora. Sem lingering, após um reboot o gerenciador pode iniciar somente quando você entrar na conta. |
| `Enable lingering` | `no` | Mantém o gerenciador de usuário disponível fora das sessões de login e permite sua partida no boot. O lingering sozinho não habilita o serviço Positronic. |
| `Start the service now` | `yes` | Inicia o serviço sem habilitar o início automático. É perguntado quando o início automático não foi habilitado; responda `no` para adiar a partida. |

Para iniciar no boot e manter o serviço disponível após desconectar o SSH, responda `yes` ao início automático e ao lingering. Aceitando todos os padrões, o serviço inicia agora, mas pode parar ao encerrar o último login e precisará ser iniciado manualmente após o reboot. Iniciar o serviço não configura um provedor nem inicia uma tarefa do agente; abra `positronic` e use `/connect` para configurar o provedor.

Em uma instalação Linux existente, é possível habilitar essa política sem reinstalar (o serviço também inicia agora):

```sh
sudo loginctl enable-linger "$USER"
systemctl --user enable --now positronic-broker-native.service
```

Confira com `loginctl show-user "$USER" -p Linger`, `systemctl --user is-enabled positronic-broker-native.service` e `systemctl --user status positronic-broker-native.service`. Para iniciar o serviço sem habilitar o início automático, use `systemctl --user start positronic-broker-native.service`.

#### Linux x86-64

```sh
curl -fsSL --output positronic-install \
  https://github.com/p-bean-labs/positronic/releases/download/v0.1.3/install &&
printf '%s  %s\n' 9ec0f560bdf84c240c99653bf4402d8314bd9ad7d744a3cc2b39133ce69e698f positronic-install | sha256sum -c - &&
sh ./positronic-install
```

O arquivo desta release é `positronic-0.1.3-linux-x86_64.tar.gz`, SHA-256 `156645cd48d14942e0daf7925d933c6ab4de7f3037057167bf171f1df7b6039c`.

#### macOS Apple Silicon

```sh
curl -fsSL --output positronic-install \
  https://github.com/p-bean-labs/positronic/releases/download/v0.1.3/install &&
printf '%s  %s\n' 9ec0f560bdf84c240c99653bf4402d8314bd9ad7d744a3cc2b39133ce69e698f positronic-install | shasum -a 256 -c - &&
sh ./positronic-install
```

O arquivo é `positronic-0.1.3-macos-arm64.pkg`, SHA-256 `261c2160700dc27725984d099e80969f2eb3a1e1852e4307f5e4d4d3a91cfdbc`.

#### Windows x64

```powershell
Invoke-WebRequest -Uri https://github.com/p-bean-labs/positronic/releases/download/v0.1.3/install.ps1 -OutFile install.ps1
$hash = (Get-FileHash -Algorithm SHA256 -LiteralPath .\install.ps1).Hash
if ($hash -ne 'E28126D0D20211CDCD55BB1ED94186BCE9AA6BCFA92C259B526F91A6B88BE443') {
  throw 'SHA-256 mismatch'
} else {
  powershell -NoProfile -File .\install.ps1
}
```

O arquivo é `positronic-0.1.3-windows-x64.zip`, SHA-256 `2cfc4ba36a3daefb7a614010b197fc0fe238b9df8113168b369a1c4c2b1fd293`.

### O que já foi exercitado na 0.1.3

Os ciclos guiados de macOS e Windows rodaram em runners do GitHub. As provas Linux destes bytes rodaram num runner Ubuntu 24.04 e num host Linux para a remoção empacotada. Veja [Evidência da 0.1.3](docs/getting-started/installation.md#evidence-for-013).

| Sistema | Exercitado no commit `97610268` | Em aberto |
| --- | --- | --- |
| Linux x86-64, glibc e AVX2 | O runner Ubuntu 24.04 conferiu a identidade do pacote, instalou com partida adiada e início no login, e verificou a atestação e os dois scripts com `--verify-only`. O `install --describe` público corresponde a esta tag. O ensaio de remoção do pacote passou num host Linux. | Instalação guiada numa conta Linux, primeiro turno da TUI, lingering após reinicialização, download direto do pacote e upgrade guiado a partir da 0.1.2. |
| macOS Apple Silicon | A mesma matriz, num runner macOS 15 arm64, percorreu o instalador guiado, a prontidão, a sessão instalada, a parada, a reinstalação, a remoção e o purge. | Gatekeeper, um download pelo navegador e o LaunchAgent depois de sair da conta e entrar de novo. |
| Windows x64 | A mesma matriz, num runner Windows Server 2025, percorreu esse ciclo guiado e registrou a recusa com `ExecutionPolicy Restricted`. | Uma sessão interativa no Windows 11: SmartScreen, a marca de navegador `Zone.Identifier` e a tarefa de logon depois de entrar de novo. |

### Verificar, remover e atualizar

**Verificar.** Os digests acima cobrem o instalador e o arquivo. Os arquivos publicados também carregam uma atestação de build do GitHub, que você pode conferir depois de baixar um arquivo:

```sh
gh attestation verify positronic-0.1.3-linux-x86_64.tar.gz --repo p-bean-labs/positronic
gh attestation verify positronic-0.1.3-macos-arm64.pkg --repo p-bean-labs/positronic
gh attestation verify positronic-0.1.3-windows-x64.zip --repo p-bean-labs/positronic
```

O [procedimento de verificação](docs/getting-started/installation.md#verify-versioned-release-assets) confere o manifesto, a atestação e o arquivo antes de executar qualquer coisa.

**Remover.** A remoção conserva a pasta do agente, o banco, o histórico, a configuração, os backups e os projetos. Para uma instalação cujo registro inclui `installationInventory`, execute o desinstalador empacotado a partir de uma cópia verificada da release instalada:

```sh
"$RELEASE/uninstall"
```

```powershell
& "$Release\uninstall.ps1"
```

Para apagar também o estado conservado, acrescente `--purge` ou `-Purge` e digite `PURGE` no prompt. O [procedimento de remoção](docs/getting-started/installation.md#remove-an-existing-linux-installation) descreve o que é conservado, o que é apagado e quando o desinstalador deixa a instalação intacta.

**Atualizar.** O upgrade guiado de um pacote publicado para outro mais novo ainda aguarda uma qualificação registrada. Até lá, siga o [procedimento de upgrade do Linux](docs/getting-started/installation.md#upgrade-an-existing-linux-installation) ou o [procedimento de macOS e Windows](docs/getting-started/installation.md#macos-and-windows): verifique o pacote mais novo, guarde o anterior para recuperação, reconcilie sessões, entradas pendentes e jobs, e pare o serviço antes de trocar.

## Custo, dados e confiança

A distribuição pública é gratuita, sob a [licença MIT](LICENSE). Provedores de modelo, infraestrutura e serviços opcionais podem ter custo próprio. O lugar em que os arquivos ficam e o lugar em que o modelo os processa são escolhas separadas: um modelo local ou privado, quando configurado, mantém o conteúdo científico fora de um provedor externo, e um provedor remoto recebe o que precisa para executar.

O Positronic não inclui analytics de uso nem crash reporting. O runtime faz uma única requisição periódica por conta própria: cerca de uma vez por hora ele atualiza seu catálogo de modelos em `models.opencode.ai`, sem enviar conteúdo além de um User-Agent que identifica a versão e o cliente. Defina `OPENCODE_DISABLE_MODELS_FETCH=1` no ambiente do servidor para desligar. Provedores de modelo e servidores MCP são contatados quando você os configura ou usa, e um exportador OpenTelemetry permanece desligado até que você defina `OTEL_EXPORTER_OTLP_ENDPOINT`.

Leia o [modelo de operação e confiança](docs/concepts/security-and-trust.md) antes de expor o servidor ou conceder acesso.

## Relação com o OpenCode

O Positronic é construído sobre um fork do [OpenCode](https://github.com/anomalyco/opencode) mantido seletivamente. O fork mantém um commit fixo do upstream e aplica backports auditados; `opencode serve` é o servidor ao qual o terminal se conecta.

| Referência | Papel |
| --- | --- |
| Positronic **0.1.4** | Release em preparação; veja as [notas de versão](docs/reference/release/0.1.4.md). |
| Positronic **0.1.3** | Instalação publicada, no commit `97610268b951f422924c04e90f68a9d947e516c7`. |
| Commit do OpenCode `3dd1b3053979971d8eb03ef37b29de07b892d95c` | Base de código fixada no [catálogo de patches](positronic/upstream/patches.json). |
| OpenCode **v2.4.1** | Release de referência da avaliação de refatoração de 25 de novembro. |

As duas linhas de versão são independentes e não implicam paridade de recursos. As [notas da versão](docs/reference/release/0.1.3.md#relationship-to-opencode) trazem a tabela completa e os limites da avaliação.

## Documentação

- [Documentação pública](docs/README.md)
- [Requisitos](docs/getting-started/requirements.md) e [guia de instalação](docs/getting-started/installation.md)
- [Primeira sessão](docs/getting-started/first-session.md) e [configuração](docs/guides/configuration.md)
- [Arquitetura](docs/concepts/architecture.md) e [modelo de operação e confiança](docs/concepts/security-and-trust.md)
- [Inventário de interfaces](docs/reference/inventory.md) e [capacidades por domínio](docs/reference/capabilities/README.md)
- [Comandos da TUI](docs/reference/slash-commands.md), [CLI](docs/reference/cli.md) e [APIs HTTP](docs/reference/api.md)
- [Notas de versão](docs/reference/release/README.md), incluindo a [0.1.4](docs/reference/release/0.1.4.md) e a [0.1.3](docs/reference/release/0.1.3.md)
- [Recuperação OCI legada](docs/legacy/docker-p6-recovery.md)

## Desenvolvimento

O monorepo guarda a aplicação e os workspaces em `packages/`. O suporte de build e runtime fica em `positronic/`, os registros de desenvolvimento em `positronic/docs/` e a proveniência do upstream em `positronic/upstream/`. Use Bun **1.4.2** no trabalho sobre este checkout.

[Contribuição](CONTRIBUTING.md) · [Instruções para agentes](positronic/AGENTS.md) · [Guia de testes](TEST-GUIDE.md)

`CONTRIBUTING.md` e `TEST-GUIDE.md` estão em português; a documentação pública sob `docs/` está em inglês.

Mantido por Bill Kopp para a Positronic Bean Labs.

<details>
<summary>Como ler as figuras e as afirmações</summary>

<br>

O banner, os ícones e os cartões largos são arte de marca e desenhos conceituais do sistema visual do Positronic. O terminal e o Journal Navigator são capturas da interface em desenvolvimento. Os cartões conceituais se identificam como conceituais, descrevem uma forma pretendida para o trabalho e estão em português, o primeiro idioma editorial do produto.

O comportamento de uma instalação é o comportamento daquela versão, daquela configuração e daquelas permissões. O [guia de arquitetura](docs/concepts/architecture.md), a [referência de capacidades](docs/reference/capabilities/README.md) e as [notas da versão](docs/reference/release/0.1.3.md) são onde um contrato ou um limite é declarado.

</details>
