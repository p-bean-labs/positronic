# Interface and capability inventory

This inventory describes the checkout. Registration, permission, configuration, backend readiness and installed release are separate conditions. A service contract is not itself a model-facing tool or a promise that every interface exposes it. Use a running server's discovery and the local command's `--help` to check the selected installation.

[Public release notes](release/README.md) record changes and OpenCode provenance.

## Agent tools

The [individual tool pages](capabilities/tools/README.md) describe built-ins, Positronic application tools and their permissions. The following maps tools to underlying domains, not a guarantee of registration in every runner.

| Domain | Named tool entry points | Related contracts and conditions |
|---|---|---|
| Files and search | `read`, `write`, `edit`, `apply_patch`, `glob`, `grep` | [Projects](capabilities/projects/project.md); tool and external-directory permissions apply. |
| Processes | `bash`, `shell_job`, `shell_job_cancel` | [Policy](capabilities/runtime/policy/policy.md); background execution requires opt-in and a deadline. Server/TUI controls are not qualified. |
| Delegation | `task`, `task_wait` | [Agent](capabilities/agent/agent.md); eligible subagents and task permission. The checkout serve pilot calls `task` and cancels a second child. General TUI operations remain open. |
| Interaction | `question`, `todowrite`, `skill` | [Skills](capabilities/skills/skills.md), [goals](capabilities/automation/goal.md); client support, permission and skill discovery apply. |
| Web | `webfetch`, `websearch` | Network, permissions and, for search, a configured backend. |
| Memory | `memory_retrieve`, `memory_upsert`, `memory_traverse` | [Memory](capabilities/memory/memory.md); global evidence authorization and applicable permissions. |
| Journal | `journal_read`, `journal_request`, `journal_append`, `journal_update`, `journal_operation` | [Journal](capabilities/memory/journal.md); `POSITRONIC_JOURNAL_OKF=1`, target authorization and action permissions. |
| Goals and heartbeat | `goal_complete`, `goal_block`, `heartbeat_inspect` | [Goal](capabilities/automation/goal.md), [heartbeat](capabilities/automation/heartbeat.md); registered in the legacy registry, not established as V2 tools by that registration. |
| Host executor | `runtime_capabilities`, `vcs_status`, `vcs_preflight`, `vcs_publish`, `vcs_operation`, `runtime_policy_get`, `runtime_policy_update`, `runtime_policy_operation` | [MCP and host runtime](capabilities/runtime/mcp/mcp-docker.md); executor, project/ref scope, permissions and host grants. |
| Image and deployment | `image_scan`, `image_job`, `image_authorize`, `deployment_submit`, `deployment_status` | [MCP and host runtime](capabilities/runtime/mcp/mcp-docker.md); eligible receipts, controller and grants as applicable. Controller/rollback are not generally qualified. |

Tool registration can also vary by client and model. The legacy registry contains conditional experimental LSP, plan and code-mode tools; their presence does not establish V2 availability. `image_build` and `image_remove` are retained request contracts, not registered tools. MCP and plugin tool names are dynamic: their availability depends on discovery, handshake, server configuration and permissions. A listed or authorized server is not proof of a successful connection.

## TUI slash commands

The [slash command index](slash-commands.md) links to individual command pages. TUI commands, aliases, server prompt templates, and configured commands are distinct sources. Discovering a skill does not itself create a human slash command. Screen commands perform actions only after interaction; conversational commands ask the model to act, subject to available tools and permissions. Session-only, provider-specific and experimental commands appear only in their applicable context. TUI commands take precedence when a server command uses the same name.

## Command line

The [CLI reference](cli.md) maps command families to the service contracts they invoke. `positronic --help` and `<command> --help` for the selected release are authoritative for flags and local availability. A launcher may dispatch differently from the underlying `opencode` executable. CLI access does not imply that a model-facing tool exists.

## HTTP and client APIs

The [API reference](api.md) maps the typed protocol groups and the separate Positronic instance API to their domains. Authentication, location, policy and permission checks are enforced by the relevant route and operation. A route's presence in source does not prove it is enabled, reachable or compatible with an installed client. V2 and legacy session surfaces coexist; avoid treating their identifiers and semantics as interchangeable.

## Service contracts

The [namespace index](capabilities/README.md) is generated from annotated service interfaces. The [individual contract index](capabilities/contracts/README.md) includes the separately generated skill management contracts. These entries include internal invokers such as the scheduler and runtime, and do not enumerate dynamic tools, every CLI command or every HTTP route. The namespace pages contain shared conditions and remain authoritative for their generated contracts.
