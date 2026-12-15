# `/compact`

Summarizes the session to free context.

Shortcut: `/summarize`

On a V2 session, `/compact` asks the server to summarize the window the next turn would consume. The server refuses when that window is empty, the model is unavailable, the session is already busy, or the model returns something that cannot serve as a summary, and the transcript keeps its last completed boundary. A session the V2 route does not know is summarized through the legacy route. A lost response is checked against the published transcript before another attempt.

Availability depends on the active TUI route, server release, configuration and permissions. Conversation commands request an action; the agent must still have the necessary tools and authority.

[All slash commands](../slash-commands.md) · [Surface inventory](../inventory.md)
