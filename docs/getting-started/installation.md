# Install a native release

Release **0.1.2** is the published install. The tag [v0.1.2](https://github.com/p-bean-labs/positronic/releases/tag/v0.1.2) is immutable and points at commit `9aea7d8666a644b69797371e83bc3849ba156c61`. Commits after that one sit outside this release. For a clean installation, use an account without a Positronic deployment. On Linux, a different state directory in the same account still shares its launcher and systemd unit. See [Requirements](requirements.md) before installing.

The Linux guided install was exercised over SSH in an Ubuntu 24.04.5 VM. The macOS and Windows guided cycles ran on hosted runners. See [Evidence for 0.1.2](#evidence-for-012). The [macOS and Windows](#macos-and-windows) section documents manual installation and removal on those systems.

## Install release 0.1.2

Download the installer from that tag, check its SHA-256, and then run it. The script checks the archive and starts the packaged installer. The guided flow reports progress and summarizes the service state and next command. `sh ./positronic-install --describe` on Linux or macOS, and `.\install.ps1 -Describe` on Windows, prints that identity and stops before the download.

The script's first check asks for Python 3.11 or newer. On Linux, extraction then requires Python 3.11.4 or newer, because the installer extracts the tar with Python's data filter. macOS uses `pkgutil`. Windows expands a zip. Git and ripgrep stay on the machine. Linux also needs glibc, AVX2 and OpenSSL 3 (`libcrypto.so.3`).

A new installation uses the `standalone` profile, loopback port 4096, and the account home as the parent of `Projects/`. Press Enter to accept each default. Start at login is a separate choice. On Linux, leaving the service running outside the login session, lingering, is a separate choice. The `standalone` profile does not start Docker. The installer accepts Apple Silicon and refuses another Mac architecture.

Removal keeps the agent home, the database, history, configuration, backups and projects. Deleting that preserved state uses the `uninstall` asset from the same tag and requires the word `PURGE` at the prompt.

### Linux x86-64

```sh
curl -fsSL --output positronic-install \
  https://github.com/p-bean-labs/positronic/releases/download/v0.1.2/install &&
printf '%s  %s\n' d526510887fe73ce32cf7c94b0dd1cca3a3ba2d1678e51cce04465e826aeaca9 positronic-install | sha256sum -c - &&
sh ./positronic-install
```

### macOS Apple Silicon

```sh
curl -fsSL --output positronic-install \
  https://github.com/p-bean-labs/positronic/releases/download/v0.1.2/install &&
printf '%s  %s\n' d526510887fe73ce32cf7c94b0dd1cca3a3ba2d1678e51cce04465e826aeaca9 positronic-install | shasum -a 256 -c - &&
sh ./positronic-install
```

The package is unsigned and unnotarized.

### Windows x64

```powershell
Invoke-WebRequest -Uri https://github.com/p-bean-labs/positronic/releases/download/v0.1.2/install.ps1 -OutFile install.ps1
$hash = (Get-FileHash -Algorithm SHA256 -LiteralPath .\install.ps1).Hash
if ($hash -ne '5D6F46108D4C2AB7C75BE7C4AC8C8DED3D3409056C395B05C74194EDD1D3D52D') {
  throw 'SHA-256 mismatch'
} else {
  powershell -NoProfile -File .\install.ps1
}
```

The executable is unsigned. Local PowerShell policy can block the script.

### Release assets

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

### Evidence for 0.1.2

| System | Exercised on commit `9aea7d86` | Still open |
| --- | --- | --- |
| Linux x86-64, glibc and AVX2 | The Ubuntu 24.04 runner checked archive identity and verified the attestation and both scripts with `--verify-only`. On Ubuntu 24.04.5, SSH exercised the guided immediate install with the public bootstrap, a SHA-256-matched package, PATH guidance and a healthy user service. The package download directly inside the VM exceeded the network inactivity limit. A first TUI turn did not complete under QEMU TCG. The packed removal rehearsal passed on a Linux host. | First TUI turn in a native Linux environment, lingering across reboot, direct package download from the VM, and guided upgrade from 0.1.1. |
| macOS Apple Silicon | The same matrix, on a macOS 15 arm64 runner, ran the guided installer, the readiness check, the installed-session check, stop, reinstall, removal and purge. | Gatekeeper, a browser download, and the LaunchAgent after logout and login. |
| Windows x64 | The same matrix, on a Windows Server 2025 runner, ran that guided cycle and recorded the refusal under `ExecutionPolicy Restricted`. | An interactive Windows 11 session: SmartScreen, the browser mark `Zone.Identifier`, and the logon task after sign-in. |

Guided upgrade from one published package to a newer one awaits a recorded qualification. Docker on macOS and Windows awaits qualification. The sections below cover a source build, manual extraction, upgrade and removal.

## Build a release

The commands below produce the release for the machine running the build. On Linux that is the x86-64 archive. The published macOS and Windows archives are the assets of tag `v0.1.2`.

From a clean checkout, select the absolute path to Bun 1.4.2 and a new output directory outside the repository:

```sh
BUN=/absolute/path/to/bun
"$BUN" --version
BUILD_DIR="/tmp/positronic-native-$(date -u +%Y%m%dT%H%M%SZ)"
python3 positronic/scripts/positronic-native-build.py --bun "$BUN" --output "$BUILD_DIR"
```

The build requires a clean checkout for a candidate. `--allow-dirty` produces development output that the installer and packager reject. With `--version 0.1.2`, a clean build reports that version through the executable and in `build.json`. Without `--version`, it reports a local version that includes the commit and source digest. Review `"$BUILD_DIR/release/build.json"` and `"$BUILD_DIR/build-record.json"` for the version, commit, platform, runtime requirements, and inventory.

## Prepare a distribution candidate

From the checkout, run the packager against a clean build:

```sh
python3 positronic/scripts/positronic-native-package.py pack \
  --release "$BUILD_DIR/release" --output "$BUILD_DIR/package"
```

`package-record.json` records the SHA-256 of the archive and separately lists the hashes of the executable and the release inventory. The record identifies the package as a local candidate and lists pending installation or removal components. Packaging for publication requires all installation and removal components. The distribution digest covers the exact archive tested and uploaded.

| Target | Archive | Executable in `release/` | Bundled native libraries |
| --- | --- | --- | --- |
| Linux x86-64 with glibc and AVX2 | `positronic-<version>-linux-x86_64.tar.gz` | `opencode`, exposed as `positronic` by the installer | `libopentui.so`, `libfff_c.so` |
| macOS Apple Silicon | `positronic-<version>-macos-arm64.pkg` | `positronic` | `libopentui.dylib`, `libfff_c.dylib` |
| Windows x64 | `positronic-<version>-windows-x64.zip` | `positronic.exe` | `opentui.dll`, `fff_c.dll` |

The executables embed the terminal and file-search libraries. All payloads include the example configuration, templates, licenses, and `build.json`. The Linux payload includes the Python installer and its modules, the server wrapper, systemd unit, seed helper, and MCP reconciler. Linux requires the host tools and OpenSSL listed in [Requirements](requirements.md). The macOS payload is packaged with `pkgbuild` on macOS, and uses `pkgutil` for extraction and `launchctl` for optional login start. The Windows payload uses PowerShell and the Task Scheduler for the optional logon task. Git and ripgrep remain host tools. Release 0.1.2 publishes the installers and removal commands for each target. [Evidence for 0.1.2](#evidence-for-012) records which checks used these published bytes. See [macOS and Windows](#macos-and-windows) for the manual procedure on those systems.

## Verify versioned release assets

Use this procedure for release 0.1.2 and for any later immutable tag. For 0.1.2, `VERSION` is `0.1.2` and `COMMIT` is `9aea7d8666a644b69797371e83bc3849ba156c61`. Start with the explicit version and full commit SHA. Use Git, an authenticated GitHub CLI with `gh attestation verify`, Python 3.11 or newer, and the verifier from a trusted Positronic checkout. Running the Linux installer requires Python 3.11.4 or newer.

In a fresh directory, download `native-release.json` and the asset you intend to use from the same tag. The guided entry is `install` on Linux and macOS or `install.ps1` on Windows. For manual installation, select the corresponding archive in the table above. The 0.1.2 digests are in [Release assets](#release-assets). All are available under `https://github.com/p-bean-labs/positronic/releases/download/v<version>/`.

```sh
gh release download "v$VERSION" --repo github.com/p-bean-labs/positronic \
  --pattern native-release.json --pattern "$ASSET"
python3 "$CHECKOUT/positronic/scripts/positronic-native-release.py" verify-public \
  --version "$VERSION" --commit "$COMMIT" --manifest native-release.json --asset "$ASSET"
```

```powershell
gh release download "v$Version" --repo github.com/p-bean-labs/positronic `
  --pattern native-release.json --pattern $Asset
if ($LASTEXITCODE -ne 0) { throw 'Release download failed' }
py -3 "$Checkout\positronic\scripts\positronic-native-release.py" verify-public `
  --version $Version --commit $Commit --manifest native-release.json --asset $Asset
if ($LASTEXITCODE -ne 0) { throw 'Release verification failed' }
```

Continue only if verification succeeds. The verifier checks the manifest's GitHub Actions attestation for `p-bean-labs/positronic`, `.github/workflows/native-release.yml`, `refs/heads/main`, and the expected commit. It resolves `v<version>` to the same commit, checks immutability and the GitHub asset digests, and compares the selected file's SHA-256 with the attested manifest. [GitHub artifact attestation verification](https://cli.github.com/manual/gh_attestation_verify)

Use `sh ./install --describe` on Linux or macOS, or `.\install.ps1 -Describe` in PowerShell, to display the package identity without downloading it. The bootstrap verifies the archive SHA-256, then verifies the extracted version, commit, target and inventory before invoking the packaged installer. The bootstrap supports `--verify-only` or `-VerifyOnly` to check the payload before making changes to the account.

For a published version, you can also verify and run `sh ./uninstall` on Linux or macOS, or `.\uninstall.ps1` on Windows. Select the asset from the version being removed. After a standard removal, read `version` and `commit` from the removed-installation record (`~/.config/positronic/native-removed.json` on Linux, `~/.positronic-native/native-removed.json` on macOS and Windows) and download that release's script. The script verifies its release archive and delegates to the packaged uninstaller, which uses the local record. Run it with `--purge` or `-Purge` and confirm in the terminal when you want to delete the preserved data. The scripts accept `--archive` or `-Archive` to verify and use a previously downloaded copy.

## Run the guided installer

After verifying the versioned script, run it in a terminal from your own account.

```sh
sh ./install
```

```powershell
.\install.ps1
```

Press Enter to use each displayed default. A new installation uses the `standalone` profile, port `4096`, and `~/Projects` for projects. The prompt displays the full path under your account home. To customize it, enter a destination named `Projects`, such as `/data/Projects`. Its parent directory must already exist and be accessible.

The default state directory is `~/.positronic` on Linux and `~/.positronic-native/state` on macOS and Windows. You can select a private state directory directly under your account home. If the default already contains data, is a link, or has incompatible permissions, select another path. Windows requires a new state path so the installer can set its private ACL.

The default starts the service immediately. On Linux, automatic startup enables the unit to start with the systemd user manager and also starts it during installation. Lingering lets the user manager continue after the last login ends and start at boot. With automatic startup enabled and lingering disabled, the service normally starts at the next login after reboot. With automatic startup disabled, start the service manually after reboot, even if lingering is enabled. Without lingering, the service may stop after the last login ends. On macOS and Windows, automatic startup starts the service at sign-in. Docker on Linux requires a reachable Engine running Linux containers. Docker on macOS and Windows awaits qualification.

The installer shows progress on stderr and ends with the service status and the next command. Package hashes, commit and recovery details are available in the private diagnostic logs listed with the result. A Linux guided session keeps JSON off the interactive terminal. Redirect stdout to capture the same JSON result used by the flag-driven installer while continuing to answer the prompts on the terminal.

Linux flags use the same preflight as the prompts. This command selects standalone on port 4096 and starts the server.

```sh
sh ./install -- --profile standalone --port 4096 --start
```

Use `--home` on Linux or macOS and `-StateDirectory` in PowerShell to select the private state directory. The flags `--projects` and `-Projects` take the parent directory. For example, `--projects /data` produces the same destination as entering `/data/Projects` at the prompt. The installer checks the paths before downloading the archive.

Use `--defer-start` to prepare the release and start it later, `--enable` for Linux login startup, and `--linger` to enable service operation outside login sessions. For Docker, pass `--profile docker` and, when needed, `--docker-context` or `--docker-host`, with `--docker-engine` to require a specific Engine ID. On macOS, use `--port` and `--login` for port and login startup. In PowerShell, use `-Port`, `-Login`, and `-DeferStart`.

For a registered installation, reexecution of the same release reuses its recorded paths, profile, port and startup policy. This includes installations with state in `~/.positronic-new` and reinstallations that retain their data. Reconcile sessions, pending inputs and jobs and stop the existing server before reexecuting. Use the [Linux manual upgrade procedure](#upgrade-an-existing-linux-installation) or the [macOS and Windows](#macos-and-windows) procedure for a newer package. Guided upgrade from one published package to a newer one awaits a recorded qualification. To return to a prior version, follow the applicable recovery procedure with the preserved release and backup.

If system policy blocks the script or executable, use the platform guidance in the [macOS and Windows](#macos-and-windows) section and follow your account administrator’s policy. Copy the first command in the installer summary. That command starts a deferred service or opens the TUI. Inside Positronic, type `/connect`, choose a model with `/models` when you need one, and send a short first message. [Open Positronic](#open-positronic) [Start your first session](first-session.md)

## Open Positronic

The installer checks command lookup with the PATH inherited from the current terminal. Aliases and functions in your shell are not visible to that check, so confirm with the lookup command in your own terminal. The summary’s first action is the command to copy. When lookup finds the installed launcher, that command is `positronic`. When the short name is missing, shadowed, or the check is uncertain, the summary prints the absolute launcher with the quoting and call operator for your shell. A note below the summary explains how to put that directory first in a new session and keep the rest of PATH. Published release 0.1.2 still prints `positronic` in the open block; the absolute command in that block is delivered by the installer candidate that includes this guidance. Hashes and attestation for 0.1.2 stay in [Release assets](#release-assets) and [Verify versioned release assets](#verify-versioned-release-assets).

| System | Check command lookup | Expected launcher | Start a deferred service |
| --- | --- | --- | --- |
| Linux | `command -V positronic` | `~/.local/bin/positronic` | `systemctl --user start positronic-broker-native.service` |
| macOS (Zsh) | `command -V positronic` | `~/.positronic-native/positronic` | `positronic start` |
| Windows (PowerShell) | `Get-Command positronic -All` | `%USERPROFILE%\.positronic-native\positronic.cmd` | `positronic start` |

If another command appears first, check aliases, functions and executables with `type -a positronic` in Bash, Zsh or Fish, or `Get-Command positronic -All` in PowerShell. Rename or remove the conflicting alias or function from your shell configuration, or put the Positronic directory ahead of the conflicting executable in PATH. Keep the other PATH entries.

**Linux.** A new SSH login runs its login startup files again. Those files may already add `~/.local/bin` when the directory exists, even if the SSH session where you installed Positronic lacks it. Open a new SSH login and repeat the lookup. If the directory is still missing, add it to your account’s login startup file. Bash reads the first existing file among `~/.bash_profile`, `~/.bash_login`, and `~/.profile`. To update just the current Bash or POSIX shell, run `export PATH="$HOME/.local/bin:$PATH"`.

**macOS.** Run `export PATH="$HOME/.positronic-native:$PATH"` in the current Zsh session. For future login terminals, add or reorder the directory in `~/.zprofile` (or `$ZDOTDIR/.zprofile` if you set `ZDOTDIR`), then open a new login terminal. For Fish on Linux or macOS, run `fish_add_path --move` with the launcher directory to put it first for the current and future sessions.

**Windows.** Run `$env:Path = "$env:USERPROFILE\.positronic-native;$env:Path"` in the current PowerShell session. For future sessions, edit your **user** `Path` in Environment Variables and add the launcher directory if it is missing. Close and reopen your terminal application before checking again. If a system `Path` entry still wins, put the launcher directory first in your PowerShell profile for future PowerShell sessions. When saving the prepend command in a profile, run it only if the launcher directory is not already first. If `PATHEXT` was customized, include `.CMD` and retain its other entries.

If command lookup is still unavailable, open the TUI with the absolute launcher path. On Linux use `"$HOME/.local/bin/positronic"`. On macOS use `"$HOME/.positronic-native/positronic"`. In PowerShell use `& "$env:USERPROFILE\.positronic-native\positronic.cmd"`. On macOS and Windows, append `start` to the same command if you deferred the service. Once the TUI opens, enter `/connect` to configure the provider.

## Verify and extract an archive

1. Select the explicit release version, commit, target, archive SHA-256, and inventory SHA-256 from a verified release record. For a local build, use the candidate record produced in the trusted build environment. For public releases, use [Verify versioned release assets](#verify-versioned-release-assets) on the archive and any separately downloaded install or uninstall script before using them.
2. Compare the archive SHA-256 before extracting. Use `sha256sum "$ARCHIVE"` on Linux, `shasum -a 256 "$ARCHIVE"` on macOS, or `Get-FileHash -Algorithm SHA256 -LiteralPath $Archive` in PowerShell. Stop on a mismatch.
3. Extract into a fresh private directory. Use `tar -xzf "$ARCHIVE" -C "$EXTRACT"` on Linux. That command uses the system tar. The guided Linux installer extracts the same archive with Python 3.11.4 or newer. On macOS, use `pkgutil --expand-full "$ARCHIVE" "$EXTRACT"` with a destination that does not exist yet. The payload is in `"$EXTRACT/Payload/release"`. On Windows, use `Expand-Archive -LiteralPath $Archive -DestinationPath $Extract`.
4. Check the extracted inventory and compare the platform, version, and commit with the verified record. With Python 3.11 or newer and the packager from the checkout, run the command below with the extracted `release/` path and values from step 1. Compare the reported `inventorySha256` with the verified record before executing the payload. Then compare the executable's `--version` output to the same record.

```sh
python3 positronic/scripts/positronic-native-package.py verify \
  --release "$RELEASE" --target "$TARGET" --version "$VERSION" --commit "$COMMIT"
```

## Install and start

On Linux, set `RELEASE` to the verified `release/` directory from the archive or the source build. Use an empty private state directory. If the path in this example already exists, pick a new path in both commands. This example uses the standalone profile and the account's home as the parent of `Projects/`.

```sh
mkdir -m 700 "$HOME/.positronic" &&
python3 "$RELEASE/positronic-native-install.py" \
  --release "$RELEASE" \
  --home "$HOME/.positronic" \
  --projects "$HOME" \
  --profile standalone \
  --start
```

The installer writes the user launcher, configuration and systemd unit and checks ownership and the server port. It starts the service with `--start` but does not enable startup at login or boot. `--enable` changes that policy; `--linger` additionally permits the user manager to run without a login. Choose these options deliberately. The default port is 4096; use `--port` if needed.

For a manually extracted Linux archive, pass `--archive-sha256 "$ARCHIVE_SHA256" --inventory-sha256 "$INVENTORY_SHA256"` with the verified digests. The versioned installer passes both after checking the archive and the extracted inventory. A source-build installation without an archive has no archive digest to record.

For Docker MCPs, use the `docker` profile and select the intended Engine using the installer's `--docker-context` or `--docker-host` and, where appropriate, `--docker-engine`. Confirm the Engine and account permissions first. Do not run another authority against the same home.

For an older Linux build directory that predates the packaged installer, use `positronic/scripts/positronic-native-install.py` from its matching checkout.

### Verify the installed release

```sh
positronic --version
systemctl --user status positronic-broker-native.service
positronic
```

If you deferred startup, run `systemctl --user start positronic-broker-native.service` first. The unit waits for an authenticated response from the configured loopback port and checks the server version and process that owns the state directory. Compare `positronic --version` with the build record, then open the TUI. If Docker MCPs are configured, check their readiness separately. [Command lookup](#open-positronic) · [First session](first-session.md)

The local `native.json` records the prepared release. After the expected server passes authenticated readiness, `~/.local/share/positronic/native/deployment.lock` records the last healthy archive activation, including version, commit, operating system, architecture, and archive SHA-256. Preparing another release or failing to activate it leaves the last healthy record in place.

The installed supervisor checks the account lock used by installation, upgrade, and removal. An interrupted install leaves `~/.local/share/positronic/native/.install-pending` pointing to a backup. If the candidate is still running, use `positronic reconcile-activation` to recheck its identity, service policy, and readiness and finish recording the activation. If the check fails, stop the candidate, confirm that it released the state directory, and compare the unit, launchers, configuration, database, and startup policy with the backup's `deployment.json`. Restore the previous deployment as needed and reload the user manager before clearing the marker. Resume an interrupted removal with the verified uninstaller and the original purge option.

## Upgrade an existing Linux installation

1. Verify the new release and record the currently installed version, its verified release directory, and the existing deployment settings from `~/.config/positronic/native.json`. Identify the state home, projects directory, OpenCode configuration, port, startup policy, and any explicitly enabled Journal support.
2. Reconcile active sessions, pending inputs and jobs, then stop the authority with `systemctl --user stop positronic-broker-native.service`. Confirm that the service has stopped and the account has a consistent backup and its previous release available for recovery. For Docker installations, reconcile the Engine and managed MCP resources through the supported interfaces before switching releases.
3. Run the installer from the new verified `release/` with `--upgrade`, `--release`, `--home` set to the registered state directory, and `--start`. Preserve any explicit options from the existing deployment. This path requires the existing database and does not adopt a different state directory. Record the backup path the installer reports.
4. Check the version and service, and reopen the TUI to verify the existing data. If activation fails, check the installer's rollback result before retrying. Use the previous release and a compatible backup for recovery if the upgrade modified the database.

## Remove an existing Linux installation

For an installation whose account record includes `installationInventory`, use a verified, separately extracted copy of the installed release.

```sh
"$RELEASE/uninstall"
```

The uninstaller reconciles open sessions, pending inputs, and jobs. When that work is idle, it stops the identified user service and continues only after the authority has released the state directory and the unit is inactive. It disables login startup for that unit, removes the unit, launchers, and the active release directory named by the inventory, and checks that the managed process and its startup entries are gone, including on-demand startup for that unit. The account linger policy stays as it was. Other user services stay in place. A socket or path unit beside the Positronic unit stays for the manual procedure.

When sessions, pending inputs, or jobs are still open, or that work cannot be confirmed, the uninstaller leaves the installation unchanged.

Default removal keeps the agent HOME, the database and its session history, OpenCode configuration, installer backups, and projects. It also keeps earlier release directories, the account lock, and the account linger policy. It removes the active reference to the release that was just uninstalled: `~/.config/positronic/native.json` and `~/.local/share/positronic/native/deployment.lock`, plus the release directory named by that record.

It writes `~/.config/positronic/native-removed.json`. That file is a removed installation. It keeps the home, database, configuration, backups, projects, and service choices needed to reinstall with the preserved state or to delete that state later. When `deployment.lock` recorded a healthy archive, the file keeps that metadata in `activation`. The record stays a removed installation when that metadata is present. Read `version`, `commit`, and `archiveSha256` at the top of the file to identify the removed release. `activation` can name an earlier archive when a later release was prepared and then removed before it became the healthy activation.

The uninstaller prints the installed version, the user service, the removal scope, and the path of `native-removed.json`.

Reinstall with a verified installer for the release you select. It reuses the recorded state directory, database, configuration, and projects. After the new deployment is published, `native-removed.json` is retired.

The `uninstall` copy inside the removed release is deleted with that release. To delete the preserved data later, download and verify the uninstall script of the removed release:

1. From `native-removed.json`, take `version` and `commit`, and `archiveSha256` when it is present.
2. Follow [Verify versioned release assets](#verify-versioned-release-assets) for that version and commit. Download `native-release.json` and the `uninstall` asset from the same tag. The asset URL is `https://github.com/p-bean-labs/positronic/releases/download/v<version>/uninstall` when that version is published.
3. Continue only after verification succeeds. `sh ./uninstall --describe` shows the package identity. `sh ./uninstall --verify-only` checks the archive and stops before changing the account. Then run `sh ./uninstall --purge`, review the listed paths, and type `PURGE`.

To delete managed data during the original removal, while the extracted package is still on disk, run `"$RELEASE/uninstall" --purge`. The uninstaller lists the exact paths and the categories it will delete: database, history, configuration, state, and backups that this installation recorded. It states that the deletion is irreversible and waits for `PURGE` in the terminal before it changes the installation. Canceling, or running without a terminal, leaves the installation unchanged. Deletion is limited to that proven database, history, configuration, state, and backups. Projects, external configuration, credentials, Docker, Percival, and shared MCP resources stay. If a protected item is inside a selected directory, a link or redirect is unsafe, or ownership cannot be confirmed, that path is kept and the message explains how to resolve it. When managed MCP servers or executions still depend on the state being deleted, the uninstaller uses `positronic mcp server list`, `positronic mcp server deactivate`, and `positronic mcp server recover-runs` before removing that state. Those commands keep Docker images and shared MCP data.

If `installationInventory` is missing or does not agree with the registered unit, launchers, release, and managed data, or a recorded path was modified and its ownership cannot be confirmed, the uninstaller leaves the installation in place. Create the inventory with the qualified upgrade below, or follow the manual procedure. Keep any path whose ownership you cannot confirm.

A verified rerun creates the inventory for an older deployment that already has a registered state directory and database. Stop the service, then run the installer from that verified release with `--upgrade`, `--release`, and `--home` set to the registered state directory. This includes a same-version rerun. The installer rewrites the account record and adds `installationInventory`.

For a deployment that has no registered state identity, or when you cannot confirm that a path belongs to this installation, use the manual procedure.

1. Identify the unit and its overrides, the two account launchers, the registered release directory, and the Positronic state and backup paths. Confirm that each belongs to this installation. Keep a private record of the state and configuration paths for reinstatement.
2. Reconcile sessions, pending inputs and jobs. Stop the Positronic user service, disable it if enabled, and confirm that the authority released its state directory. Keep the account's `linger` setting.
3. Remove the confirmed installation's `~/.config/systemd/user/positronic-broker-native.service`, `~/.local/bin/positronic`, `~/.local/bin/positronic-server-cli`, and its verified release directory. Reload the user manager with `systemctl --user daemon-reload`. Confirm that the managed unit and launchers are gone. Keep the state directory, project files, backups, and deployment details for future recovery. Keep any component whose ownership is uncertain.
4. To also delete Positronic data manually, first review the exact registered state and backup paths, verify ownership, and check them for links, mount points, projects, externally managed configuration, and credential files. Reconcile managed MCPs that rely on this state. After explicitly choosing permanent removal, delete only the confirmed Positronic-managed data paths. Keep protected or ambiguous paths, including projects, external credentials, and shared Docker or Percival resources.

## macOS and Windows

These commands install a verified archive on macOS Apple Silicon and Windows x64. Verify the package first using [Verify and extract an archive](#verify-and-extract-an-archive). You need Python 3.11 or newer, Git, and ripgrep. On Windows, make sure `py -3` uses a supported Python. Use your regular account.

The release matrix for commit `9aea7d86` ran the guided installer, the readiness check, the installed-session check, stop, reinstall, removal and purge on a macOS 15 arm64 runner and on a Windows Server 2025 runner. The Windows run recorded the refusal under `ExecutionPolicy Restricted`. Gatekeeper, a browser download, a LaunchAgent after logout and login, and an interactive Windows 11 session remain open. See [Evidence for 0.1.2](#evidence-for-012).

Verify the GitHub build attestation and SHA-256 hashes before running an installer. The macOS package is unsigned and unnotarized. The Windows executable is unsigned. Gatekeeper, SmartScreen, and local PowerShell policy can still affect execution. Use the existing system protections and respect restrictions set by your administrator.

### Install and start

Use the version, commit, archive hash, and inventory hash from the verified record. The macOS example sets `RELEASE` to the extracted `Payload/release` directory. The Windows example sets `$Release` to the extracted `release` directory.

```sh
"$RELEASE/positronic-native-install" \
  --version "$VERSION" --commit "$COMMIT" \
  --archive-sha256 "$ARCHIVE_SHA256" --inventory-sha256 "$INVENTORY_SHA256"
```

```powershell
& "$Release\positronic-native-install.ps1" -Version $Version -Commit $Commit `
  -ArchiveSha256 $ArchiveSha256 -InventorySha256 $InventorySha256
```

A new installation uses the standalone profile under `.positronic-native` in your user profile. It uses `~/Projects` for projects unless you specify a different parent directory. The server listens on loopback port 4096 by default. On a fresh install, use `--port` on macOS or `-Port` on Windows if that port is occupied.

Check that your shell resolves the installed launcher, then compare `positronic --version` with the build record. [Open Positronic](#open-positronic)

Use `--login` on macOS or `-Login` on Windows to opt in to start at login. With `--defer-start` or `-DeferStart`, run `positronic start` before opening the TUI. The command waits for authenticated readiness from the registered supervisor's server before recording the activation. Run `positronic` and use `/connect` to configure your model provider.

Under `~/.positronic-native`, `native.json` records the prepared release and `deployment.lock` records the last healthy archive activation. A deferred or failed activation preserves the existing lock. If an installation was interrupted while a healthy candidate was running, run the installed launcher with `reconcile-activation`. The command checks the supervisor and health again before completing the activation record. If it fails, compare `install-pending.json` with the installed launcher and the LaunchAgent or scheduled task. Stop the candidate and confirm it released the state directory before restoring the previous registration and, if needed, its recorded SQLite backup. Clear the marker only after the registration, launcher, and data agree. Resume an interrupted removal with the verified uninstaller and the original purge option.

### Upgrade

Verify the higher version's package and retain the previous verified package for recovery. Reconcile active sessions, pending inputs and jobs, then run the installed launcher with `stop`. Rerun the installation command from the newer package with its version, commit, and hashes. The installer reuses the registered state and startup settings and takes a SQLite backup when a database exists. Check the reported version, then reopen the TUI and verify your sessions.

### Uninstall and optionally delete data

For an installation whose account record includes `installationInventory`, use a separately extracted, verified copy of the installed package.

```sh
"$RELEASE/uninstall"
```

```powershell
& "$Release\uninstall.ps1"
```

The uninstaller reconciles open sessions, pending inputs, and jobs. When that work is idle, it stops the identified LaunchAgent or scheduled task and continues only after the authority has released the state directory and that service is stopped. It removes that supervisor entry, the launcher, and the active release named by `installationInventory`, and checks that the managed process and its login startup entry are gone. Other agents and tasks stay in place. The plist and the scheduled-task definition stay unchanged until that entry is removed.

When sessions, pending inputs, or jobs are still open, or that work cannot be confirmed, the uninstaller leaves the installation unchanged.

Default removal keeps the agent HOME, the database and its session history, configuration, backups, and projects. It retains the account lock. It removes the active reference to the release that was just uninstalled: `~/.positronic-native/native.json` and `~/.positronic-native/deployment.lock`, plus the launcher and the release directory named by that record.

It writes `~/.positronic-native/native-removed.json`. That file is a removed installation. It keeps the home, database, configuration, backups, projects, and login choice needed to reinstall with the preserved state or to delete that state later. When `deployment.lock` recorded a healthy archive, the file keeps that metadata in `activation`. The record stays a removed installation when that metadata is present. Read `version`, `commit`, and `archiveSha256` at the top of the file to identify the removed release.

The uninstaller prints the installed version, the LaunchAgent or scheduled task, the removal scope, and the path of `native-removed.json`.

Reinstall with a verified installer for the release you select. It reuses the recorded state directory, configuration, and projects. After the new deployment is published, `native-removed.json` is retired.

The removal command inside the removed release is deleted with that release. To delete the preserved data later, download and verify the uninstall script of the removed release. Use [Verify versioned release assets](#verify-versioned-release-assets) with the `version` and `commit` from `native-removed.json`. Download `native-release.json` and `uninstall` on macOS, or `uninstall.ps1` on Windows, from that tag. Continue only after verification succeeds. `sh ./uninstall --describe` or `.\uninstall.ps1 -Describe` shows the package identity. `sh ./uninstall --verify-only` or `.\uninstall.ps1 -VerifyOnly` checks the archive and stops before changing the account. Then run `sh ./uninstall --purge` or `.\uninstall.ps1 -Purge`, review the listed paths, and type `PURGE`.

To delete managed data during the original removal, while the extracted package is still on disk, add `--purge` on macOS or `-Purge` on Windows. The uninstaller lists the exact paths and the categories it will delete: database, history, configuration, state, and backups that this installation recorded. It states that the deletion is irreversible and waits for `PURGE` in the terminal before it changes the installation. Canceling, or running without a terminal, leaves the installation unchanged. Deletion is limited to that proven database, history, configuration, state, and backups. Projects, external configuration, credentials, Docker, Percival, and shared MCP resources stay. If a protected item is inside a selected directory, a link or redirect is unsafe, or ownership cannot be confirmed, that path is kept and the message explains how to resolve it. When managed MCP servers or executions still depend on the state being deleted, the uninstaller uses `positronic mcp server list`, `positronic mcp server deactivate`, and `positronic mcp server recover-runs` before removing that state. Those commands keep Docker images and shared MCP data.

If `installationInventory` is missing or does not agree with the registered launcher, release, supervisor, and state identity, or a recorded path was modified and its ownership cannot be confirmed, the uninstaller leaves the installation in place. A same-version rerun of the verified installer writes the inventory when the deployment already has a state identity. Stop the service with the installed launcher, then run the installer again from the verified package of that version, with its version, commit, and hashes. When the inventory already agrees, that rerun leaves the installation unchanged. When the record has no state identity, the installer stops and points here.

For a deployment without that identity, or when ownership of a path cannot be confirmed, remove it manually.

On macOS:

1. Identify `~/.positronic-native/positronic`, the LaunchAgent `com.positronicbean.positronic.native`, and the release directory under `~/.positronic-native/releases`. The plist is `~/Library/LaunchAgents/com.positronicbean.positronic.native.plist` when start at login is enabled, and `~/.positronic-native/com.positronicbean.positronic.native.plist` otherwise. Confirm that each path belongs to this installation.
2. Reconcile sessions, pending inputs, and jobs. Stop the service with the launcher's `stop`. If the loaded agent is this installation, remove it from launchd with `launchctl bootout gui/<uid>/com.positronicbean.positronic.native`, replacing `<uid>` with your user id. Keep projects and `~/.positronic-native/installation.lock`.
3. Remove only the confirmed launcher, plist, and release directory. Keep the state directory, backups, projects, and any path whose ownership you cannot confirm.
4. To delete data manually, review the registered state and backup paths, verify ownership, and check for links, projects, and external configuration. Delete only the confirmed managed paths.

On Windows:

1. Identify `%USERPROFILE%\.positronic-native\positronic.cmd`, the scheduled task `com.positronicbean.positronic.native.<SID>`, and the release directory under `.positronic-native\releases`. `<SID>` is the current account's security identifier. Confirm that the task belongs to this installation before unregistering it.
2. Reconcile sessions, pending inputs, and jobs. Stop the service with the launcher's `stop`. Unregister that task only when it is this installation's task: `Unregister-ScheduledTask -TaskName 'com.positronicbean.positronic.native.<SID>' -Confirm:$false`.
3. Remove only the confirmed launcher and release directory. Keep the state directory, projects, `installation.lock`, and any path whose ownership you cannot confirm.
4. To delete data manually, review the registered state and backup paths, verify ownership, and check for links, projects, and external configuration. Delete only the confirmed managed paths.
