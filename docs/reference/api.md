# HTTP API surfaces

The checkout contains typed protocol groups and a separate Positronic instance API. Their source schemas define exact request, response and error shapes; verify the API exposed by the selected running release before using a client. Authentication, Location, target authorization and operation-specific permissions apply even when an endpoint is discoverable. Read operations can expose private state; protect the server endpoint and credentials.

| Surface | Operations | Related contracts and limits |
|---|---|---|
| Session, message and event | Sessions, prompts, history, interruption, messages and event subscriptions. | Session lifecycle and Location are server-owned. V2 durable admission is distinct from execution; legacy session interfaces coexist. |
| Agent, provider, model, integration and credential | Discover agents/models/providers; manage applicable integrations and credentials. | Provider configuration and authorization determine usability. Never treat a listed model as proof of a working credential. |
| Permission and question | List and answer requests; inspect or remove saved permissions where supported. | Request ownership and authorization apply. |
| Filesystem, Location and project copy | Read/list/find files and inspect Location or manage project copies. | Path, Location and permission checks apply. Project registry contracts are described in [projects](capabilities/projects/project.md). |
| Skill, command and reference | Discover server-visible skills, commands and references. | Discovery does not grant invocation permissions or enumerate every TUI command. [Skills](capabilities/skills/skills.md). |
| PTY | Create, inspect, update, remove and connect to a terminal. | Server configuration and authorization apply; terminal processes have real effects. |
| Health | Report server health. | A healthy server alone does not prove model-provider access or MCP readiness. |
| Positronic instance API | Project and session placement, Journal, Memory, goals, schedule, heartbeat, MCP and agent operations. | See the corresponding [capability namespaces](capabilities/README.md). Each route has its own schema, actor, permission and feature conditions. Not every service method has a public route. |

The typed protocol API uses `/api/...` paths. Positronic instance endpoints use their own registered paths and can be consumed through the client matching that server. The authoritative route and schema definitions ship with the source and generated client; they should not be inferred from a service capability name. Background shell and delegation server controls remain open work and must not be assumed from their tool contracts.

## Targeted session interruption

Read `GET /api/session/active` for V2 drains and `GET /session/status` at the
session Location for legacy execution. A process-owned operation includes an
opaque `operationID`. Pass it as a query parameter to
`POST /api/session/:sessionID/interrupt` for V2 or
`POST /session/:sessionID/abort` for legacy execution. The token is valid for
that operation in the current server process. Legacy abort returns `false`
when the supplied ID no longer matches. V2 interruption returns HTTP 204 for
a handled request, including an expired token. Read the active state again
before reporting that the session is idle or staging a revert.
