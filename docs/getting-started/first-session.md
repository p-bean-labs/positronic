# Start your first session

Install and start the native service before opening the TUI. If you deferred startup or your shell finds a different `positronic`, follow the instructions for your platform. [Open Positronic](installation.md#open-positronic)

1. Copy the first command from the installer summary. If startup was deferred, that command starts the service: `systemctl --user start positronic-broker-native.service` on Linux, or `positronic start` on macOS and Windows. When the short name is not the installed launcher, the summary uses the absolute launcher instead, with `start` appended on macOS and Windows. Run the open command only after that start finishes.
2. Enter `/connect` inside Positronic and follow the provider's authentication flow. Provider setup stays in the agent. Keep credentials private and review the provider's terms and costs.
3. Enter `/models` and select an available model when the TUI asks you to choose one.
4. Send a short message, such as `Explain in one sentence what you can do`. Review the agent's proposed or completed actions and the effective permissions.
5. Use `/projects-navigator` to select a registered project, or `/project-create` to create one with the agent. A session's project selection and the operator's global selection are distinct; confirm the selection shown in the TUI.

Type `/` to discover commands available in the current context. The [slash command reference](../reference/slash-commands.md) covers projects, journal, memory, schedules and skills. Exiting the TUI does not stop the native server; use `systemctl --user status positronic-broker-native.service` to inspect it.
