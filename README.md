<p align="center">
  <img src="docs/assets/readme/banner.webp" width="880" alt="Positronic wordmark. Scientific R&D operating system. More science. Less busywork. Connected scientific intelligence.">
</p>

<h1 align="center">Positronic</h1>

<p align="center">
  <strong>A persistent agent for research and development teams.</strong><br>
  Projects, authorized tools, reusable procedures and the record of the work stay in one place, and the people doing the science keep the decision.
</p>

<p align="center">
  <a href="README.br.md">Português</a>
  &nbsp;·&nbsp;
  <a href="README.es.md">Español</a>
  &nbsp;·&nbsp;
  <a href="docs/README.md">Documentation</a>
  &nbsp;·&nbsp;
  <a href="LICENSE">MIT</a>
</p>

<p align="center">
  <a href="https://github.com/p-bean-labs/positronic/actions/workflows/check.yml"><img src="https://github.com/p-bean-labs/positronic/actions/workflows/check.yml/badge.svg" alt="check workflow status"></a>
  <a href="https://github.com/p-bean-labs/positronic/releases/latest"><img src="https://img.shields.io/github/v/release/p-bean-labs/positronic?label=release" alt="Latest release"></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/p-bean-labs/positronic" alt="MIT license"></a>
</p>

<p align="center">
  <strong>Release 0.1.4</strong> (in preparation) · Linux x86-64 · macOS Apple Silicon · Windows x64 · <a href="#install">Install</a> · <a href="docs/README.md">Documentation</a>
</p>

> **Scope.** This page describes the product, the 0.1.4 release in preparation, and the published install. What an installation does depends on its build, its configuration and its permissions; the [architecture guide](docs/concepts/architecture.md) and the [capability reference](docs/reference/capabilities/README.md) are where a contract is stated. Release **0.1.4** is documented in the [release notes](docs/reference/release/0.1.4.md); **0.1.3** remains the published install, and [Install](#install) records what has and has not been exercised on those files.

The terminal connects to the configured `opencode serve` instance, the server that owns sessions and the Positronic services. The interface below is a development capture of that terminal, ready for a request.

<p align="center">
  <img src="docs/assets/readme/launcher.webp" width="880" alt="Positronic terminal with an empty request field.">
</p>

## What Positronic does

Scientific work scatters documents, data, scripts, protocols and decisions. Positronic is the operational layer that holds them in a project context, with a person at both ends: the team sets the bounds, and the team reviews the result.

<table>
  <tr>
    <td width="33%" align="center" valign="top">
      <img src="docs/assets/readme/icon-connections.png" width="84" alt="Three connected nodes."><br><br>
      <strong>Capacity</strong><br>
      <sub>Projects, files and the tools a team authorizes share one working context.</sub>
    </td>
    <td width="33%" align="center" valign="top">
      <img src="docs/assets/readme/icon-modularity.png" width="84" alt="A grid of modules with one node in focus."><br><br>
      <strong>Method</strong><br>
      <sub>Reusable procedures live as skills. A proposed skill waits for human review.</sub>
    </td>
    <td width="33%" align="center" valign="top">
      <img src="docs/assets/readme/icon-knowledge.png" width="84" alt="A small knowledge graph."><br><br>
      <strong>Continuity</strong><br>
      <sub>The journal records the work. Global memory stores authorized evidence with scope and provenance.</sub>
    </td>
  </tr>
</table>

```mermaid
flowchart LR
  subgraph scattered ["1 · Scattered"]
    direction TB
    apart["Documents, scripts, data,<br/>procedures and decisions"] ~~~ note1["No explicit link"] ~~~ review1["Human review stays apart"]
  end
  subgraph linked ["2 · Connected"]
    direction TB
    together["Documents, scripts, data,<br/>procedures and decisions"] --> context["Project context<br/>Related data and methods"]
    context --> review2["Human review<br/>Interpret and decide"]
  end
  scattered -.->|"same resources"| linked
```

> Conceptual diagram. The same research resources appear twice: once with no explicit link, then joined by project context and closed by human review. Coordination does not remove validation. This is not a capture of the application, and it is not proof that an integration is available.

- **Projects and identity.** A registry and navigator select the project for a session. Global instructions and a project capsule carry context and policy.
- **Journal, memory and Dream.** The journal records notes. Global memory stores and retrieves evidence. Dream is opt-in consolidation of authorized sources.
- **Goals and routines.** A goal belongs to a session. Schedules persist work for later. An optional heartbeat repeats one instruction in its own global session.
- **Skills.** Skill Workshop stages changes for an operator to review before they are published.
- **Connected tools.** Managed MCP servers expose tools through a catalog and a lifecycle, with separate controls for host operations and policy.

<p align="center">
  <img src="docs/assets/readme/journal.webp" width="880" alt="Journal Navigator listing notes and the content of the selected note.">
</p>

> Journal Navigator in a development build. What a deployment retains depends on its configuration; the screen does not establish an external audit.

[Projects](docs/reference/capabilities/projects/README.md) · [Journal, memory and Dream](docs/reference/capabilities/memory/README.md) · [Goals, schedules and heartbeat](docs/reference/capabilities/automation/README.md) · [Skills](docs/reference/capabilities/skills/README.md) · [Runtime and MCP](docs/reference/capabilities/runtime/README.md)

## A session, end to end

1. Run `positronic` to open the terminal connected to the configured server.
2. Enter `/connect` and follow the provider's authentication flow. Keep credentials private, and review the provider's terms and costs.
3. Enter `/models` and select an available model.
4. Start with a small request, such as asking the agent to explain what it can access. Review its proposed or completed actions and the effective permissions.
5. Use `/projects-navigator` to select a registered project, or `/project-create` to create one with the agent.

Type `/` to discover the commands available in the current context. [Start your first session](docs/getting-started/first-session.md) has the same steps with the notes that matter on a real machine.

## How the work is shaped

The team defines the context. Modules help organize the execution. Scientists validate. The diagram below is that conceptual architecture. The [architecture guide](docs/concepts/architecture.md) describes the running system.

```mermaid
flowchart LR
  teamIn["Team<br/>Sets goals and bounds"] --> apps
  teamIn --> skills
  teamIn --> memory
  subgraph project ["Project · bounded context"]
    direction TB
    apps["Positronic apps<br/>Composable modules"]
    skills["Workflow skills<br/>Sequence, checks, review gate"]
    memory["Memory<br/>Journal and knowledge graph"]
  end
  apps --> output
  skills --> output
  memory --> output
  output["Documented output<br/>Sources, parameters and results"] --> teamOut["Team<br/>Reviews and decides"]
```

> Conceptual diagram. The components illustrate an architecture view; they do not prove published features. Human interpretation in the final review is not automated.

A skill follows an explicit path: proposal, human review, a planned check, human approval, then conditional use. The gates in the diagram describe the intended governance.

```mermaid
flowchart LR
  proposal["1 · Proposal<br/>Proposed method"] --> review["2 · Review<br/>Human gate"]
  review --> test["3 · Test<br/>Planned check"]
  test --> approval["4 · Approval<br/>Human gate"]
  approval --> use["5 · Use<br/>Conditional use"]
```

> Conceptual diagram of the intended governance of a skill. Steps 2 and 4 are human gates. The arrows are the intended sequence, and the path has no completion state. It does not show a finished test, approval, or run.

A result worth keeping can be traced from source, through tool and method, to parameters, a documented output and a human reading. The effective record depends on the workflow and on the deployment.

```mermaid
flowchart LR
  source["1 · Source<br/>Identified origin"] --> method["2 · Tool and method<br/>Defined procedure"]
  method --> params["3 · Parameters and versions<br/>Documented conditions"]
  params --> documented["4 · Documented output<br/>Verifiable record"]
  documented --> reading["5 · Human review<br/>Interpretation and decision"]
```

> Conceptual diagram of traceability. Each step keeps context for the next, and human review closes the chain. The effective record depends on the workflow and on the deployment. The diagram does not show an audit, a certification, a real result, or automatic approval.

## Install

Release **0.1.3** installs on Linux x86-64 with glibc and AVX2, on macOS Apple Silicon, and on Windows x64. The tag [v0.1.3](https://github.com/p-bean-labs/positronic/releases/tag/v0.1.3) is immutable and points at commit `97610268b951f422924c04e90f68a9d947e516c7`. Commits after that one sit outside this release.

A new installation shows one screen. Enter installs the recommended configuration. Customize asks for each choice. Cancel stops before the download. The screen names the effective projects directory. The installer reports progress and ends with the service state and the command that opens `positronic`. The text follows `POSITRONIC_LANGUAGE` when it is set, and otherwise the account locale.

Do this in two steps. First install the host tools below. Then download the installer, check its SHA-256, and run it. The installer does not install Git, ripgrep, or Python. It stops when one of them is missing. The same list is in the [requirements](docs/getting-started/requirements.md).

### 1. Install the host tools

| System | Put these on the machine | The installer also requires |
| --- | --- | --- |
| Linux x86-64 | `/usr/bin/python3` 3.11.4 or newer, `git`, `rg`, `openssl`, and `libcrypto.so.3` | glibc, an AVX2 CPU, and a systemd user session. Run as your own user. |
| macOS Apple Silicon | `python3` 3.11 or newer, `git`, and `rg` | macOS 15 or newer, from a graphical login. `pkgutil` and `launchctl` are already there. |
| Windows x64 | `py -3` at Python 3.11 or newer, `git`, and `rg` | Windows build 22000 or newer. PowerShell and a running Task Scheduler service are already there. |

#### Linux

These commands install the host tools. They do not install Positronic. `curl` is only for the download in the next step. `systemctl` and `loginctl` come with systemd.

Ubuntu 24.04, and other Debian-family systems whose `/usr/bin/python3` is already 3.11.4 or newer:

```sh
sudo apt-get update
sudo apt-get install python3 git ripgrep openssl curl
```

Fedora, when `python3` is already 3.11.4 or newer:

```sh
sudo dnf install python3 git ripgrep openssl curl
```

Arch Linux. The `openssl` package currently provides the `openssl` command as OpenSSL 4, and `openssl-3` provides `libcrypto.so.3`. Install both.

```sh
sudo pacman -S --needed python git ripgrep openssl openssl-3 curl
```

Ubuntu 22.04 ships Python 3.10. Debian 12 ships Python 3.11.2. On those systems the distro `python3` package is too old to extract the release archive. Use a system whose `/usr/bin/python3` is 3.11.4 or newer.

Open a normal login session, then check:

```sh
/usr/bin/python3 --version
command -v git rg systemctl loginctl openssl
/usr/bin/python3 -I -c 'import ctypes; ctypes.CDLL("libcrypto.so.3"); print("libcrypto.so.3 ok")'
loginctl show-user "$UID" -p Linger --value
systemctl --user --version
```

`/usr/bin/python3 --version` must report 3.11.4 or newer. The libcrypto check must print `libcrypto.so.3 ok`. `loginctl` and `systemctl --user` must run. The installer refuses to run as root, on a CPU without AVX2, or on a system whose C library is not glibc.

#### macOS Apple Silicon

`pkgutil` and `launchctl` are part of macOS. Install Git, ripgrep, and Python:

```sh
brew install git ripgrep python
```

When `brew` is missing, install Homebrew from [brew.sh](https://brew.sh) and run the command again. Open a new terminal when the checks below do not see the new tools.

```sh
python3 --version
command -v git rg pkgutil launchctl
sw_vers
```

`python3 --version` must report 3.11 or newer, and `sw_vers` must report macOS 15 or newer. Run the installer from a terminal in a graphical login session. The installer accepts Apple Silicon and refuses another Mac architecture. The package is unsigned and unnotarized.

#### Windows x64

PowerShell and Task Scheduler are part of Windows. Install Git, ripgrep, and Python 3.13, which includes the `py` launcher:

```powershell
winget install --id Git.Git -e --accept-package-agreements --accept-source-agreements
winget install --id BurntSushi.ripgrep.MSVC -e --accept-package-agreements --accept-source-agreements
winget install --id Python.Python.3.13 -e --accept-package-agreements --accept-source-agreements
```

Close the terminal and open a new one so the new commands are on `PATH`. Keep the Python launcher enabled. Then check:

```powershell
py -3 --version
git --version
rg --version
(Get-Service Schedule).Status
```

`py -3 --version` must report 3.11 or newer. The Schedule service must be `Running`. The installer refuses Windows 10. The executable is unsigned, and local PowerShell policy can block the script.

### 2. Install Positronic

Download the installer from the tag, check its SHA-256, and then run it. The script prints the target, version, commit and archive hash, checks the archive, and starts the packaged installer. `sh ./positronic-install --describe` on Linux or macOS, and `.\install.ps1 -Describe` on Windows, prints that identity and stops before the download.

A new installation recommends the `standalone` profile, loopback port 4096, and the account home as the parent of `Projects/`. Enter on the first screen installs that configuration, starts the service now, and leaves automatic startup off. Lingering stays off unless it is already enabled. Customize asks the choices below. Cancel stops before the download. Managed MCP servers run in Docker. The `standalone` profile does not start Docker and cannot be used with configured Docker MCP servers. Using a model needs an account and credentials for a supported provider.

**Linux service choices.** Customize asks these independently, except that enabling automatic startup also starts the service now:

| Prompt | Default | Effect |
| --- | --- | --- |
| `Enable automatic startup` | `no` | Enables the service to start with the user manager and starts it now. Without lingering, after a reboot the user manager may start only when you log in. |
| `Enable lingering` | `no` | Keeps the user manager available outside login sessions and allows it to start at boot. Lingering alone does not enable the Positronic service. |
| `Start the service now` | `yes` | Starts the service without enabling automatic startup. Asked when automatic startup is not enabled; answer `no` to defer startup. |

To start at boot and remain available after SSH disconnects, answer `yes` to both automatic startup and lingering. With all defaults, the service starts now, but may stop after the last login ends and must be started manually after reboot. Starting the service does not configure a provider or start an agent task; open `positronic` and use `/connect` for provider setup.

For an existing Linux installation, enable this policy without reinstalling (this also starts the service now):

```sh
sudo loginctl enable-linger "$USER"
systemctl --user enable --now positronic-broker-native.service
```

Check with `loginctl show-user "$USER" -p Linger`, `systemctl --user is-enabled positronic-broker-native.service` and `systemctl --user status positronic-broker-native.service`. To start the service without enabling automatic startup, use `systemctl --user start positronic-broker-native.service`.

#### Linux x86-64

```sh
curl -fsSL --output positronic-install \
  https://github.com/p-bean-labs/positronic/releases/download/v0.1.3/install &&
printf '%s  %s\n' 9ec0f560bdf84c240c99653bf4402d8314bd9ad7d744a3cc2b39133ce69e698f positronic-install | sha256sum -c - &&
sh ./positronic-install
```

The archive in this release is `positronic-0.1.3-linux-x86_64.tar.gz`, SHA-256 `156645cd48d14942e0daf7925d933c6ab4de7f3037057167bf171f1df7b6039c`.

#### macOS Apple Silicon

```sh
curl -fsSL --output positronic-install \
  https://github.com/p-bean-labs/positronic/releases/download/v0.1.3/install &&
printf '%s  %s\n' 9ec0f560bdf84c240c99653bf4402d8314bd9ad7d744a3cc2b39133ce69e698f positronic-install | shasum -a 256 -c - &&
sh ./positronic-install
```

The archive is `positronic-0.1.3-macos-arm64.pkg`, SHA-256 `261c2160700dc27725984d099e80969f2eb3a1e1852e4307f5e4d4d3a91cfdbc`.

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

The archive is `positronic-0.1.3-windows-x64.zip`, SHA-256 `2cfc4ba36a3daefb7a614010b197fc0fe238b9df8113168b369a1c4c2b1fd293`.

### What has been exercised on 0.1.3

The macOS and Windows guided cycles ran on hosted runners. The Linux checks on these bytes ran on an Ubuntu 24.04 runner and on a Linux host for packed removal. See [Evidence for 0.1.3](docs/getting-started/installation.md#evidence-for-013).

| System | Exercised on commit `97610268` | Still open |
| --- | --- | --- |
| Linux x86-64, glibc and AVX2 | The Ubuntu 24.04 runner checked archive identity, installed with deferred start and login flags, and verified the attestation and both scripts with `--verify-only`. The public `install --describe` matched this tag. The packed removal rehearsal passed on a Linux host. | A guided install on a Linux account, a first TUI turn, lingering across reboot, direct package download, and guided upgrade from 0.1.2. |
| macOS Apple Silicon | The same matrix, on a macOS 15 arm64 runner, ran the guided installer, the readiness check, the installed session, stop, reinstall, removal and purge. | Gatekeeper, a browser download, and the LaunchAgent after logout and login. |
| Windows x64 | The same matrix, on a Windows Server 2025 runner, ran that guided cycle and recorded the refusal under `ExecutionPolicy Restricted`. | An interactive Windows 11 session: SmartScreen, the browser mark `Zone.Identifier`, and the logon task after sign-in. |

### Verify, remove and upgrade

**Verify.** The digests above cover the installer and the archive. The published files also carry a GitHub build attestation, which you can check yourself after downloading an archive:

```sh
gh attestation verify positronic-0.1.3-linux-x86_64.tar.gz --repo p-bean-labs/positronic
gh attestation verify positronic-0.1.3-macos-arm64.pkg --repo p-bean-labs/positronic
gh attestation verify positronic-0.1.3-windows-x64.zip --repo p-bean-labs/positronic
```

The [verification procedure](docs/getting-started/installation.md#verify-versioned-release-assets) checks the manifest, the attestation and the archive before anything runs.

**Remove.** Removal keeps the agent home, the database, history, configuration, backups and projects. For an installation whose record includes `installationInventory`, run the packaged uninstaller from a verified copy of the installed release:

```sh
"$RELEASE/uninstall"
```

```powershell
& "$Release\uninstall.ps1"
```

To delete the preserved state as well, add `--purge` or `-Purge` and type `PURGE` at the prompt. The [removal procedure](docs/getting-started/installation.md#remove-an-existing-linux-installation) describes what is kept, what is deleted and when the uninstaller leaves the installation unchanged.

**Upgrade.** Guided upgrade from one published package to a newer one awaits a recorded qualification. Until then, follow the [Linux upgrade procedure](docs/getting-started/installation.md#upgrade-an-existing-linux-installation) or the [macOS and Windows procedure](docs/getting-started/installation.md#macos-and-windows): verify the newer package, keep the previous one for recovery, reconcile sessions, pending inputs and jobs, and stop the service before switching.

## Cost, data and trust

The public distribution is free under the [MIT license](LICENSE). Model providers, infrastructure and optional services can have their own cost. Where files are stored and where a model processes them are separate choices: a local or private model, when configured, keeps scientific content off an external provider, and a remote provider receives what it needs in order to run.

Positronic does not include usage analytics or crash reporting. The runtime makes one periodic request on its own: about once an hour it refreshes its model catalog from `models.opencode.ai`, sending no content beyond a User-Agent that names the version and the client. Set `OPENCODE_DISABLE_MODELS_FETCH=1` in the server's environment to turn it off. Model providers and MCP servers are contacted when you configure or use them, and an OpenTelemetry exporter stays off until you set `OTEL_EXPORTER_OTLP_ENDPOINT`.

Read the [operator and trust model](docs/concepts/security-and-trust.md) before exposing the server or granting access.

## Relationship to OpenCode

Positronic is built on a selectively maintained fork of [OpenCode](https://github.com/anomalyco/opencode). The fork keeps a pinned upstream commit and applies audited backports; `opencode serve` is the server the terminal connects to.

| Reference | Role |
| --- | --- |
| Positronic **0.1.4** | Release in preparation; see the [release notes](docs/reference/release/0.1.4.md). |
| Positronic **0.1.3** | Published install, at commit `97610268b951f422924c04e90f68a9d947e516c7`. |
| OpenCode commit `3dd1b3053979971d8eb03ef37b29de07b892d95c` | Pinned source base in the [patch catalog](positronic/upstream/patches.json). |
| OpenCode **v2.4.1** | Reference release for the November 25 refactor evaluation. |

The two version lines are independent and do not imply feature parity. The [release notes](docs/reference/release/0.1.3.md#relationship-to-opencode) have the full table and the limits of the evaluation.

## Documentation

- [Public documentation](docs/README.md)
- [Requirements](docs/getting-started/requirements.md) and [installation guide](docs/getting-started/installation.md)
- [First session](docs/getting-started/first-session.md) and [configuration](docs/guides/configuration.md)
- [Architecture](docs/concepts/architecture.md) and [operator and trust model](docs/concepts/security-and-trust.md)
- [Interface inventory](docs/reference/inventory.md) and [capabilities by domain](docs/reference/capabilities/README.md)
- [TUI slash commands](docs/reference/slash-commands.md), [CLI](docs/reference/cli.md) and [HTTP APIs](docs/reference/api.md)
- [Release notes](docs/reference/release/README.md), including [0.1.4](docs/reference/release/0.1.4.md) and [0.1.3](docs/reference/release/0.1.3.md)
- [Legacy OCI recovery](docs/legacy/docker-p6-recovery.md)

## Development

The monorepo keeps the application and workspaces in `packages/`. Build and runtime support live in `positronic/`, development records in `positronic/docs/`, and upstream provenance in `positronic/upstream/`. Use Bun **1.4.2** for checkout work.

[Contributing](CONTRIBUTING.md) · [Agent instructions](positronic/AGENTS.md) · [Test guide](TEST-GUIDE.md)

`CONTRIBUTING.md` and `TEST-GUIDE.md` are written in Portuguese; the public documentation under `docs/` is in English.

Maintained by Bill Kopp for Positronic Bean Labs.

<details>
<summary>How to read the figures and the claims</summary>

<br>

The banner and the icons are brand art from the Positronic visual system. The terminal and the Journal Navigator are captures of the interface in development. The diagrams on this page describe an intended shape for the work. They are conceptual, and they are not captures of the application.

The behaviour of an installation is the behaviour of that build, that configuration and those permissions. The [architecture guide](docs/concepts/architecture.md), the [capability reference](docs/reference/capabilities/README.md) and the [release notes](docs/reference/release/0.1.3.md) are where a contract or a limit is stated.

</details>
