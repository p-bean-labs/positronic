<p align="center">
  <img src="docs/assets/readme/banner.webp" width="880" alt="Marca Positronic. Scientific R&D operating system. More science. Less busywork. Connected scientific intelligence.">
</p>

<h1 align="center">Positronic</h1>

<p align="center">
  <strong>Un agente persistente para equipos de investigación y desarrollo.</strong><br>
  Los proyectos, las herramientas autorizadas, los procedimientos reutilizables y el registro del trabajo quedan en un mismo lugar, y la decisión científica sigue en manos de quien conduce la investigación.
</p>

<p align="center">
  <a href="README.md">English</a>
  &nbsp;·&nbsp;
  <a href="README.br.md">Português</a>
  &nbsp;·&nbsp;
  <strong>Español</strong>
  &nbsp;·&nbsp;
  <a href="docs/README.md">Documentación</a>
  &nbsp;·&nbsp;
  <a href="LICENSE">MIT</a>
</p>

<p align="center">
  <a href="https://github.com/p-bean-labs/positronic/actions/workflows/check.yml"><img src="https://github.com/p-bean-labs/positronic/actions/workflows/check.yml/badge.svg" alt="estado del workflow check"></a>
  <a href="https://github.com/p-bean-labs/positronic/releases/latest"><img src="https://img.shields.io/github/v/release/p-bean-labs/positronic?label=release" alt="Última versión"></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/p-bean-labs/positronic" alt="licencia MIT"></a>
</p>

<p align="center">
  <strong>Versión 0.1.4</strong> (en preparación) · Linux x86-64 · macOS Apple Silicon · Windows x64 · <a href="#instalar">Instalar</a> · <a href="docs/README.md">Documentación</a>
</p>

> **Alcance.** Esta página describe el producto, la versión 0.1.4 en preparación y la instalación publicada. Lo que hace una instalación depende de la versión instalada, de la configuración y de los permisos; la [guía de arquitectura](docs/concepts/architecture.md) y la [referencia de capacidades](docs/reference/capabilities/README.md) son donde se declara un contrato. La versión **0.1.4** está documentada en las [notas de la versión](docs/reference/release/0.1.4.md); la **0.1.3** sigue siendo la instalación publicada, e [Instalar](#instalar) registra lo que ya se ha ejercitado y lo que sigue abierto en esos archivos.

La interfaz de terminal se conecta a la instancia configurada de `opencode serve`, el servidor que es la autoridad de las sesiones y de los servicios Positronic. La pantalla de abajo es una captura de desarrollo de ese terminal, lista para recibir una solicitud.

<p align="center">
  <img src="docs/assets/readme/launcher.webp" width="880" alt="Terminal de Positronic con el campo de solicitud vacío.">
</p>

## Qué hace Positronic

Documentos, datos, scripts, protocolos y decisiones de un laboratorio suelen vivir separados. Positronic es la capa operativa que los coloca en el contexto de un proyecto, con una persona en los dos extremos: el equipo define los límites y el equipo revisa el resultado.

<table>
  <tr>
    <td width="33%" align="center" valign="top">
      <img src="docs/assets/readme/icon-connections.png" width="84" alt="Tres nodos conectados."><br><br>
      <strong>Capacidad</strong><br>
      <sub>Proyectos, archivos y las herramientas que el equipo autoriza comparten el mismo contexto de trabajo.</sub>
    </td>
    <td width="33%" align="center" valign="top">
      <img src="docs/assets/readme/icon-modularity.png" width="84" alt="Una cuadrícula de módulos con un nodo en foco."><br><br>
      <strong>Método</strong><br>
      <sub>Los procedimientos reutilizables son skills. Una skill propuesta espera revisión humana.</sub>
    </td>
    <td width="33%" align="center" valign="top">
      <img src="docs/assets/readme/icon-knowledge.png" width="84" alt="Un grafo de conocimiento pequeño."><br><br>
      <strong>Continuidad</strong><br>
      <sub>El journal registra el trabajo. La memoria global guarda evidencia autorizada, con alcance y procedencia.</sub>
    </td>
  </tr>
</table>

<p align="center">
  <img src="docs/assets/readme/fragmentado.webp" width="880" alt="Dibujo conceptual: recursos de I+D dispersos junto a los mismos recursos unidos por el contexto del proyecto, con revisión humana.">
</p>

> Dibujo conceptual. Propone una forma de coordinar el trabajo; no es una captura de la aplicación.

- **Proyectos e identidad.** Un registro y un navegador eligen el proyecto de la sesión. Las instrucciones globales y la cápsula del proyecto llevan el contexto y la política.
- **Journal, memoria y Dream.** El journal registra notas. La memoria global guarda y recupera evidencia. Dream es la consolidación opcional de fuentes autorizadas.
- **Objetivos y rutinas.** Un objetivo pertenece a una sesión. Las tareas programadas persisten trabajo para más tarde. El heartbeat, opcional, repite una instrucción en su propia sesión global.
- **Skills.** Skill Workshop deja los cambios en revisión hasta que un operador los publica.
- **Herramientas conectadas.** Los servidores MCP gestionados exponen herramientas mediante un catálogo y un ciclo de vida, con controles separados para operaciones en el host y para la política.

<p align="center">
  <img src="docs/assets/readme/journal.webp" width="880" alt="Journal Navigator con la lista de notas y el contenido de la nota seleccionada.">
</p>

> Journal Navigator en una versión de desarrollo. Lo que una instalación conserva depende de la configuración; la pantalla no establece una auditoría externa.

La documentación de referencia está en inglés. [Proyectos](docs/reference/capabilities/projects/README.md) · [Journal, memoria y Dream](docs/reference/capabilities/memory/README.md) · [Objetivos, agendas y heartbeat](docs/reference/capabilities/automation/README.md) · [Skills](docs/reference/capabilities/skills/README.md) · [Runtime y MCP](docs/reference/capabilities/runtime/README.md)

## Una sesión, de principio a fin

1. Ejecuta `positronic` para abrir el terminal conectado al servidor configurado.
2. Escribe `/connect` y sigue el flujo de autenticación del proveedor. Mantén las credenciales privadas y revisa los términos y los costos del proveedor.
3. Escribe `/models` y elige un modelo disponible.
4. Empieza con una solicitud pequeña, como pedir al agente que explique a qué puede acceder. Revisa las acciones propuestas o completadas y los permisos efectivos.
5. Usa `/projects-navigator` para elegir un proyecto registrado, o `/project-create` para crear uno con el agente.

Escribe `/` para descubrir los comandos disponibles en el contexto actual. [Primera sesión](docs/getting-started/first-session.md) tiene los mismos pasos con las observaciones que importan en una máquina real.

## La forma del trabajo

El equipo define el contexto. Los módulos ayudan a organizar la ejecución. Las científicas y los científicos validan. El dibujo es la arquitectura conceptual del producto, en portugués, el primer idioma editorial. La [guía de arquitectura](docs/concepts/architecture.md) describe el sistema en ejecución, en inglés.

<p align="center">
  <img src="docs/assets/readme/arquitetura.webp" width="880" alt="Arquitectura conceptual: el equipo define límites, apps, skills y memoria contribuyen a una salida documentada, y el equipo revisa la decisión.">
</p>

> Representación conceptual. Los componentes ilustran una visión de arquitectura; no prueban funcionalidades ya publicadas.

Una skill sigue un camino explícito: propuesta, revisión humana, verificación prevista, aprobación humana y uso condicionado. Las compuertas del dibujo describen la gobernanza prevista.

<p align="center">
  <img src="docs/assets/readme/skills.webp" width="880" alt="Camino conceptual de una skill, de la propuesta a la revisión humana, la prueba prevista, la aprobación humana y el uso condicionado.">
</p>

> Dibujo conceptual de la gobernanza prevista de una skill. No es una captura de la aplicación.

Un resultado que vale la pena guardar puede seguirse desde la fuente, pasando por la herramienta y el método, hasta los parámetros, la salida documentada y la lectura humana. El registro efectivo depende del flujo y del despliegue.

<p align="center">
  <img src="docs/assets/readme/rigor.webp" width="880" alt="Flujo conceptual de trazabilidad, desde la fuente y el método hasta los parámetros, la salida documentada y la revisión humana.">
</p>

> Dibujo conceptual de trazabilidad. El registro efectivo depende del flujo y del despliegue.

## Instalar

La versión **0.1.3** se instala en Linux x86-64 con glibc y AVX2, en macOS Apple Silicon y en Windows x64. La etiqueta [v0.1.3](https://github.com/p-bean-labs/positronic/releases/tag/v0.1.3) es inmutable y apunta al commit `97610268b951f422924c04e90f68a9d947e516c7`. Los commits posteriores quedan fuera de esta versión.

Una instalación nueva muestra una pantalla. Enter instala la configuración recomendada. Personalizar pregunta cada elección. Cancelar se detiene antes de la descarga. La pantalla nombra el directorio efectivo de proyectos. El instalador indica el avance y termina con el estado del servicio y el comando para abrir `positronic`. El texto sigue `POSITRONIC_LANGUAGE` cuando esa variable está definida y, si no, el idioma de la cuenta.

Hazlo en dos pasos. Primero instala las herramientas del sistema de abajo. Después descarga el instalador, comprueba el SHA-256 y ejecútalo. El instalador no instala Git, ripgrep ni Python. Se detiene cuando falta uno de ellos. La misma lista está en los [requisitos](docs/getting-started/requirements.md).

### 1. Instalar las herramientas del sistema

| Sistema | Pon esto en la máquina | El instalador también exige |
| --- | --- | --- |
| Linux x86-64 | `/usr/bin/python3` 3.11.4 o posterior, `git`, `rg`, `openssl` y `libcrypto.so.3` | glibc, una CPU con AVX2 y una sesión de usuario de systemd. Ejecútalo con tu propio usuario. |
| macOS Apple Silicon | `python3` 3.11 o posterior, `git` y `rg` | macOS 15 o posterior, desde un inicio de sesión gráfico. `pkgutil` y `launchctl` ya están. |
| Windows x64 | `py -3` con Python 3.11 o posterior, `git` y `rg` | Windows con build 22000 o posterior. PowerShell y el servicio del Programador de tareas en ejecución ya están. |

#### Linux

Estos comandos instalan las herramientas del sistema. No instalan Positronic. `curl` solo sirve para la descarga del paso siguiente. `systemctl` y `loginctl` vienen con systemd.

Ubuntu 24.04, y otros sistemas de la familia Debian cuyo `/usr/bin/python3` ya sea 3.11.4 o posterior:

```sh
sudo apt-get update
sudo apt-get install python3 git ripgrep openssl curl
```

Fedora, cuando `python3` ya es 3.11.4 o posterior:

```sh
sudo dnf install python3 git ripgrep openssl curl
```

Arch Linux. El paquete `openssl` proporciona hoy el comando `openssl` como OpenSSL 4, y `openssl-3` proporciona `libcrypto.so.3`. Instala los dos.

```sh
sudo pacman -S --needed python git ripgrep openssl openssl-3 curl
```

Ubuntu 22.04 trae Python 3.10. Debian 12 trae Python 3.11.2. En esos sistemas el paquete `python3` de la distribución es demasiado antiguo para extraer el archivo de la versión. Usa un sistema cuyo `/usr/bin/python3` sea 3.11.4 o posterior.

Abre una sesión de inicio normal y comprueba:

```sh
/usr/bin/python3 --version
command -v git rg systemctl loginctl openssl
/usr/bin/python3 -I -c 'import ctypes; ctypes.CDLL("libcrypto.so.3"); print("libcrypto.so.3 ok")'
loginctl show-user "$UID" -p Linger --value
systemctl --user --version
```

`/usr/bin/python3 --version` debe mostrar 3.11.4 o posterior. La comprobación de libcrypto debe imprimir `libcrypto.so.3 ok`. `loginctl` y `systemctl --user` deben ejecutarse. El instalador rechaza ejecutarse como root, en una CPU sin AVX2 o en un sistema cuya biblioteca C no sea glibc.

#### macOS Apple Silicon

`pkgutil` y `launchctl` forman parte de macOS. Instala Git, ripgrep y Python:

```sh
brew install git ripgrep python
```

Cuando falte `brew`, instala Homebrew desde [brew.sh](https://brew.sh) y vuelve a ejecutar el comando. Abre un terminal nuevo cuando las comprobaciones de abajo no vean las herramientas nuevas.

```sh
python3 --version
command -v git rg pkgutil launchctl
sw_vers
```

`python3 --version` debe mostrar 3.11 o posterior, y `sw_vers` debe mostrar macOS 15 o posterior. Ejecuta el instalador desde un terminal de una sesión gráfica. El instalador acepta Apple Silicon y rechaza otra arquitectura de Mac. El paquete sigue sin firma de Developer ID y sin notarización.

#### Windows x64

PowerShell y el Programador de tareas forman parte de Windows. Instala Git, ripgrep y Python 3.13, que incluye el lanzador `py`:

```powershell
winget install --id Git.Git -e --accept-package-agreements --accept-source-agreements
winget install --id BurntSushi.ripgrep.MSVC -e --accept-package-agreements --accept-source-agreements
winget install --id Python.Python.3.13 -e --accept-package-agreements --accept-source-agreements
```

Cierra el terminal y abre otro para que los comandos nuevos entren en `PATH`. Mantén habilitado el lanzador de Python. Después comprueba:

```powershell
py -3 --version
git --version
rg --version
(Get-Service Schedule).Status
```

`py -3 --version` debe mostrar 3.11 o posterior. El servicio Schedule debe estar `Running`. El instalador rechaza Windows 10. El ejecutable sigue sin firma Authenticode, y la política local de PowerShell puede bloquear el script.

### 2. Instalar Positronic

Descarga el instalador de esa etiqueta, comprueba el SHA-256 y solo entonces ejecútalo. El script muestra el objetivo, la versión, el commit y el hash del archivo, comprueba el archivo y arranca el instalador empaquetado. `sh ./positronic-install --describe` en Linux o macOS, y `.\install.ps1 -Describe` en Windows, muestra esa identidad y se detiene antes de la descarga.

Una instalación nueva recomienda el perfil `standalone`, el puerto de loopback 4096 y la carpeta de la cuenta como padre de `Projects/`. Enter en la primera pantalla instala esa configuración, inicia el servicio ahora y deja el inicio automático apagado. Lingering permanece apagado, salvo que ya esté habilitado. Personalizar pregunta las elecciones de abajo. Cancelar se detiene antes de la descarga. Los servidores MCP gestionados corren en Docker. El perfil `standalone` no arranca Docker y no puede usarse con servidores MCP en Docker configurados. Usar un modelo exige una cuenta y credenciales de un proveedor compatible.

**Opciones del servicio en Linux.** Personalizar pregunta cada una por separado, salvo que habilitar el inicio automático también inicia el servicio ahora:

| Pregunta | Predeterminado | Efecto |
| --- | --- | --- |
| `Enable automatic startup` | `no` | Habilita el servicio para arrancar con el gestor de usuario y lo inicia ahora. Sin lingering, después de reiniciar el gestor puede arrancar solo cuando entres en la cuenta. |
| `Enable lingering` | `no` | Mantiene disponible el gestor de usuario fuera de las sesiones y permite que arranque al iniciar el sistema. Lingering por sí solo no habilita el servicio de Positronic. |
| `Start the service now` | `yes` | Inicia el servicio sin habilitar el inicio automático. Se pregunta cuando no se habilita el inicio automático; responde `no` para aplazar el arranque. |

Para iniciar el servicio al arrancar el sistema y mantenerlo disponible después de desconectar SSH, responde `yes` tanto al inicio automático como a lingering. Al aceptar todos los valores predeterminados, el servicio arranca ahora, pero puede detenerse al cerrar la última sesión y habrá que iniciarlo manualmente tras reiniciar. Iniciar el servicio no configura un proveedor ni inicia una tarea del agente; abre `positronic` y usa `/connect` para configurar el proveedor.

En una instalación Linux existente, puedes habilitar esta política sin reinstalar (el servicio también arranca ahora):

```sh
sudo loginctl enable-linger "$USER"
systemctl --user enable --now positronic-broker-native.service
```

Comprueba con `loginctl show-user "$USER" -p Linger`, `systemctl --user is-enabled positronic-broker-native.service` y `systemctl --user status positronic-broker-native.service`. Para iniciar el servicio sin habilitar el inicio automático, usa `systemctl --user start positronic-broker-native.service`.

#### Linux x86-64

```sh
curl -fsSL --output positronic-install \
  https://github.com/p-bean-labs/positronic/releases/download/v0.1.3/install &&
printf '%s  %s\n' 9ec0f560bdf84c240c99653bf4402d8314bd9ad7d744a3cc2b39133ce69e698f positronic-install | sha256sum -c - &&
sh ./positronic-install
```

El archivo de esta versión es `positronic-0.1.3-linux-x86_64.tar.gz`, SHA-256 `156645cd48d14942e0daf7925d933c6ab4de7f3037057167bf171f1df7b6039c`.

#### macOS Apple Silicon

```sh
curl -fsSL --output positronic-install \
  https://github.com/p-bean-labs/positronic/releases/download/v0.1.3/install &&
printf '%s  %s\n' 9ec0f560bdf84c240c99653bf4402d8314bd9ad7d744a3cc2b39133ce69e698f positronic-install | shasum -a 256 -c - &&
sh ./positronic-install
```

El archivo es `positronic-0.1.3-macos-arm64.pkg`, SHA-256 `261c2160700dc27725984d099e80969f2eb3a1e1852e4307f5e4d4d3a91cfdbc`.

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

El archivo es `positronic-0.1.3-windows-x64.zip`, SHA-256 `2cfc4ba36a3daefb7a614010b197fc0fe238b9df8113168b369a1c4c2b1fd293`.

### Lo que ya se ha ejercitado en la 0.1.3

Los ciclos guiados de macOS y Windows se ejecutaron en runners de GitHub. Las pruebas de Linux de estos archivos se ejecutaron en un runner Ubuntu 24.04 y en un host Linux para la eliminación empaquetada. Consulta [Evidencia de la 0.1.3](docs/getting-started/installation.md#evidence-for-013).

| Sistema | Ejercitado en el commit `97610268` | Abierto |
| --- | --- | --- |
| Linux x86-64, glibc y AVX2 | El runner Ubuntu 24.04 comprobó la identidad del paquete, instaló con inicio diferido y arranque al iniciar sesión, y verificó la atestación y los dos scripts con `--verify-only`. El `install --describe` público corresponde a esta etiqueta. La prueba de eliminación del paquete pasó en un host Linux. | Instalación guiada en una cuenta Linux, primer turno de TUI, lingering después de reiniciar, descarga directa del paquete y actualización guiada desde la 0.1.2. |
| macOS Apple Silicon | La misma matriz, en un runner macOS 15 arm64, recorrió el instalador guiado, la comprobación de disponibilidad, la sesión instalada, la parada, la reinstalación, la eliminación y el purge. | Gatekeeper, una descarga desde el navegador y el LaunchAgent después de cerrar la sesión y volver a entrar. |
| Windows x64 | La misma matriz, en un runner Windows Server 2025, recorrió ese ciclo guiado y registró el rechazo con `ExecutionPolicy Restricted`. | Una sesión interactiva en Windows 11: SmartScreen, la marca del navegador `Zone.Identifier` y la tarea de inicio de sesión después de volver a entrar. |

### Verificar, eliminar y actualizar

**Verificar.** Los digests de arriba cubren el instalador y el archivo. Los archivos publicados también llevan una atestación de build de GitHub, que puedes comprobar tú mismo después de descargar un archivo:

```sh
gh attestation verify positronic-0.1.3-linux-x86_64.tar.gz --repo p-bean-labs/positronic
gh attestation verify positronic-0.1.3-macos-arm64.pkg --repo p-bean-labs/positronic
gh attestation verify positronic-0.1.3-windows-x64.zip --repo p-bean-labs/positronic
```

El [procedimiento de verificación](docs/getting-started/installation.md#verify-versioned-release-assets) comprueba el manifiesto, la atestación y el archivo antes de ejecutar nada.

**Eliminar.** La eliminación conserva la carpeta del agente, la base de datos, el historial, la configuración, las copias de seguridad y los proyectos. Para una instalación cuyo registro incluye `installationInventory`, ejecuta el desinstalador empaquetado desde una copia verificada de la versión instalada:

```sh
"$RELEASE/uninstall"
```

```powershell
& "$Release\uninstall.ps1"
```

Para borrar también el estado conservado, añade `--purge` o `-Purge` y escribe `PURGE` en el prompt. El [procedimiento de eliminación](docs/getting-started/installation.md#remove-an-existing-linux-installation) describe qué se conserva, qué se borra y cuándo el desinstalador deja la instalación sin cambios.

**Actualizar.** La actualización guiada de un paquete publicado a otro más nuevo aún espera una cualificación registrada. Hasta entonces, sigue el [procedimiento de actualización de Linux](docs/getting-started/installation.md#upgrade-an-existing-linux-installation) o el [procedimiento de macOS y Windows](docs/getting-started/installation.md#macos-and-windows): verifica el paquete más nuevo, conserva el anterior para recuperación, reconcilia sesiones, entradas pendientes y jobs, y detén el servicio antes de cambiar.

## Costo, datos y confianza

La distribución pública es gratuita, bajo la [licencia MIT](LICENSE). Los proveedores de modelos, la infraestructura y los servicios opcionales pueden tener un costo propio. El lugar donde viven los archivos y el lugar donde el modelo los procesa son decisiones separadas: un modelo local o privado, cuando está configurado, mantiene el contenido científico fuera de un proveedor externo, y un proveedor remoto recibe lo que necesita para ejecutarse.

Positronic no incluye analítica de uso ni informes de fallos. El runtime hace una única solicitud periódica por su cuenta: aproximadamente una vez por hora actualiza su catálogo de modelos desde `models.opencode.ai`, sin enviar contenido más allá de un User-Agent que identifica la versión y el cliente. Define `OPENCODE_DISABLE_MODELS_FETCH=1` en el entorno del servidor para desactivarla. Los proveedores de modelos y los servidores MCP se contactan cuando los configuras o los usas, y un exportador de OpenTelemetry permanece apagado hasta que definas `OTEL_EXPORTER_OTLP_ENDPOINT`.

Lee el [modelo de operación y confianza](docs/concepts/security-and-trust.md) antes de exponer el servidor o de conceder acceso.

## Relación con OpenCode

Positronic está construido sobre un fork de [OpenCode](https://github.com/anomalyco/opencode) mantenido de forma selectiva. El fork conserva un commit fijo del upstream y aplica backports auditados; `opencode serve` es el servidor al que se conecta el terminal.

| Referencia | Papel |
| --- | --- |
| Positronic **0.1.4** | Versión en preparación; consulta las [notas](docs/reference/release/0.1.4.md). |
| Positronic **0.1.3** | Instalación publicada, en el commit `97610268b951f422924c04e90f68a9d947e516c7`. |
| Commit de OpenCode `3dd1b3053979971d8eb03ef37b29de07b892d95c` | Base de código fijada en el [catálogo de parches](positronic/upstream/patches.json). |
| OpenCode **v2.4.1** | Versión de referencia de la evaluación de refactorización del 25 de noviembre. |

Las dos líneas de versión son independientes y no implican paridad de funcionalidades. Las [notas de la versión](docs/reference/release/0.1.3.md#relationship-to-opencode) tienen la tabla completa y los límites de la evaluación.

## Documentación

- [Documentación pública](docs/README.md)
- [Requisitos](docs/getting-started/requirements.md) y [guía de instalación](docs/getting-started/installation.md)
- [Primera sesión](docs/getting-started/first-session.md) y [configuración](docs/guides/configuration.md)
- [Arquitectura](docs/concepts/architecture.md) y [modelo de operación y confianza](docs/concepts/security-and-trust.md)
- [Inventario de interfaces](docs/reference/inventory.md) y [capacidades por dominio](docs/reference/capabilities/README.md)
- [Comandos de la TUI](docs/reference/slash-commands.md), [CLI](docs/reference/cli.md) y [APIs HTTP](docs/reference/api.md)
- [Notas de la versión](docs/reference/release/README.md), incluidas la [0.1.4](docs/reference/release/0.1.4.md) y la [0.1.3](docs/reference/release/0.1.3.md)
- [Recuperación OCI heredada](docs/legacy/docker-p6-recovery.md)

## Desarrollo

El monorepo guarda la aplicación y los workspaces en `packages/`. El soporte de build y runtime vive en `positronic/`, los registros de desarrollo en `positronic/docs/` y la procedencia del upstream en `positronic/upstream/`. Usa Bun **1.4.2** para trabajar en este checkout.

[Contribución](CONTRIBUTING.md) · [Instrucciones para agentes](positronic/AGENTS.md) · [Guía de pruebas](TEST-GUIDE.md)

`CONTRIBUTING.md` y `TEST-GUIDE.md` están en portugués; la documentación pública bajo `docs/` está en inglés.

Mantenido por Bill Kopp para Positronic Bean Labs.

<details>
<summary>Cómo leer las figuras y las afirmaciones</summary>

<br>

El banner, los iconos y las tarjetas anchas son arte de marca y dibujos conceptuales del sistema visual de Positronic. El terminal y el Journal Navigator son capturas de la interfaz en desarrollo. Las tarjetas conceptuales se identifican como conceptuales, describen una forma prevista para el trabajo y están en portugués, el primer idioma editorial del producto.

El comportamiento de una instalación es el de esa versión, esa configuración y esos permisos. La [guía de arquitectura](docs/concepts/architecture.md), la [referencia de capacidades](docs/reference/capabilities/README.md) y las [notas de la versión](docs/reference/release/0.1.3.md) son donde se declara un contrato o un límite.

</details>
