# Requirements

Release 0.1.3 installs on three systems. [Install a native release](installation.md) has the commands, the asset digests, and the evidence for each one. The macOS and Windows guided cycles used hosted runners. The Linux checks used an Ubuntu 24.04 runner and a Linux host for packed removal. The installer accepts Apple Silicon and refuses another Mac architecture.

| System | Required to install 0.1.3 | Still open on these bytes |
| --- | --- | --- |
| Linux x86-64, glibc and AVX2 | A systemd user manager, Python 3.11.4 or newer, OpenSSL 3 (`libcrypto.so.3`), Git and ripgrep. The build records its runtime library requirements in `build.json`. | A guided install on a Linux account, a first TUI turn, lingering across reboot, direct package download, and guided upgrade from 0.1.2. |
| macOS Apple Silicon | Python 3.11 or newer, Git and ripgrep. Extraction uses `pkgutil`. Optional login start uses `launchctl`. | Gatekeeper, a browser download, and the LaunchAgent after logout and login. The package is unsigned and unnotarized. |
| Windows x64 | Python 3.11 or newer available as `py -3`, Git, ripgrep and PowerShell. Optional logon start uses Task Scheduler. | An interactive Windows 11 session: SmartScreen, the browser mark `Zone.Identifier`, and the logon task after sign-in. The executable is unsigned. The automated cycle ran on Windows Server 2025. |

The installer's first check asks for Python 3.11 or newer. On Linux, extracting the release tar then requires Python 3.11.4 or newer. macOS extraction uses `pkgutil`, and Windows extraction expands a zip.

Building the Linux release from source additionally requires a clean Git checkout and Bun **1.4.2**. The Linux build also needs a C compiler, `pkg-config` and the OpenSSL 3 development files. If several OpenSSL versions are installed, set `PKG_CONFIG_PATH` to the directory containing the OpenSSL 3 `libcrypto.pc`. The build installs the dependencies pinned by the checkout's lockfile. A network connection may be needed to obtain them. Use a unique output directory outside the checkout. The published macOS and Windows archives are the assets of tag `v0.1.3`.

The `standalone` profile does not require Docker and cannot be used with configured Docker MCP servers or pending Docker MCP ownership state. The `docker` profile requires an accessible Docker CLI and Engine; managed MCP servers continue to run in containers. An account and credentials for a supported model provider are needed to use a model. Provider availability and costs depend on the provider.

Read [Security and trust](../concepts/security-and-trust.md) before giving the agent access to a host or exposing the server.
