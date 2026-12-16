# `/compact`

Summarizes the session to free context.

Shortcut: `/summarize`

On a V2 session, `/compact` asks the server to summarize the window the next turn would consume. The client creates the identity of the request before it leaves, and the server records the outcome of that identity, so the result can be read back for the session and the identity, and a repeated request with the same identity returns the original result instead of summarizing again. The server refuses when that window is empty, the model is unavailable, the session is already busy, or the model returns something that cannot serve as a summary, and the transcript keeps its last completed boundary. A session the V2 route does not know, or one whose history lives in the legacy projection, is confirmed against the legacy route and summarized there only when the legacy authority knows it, and the legacy route refuses a session that runs on the V2 projection.

The transcript shows the compaction as a line of its own. The line appears with the intent, names the run while the summary is being written and marks the text it shows as partial, and ends with the accepted summary or with the typed cause of the refusal, which names what to do next. A refusal leaves no boundary behind, and the partial text of a refused attempt is dropped.

A lost response does not hide the result. The client asks the same authority for the receipt of the identity it sent, and the receipt is the authority of the outcome: the line ends with the accepted summary, with the typed cause of the refusal or with the cancellation the authority recorded. While the receipt cannot be read, the line waits for the reconciliation and the request is not sent again on its own. An authority that holds no record of the identity allows the same identity to be retried by an explicit action, and an attempt that reached an outcome spends the identity, so the next attempt needs a new action and a new identity. The progress of the run is transient: the authority publishes it in bounded updates that carry a revision and an offset, so a duplicate is ignored, a gap asks the authority for the whole text, and a run that is still alive is rebuilt from the receipt when the connection comes back.

Availability depends on the active TUI route, server release, configuration and permissions. Conversation commands request an action; the agent must still have the necessary tools and authority.

[All slash commands](../slash-commands.md) · [Surface inventory](../inventory.md)
