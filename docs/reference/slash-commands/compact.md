# `/compact`

Summarizes the session to free context.

Shortcut: `/summarize`

On a V2 session, `/compact` asks the server to summarize the window the next turn would consume. The client creates the identity of the request before it leaves, and the server records the outcome of that identity, so the result can be read back for the session and the identity, and a repeated request with the same identity returns the original result instead of summarizing again. The server refuses when that window is empty, the model is unavailable, the session is already busy, or the model returns something that cannot serve as a summary, and the transcript keeps its last completed boundary. A session the V2 route does not know, or one whose history lives in the legacy projection, is confirmed against the legacy route and summarized there only when the legacy authority knows it, and the legacy route refuses a session that runs on the V2 projection.

Manual V2 compaction reserves up to 8,192 output tokens, subject to the model's effective output limit and available context window. If the window is unknown or has too little room for the minimum reserve, the server reports the budget problem before requesting a summary.

The transcript shows the compaction as a line of its own. The line appears with the intent, names the run while the summary is being written and marks the text it shows as partial, and ends with the accepted summary or with the typed cause of the refusal. A completed V2 summary may use prose or another useful format; the suggested sections are not mandatory. A refusal leaves the last completed boundary in place.

If the provider reaches its output limit and produced visible text, `/compact-draft` opens the incomplete draft and `/copy-compact-draft` copies it. The server keeps drafts in memory for up to 15 minutes, subject to a 256 KiB limit per draft and 4 MiB across the process; an excerpt is marked when the text was cut to fit. Drafts may be evicted sooner under memory pressure and disappear when the server restarts or the session is deleted. The receipt retains the cause after the draft is gone. Reopening or copying checks availability with the same server and does not request another summary.

A lost response does not hide the result. The client asks the same authority for the receipt of the identity it sent, and the receipt is the authority of the outcome: the line ends with the accepted summary, with the typed cause of the refusal or with the cancellation the authority recorded. While the receipt cannot be read, the line waits for the reconciliation and the request is not sent again on its own. An authority that holds no record of the identity allows the same identity to be retried by an explicit action, and an attempt that reached an outcome spends the identity, so the next attempt needs a new action and a new identity. The progress of the run is transient: the authority publishes it in bounded updates that carry a revision and an offset, so a duplicate is ignored, a gap asks the authority for the whole text, and a run that is still alive is rebuilt from the receipt when the connection comes back.

Availability depends on the active TUI route, server release, configuration and permissions. Conversation commands request an action; the agent must still have the necessary tools and authority.

[All slash commands](../slash-commands.md) · [Surface inventory](../inventory.md)
