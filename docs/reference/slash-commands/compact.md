# `/compact`

Summarizes the session to free context.

Shortcut: `/summarize`

On a V2 session, `/compact` asks the server to summarize the window the next turn would consume. The client creates the identity of the request before it leaves, and the server records the outcome of that identity, so the result can be read back for the session and the identity, and a repeated request with the same identity returns the original result instead of summarizing again. The server refuses when that window is empty, the model is unavailable, the session is already busy, or the model returns something that cannot serve as a summary, and the transcript keeps its last completed boundary. A session the V2 route does not know is summarized through the legacy route.

The transcript shows the compaction as a line of its own. The line appears with the intent, names the run while the summary is being written and marks the text it shows as partial, and ends with the accepted summary or with the typed cause of the refusal, which names what to do next. A refusal leaves no boundary behind, and the partial text of a refused attempt is dropped. A lost response leaves the line waiting for the reconciliation with the authority that received the request.

Availability depends on the active TUI route, server release, configuration and permissions. Conversation commands request an action; the agent must still have the necessary tools and authority.

[All slash commands](../slash-commands.md) · [Surface inventory](../inventory.md)
