# ADR 0020 — Schedule run authorization

- **Status:** Accepted. Fixed-shell action added 2026-11-26 in the checkout. The installed release was not rebuilt for this contract.
- **Date:** 2026-10-04
- **Phase:** F1 follow-up
- **Deciders:** Bill Kopp, sole owner. The 2026-10-04 text was decided with the agent; the 2026-11-26 amendment is Bill's recorded decision for Plan 18.
- **Companions:** ADR 0006 (permissive default), ADR 0010 (schedules), ADR 0011 (policy hierarchy), ADR 0055 (native user reach), ADR 0058 (shell process cycle)

## Context

Schedules can wake a session while no operator is present. The trigger gate
currently treats a policy `ask` as a terminal `skipped` run. Allowing only the
schedule trigger is also insufficient for scheduled prompts that need external
tools: the individual tool checks still need explicit authorization. Storing
those grants as project or generic session rules would widen their scope and
could authorize unrelated manual work in the same session.

## Decision

- A schedule may carry an explicit list of grants, each expressed as an
  existing exact policy permission and its pattern. Wildcards in permission
  names are rejected. The operator reviews and confirms these grants; prompt
  text is never parsed into executable authorization. A tool whose permission
  request only exposes pattern `*` receives tool-wide authorization for that
  exact tool; the UI explains this and does not imply recipient/argument-level
  filtering that the tool does not provide.
- Approval is bound to a digest of the schedule identity and execution-relevant
  definition: prompt, trigger, session/skill destination, project, timing and
  grants. Any change invalidates the approval and requires explicit approval
  again. A prompt update retains the prior grants and fingerprint as evidence,
  so the definition reports `approval-stale` and remains blocked until explicit
  reapproval. An API/TUI prompt edit that would stale a current approval
  requires explicit invalidation confirmation before saving. The update
  response signals when it invalidates a current approval. Direct Markdown
  edits remain subject to the dispatch-time fingerprint check. Explicit grant
  revocation removes both grants and fingerprint.
  For V2 destinations, a pause persists an invalidation marker that survives
  resume; explicit reapproval is required before unattended dispatch can use
  the grants again. This does not alter legacy v1 fingerprint calculation.
  Legacy definitions without grants remain unapproved.
- Desativação não equivale a retry: depois de pausar uma definição V2, a
  runtime deve localizar entradas abertas pela identidade original e usar a
  operação de cancelamento V2 suportada. O cancelamento fecha o recibo e o run
  de forma atômica; não reutiliza o retry legado, não apaga histórico e não
  concede autoridade à versão anterior para promover um contrato que ela não
  reconhece.
- A CLI authorization state describes the Markdown definition read at that
  moment. The dispatcher reads the definition again at execution time; a
  `current` state reported earlier does not guarantee a future run. The CLI
  distinguishes `current`, `approval-stale` (grants with a missing or mismatched
  fingerprint) and `grants-absent`.
- At dispatch, a validated approval provides temporary inherited `allow`
  rules for that run only. It may authorize the matching schedule trigger and
  matching tool checks. It is carried in Effect execution context and is not
  written to project policy or generic session approvals.
- The existing resolver remains authoritative: explicit `deny` wins over
  every `allow`, including run grants. Operator-only capabilities and
  capability-specific gates remain outside schedule grants.
- Schedule grant validation rejects known operator-only permissions (`docker.run`,
  `service.*`, `system.shutdown`, `goal.edit`, MCP configuration and skill
  management namespaces). Independent MCP/catalog gates still validate each
  invocation.
- A trigger decision `ask` or missing/invalid approval is persisted as
  `blocked`; an explicit `deny` is terminal and recorded as `skipped` with a
  denial detail. Blocked runs require an explicit operator retry after
  policy/approval changes. Retry keeps the same run ID and does not claim a
  new occurrence.
- The dispatcher must not automatically replay a run after an ambiguous
  external effect. Only a known pre-dispatch policy block is retryable.
- A recovery de uma versão anterior deve ser ensaiada em cópia dos dois
  domínios de estado. Falha de leitura do schema V2 interrompe o dispatcher;
  restauração conjunta exige registrar a janela entre o backup coerente e a
  recuperação, além dos IDs de schedule/run afetados.
- Schedule history records state transitions and the retry attempt count.
  Policy audit continues to record permission decisions; audit metadata must
  not include prompt bodies, tool payloads, email content or secrets.
- Trigger rejections retain their existing detail and record a reason code:
  `grants-absent`, `approval-stale`, `policy-ask`, or `policy-deny`. Explicit
  policy denial is terminal `skipped`; an `ask` is `blocked`. Older history
  entries may have no reason code.
- A definition without `action` remains a prompt. `action: "shell"` with
  trigger `fixed_shell` stores a literal command, an absolute shell, the
  project, the canonical Location, the canonical directory and `deadlineMs`.
  The Markdown body stays empty. The command is not built from events, prompts
  or model output. Secrets stay out of the fingerprint and out of interface
  JSON; the command stays in the protected schedule record.
- Approval of a fixed shell is the fingerprint of that revision and does not
  require session tool grants. Missing fingerprint is `grants-absent`. A
  mismatched fingerprint is `approval-stale`. A matching fingerprint is
  `current` with an empty grant list. The digest adds `action`, `command`,
  `shell`, `location`, `directory`, `deadlineMs` and `authorizationVersion: 3`.
  It omits `prompt` and the observed `device:inode` directory identity.
  Prompt definitions omit the shell keys, so their v1 digest is unchanged.
  Changing a prompt definition into a shell definition changes the digest and
  refuses the previous approval; that occurrence does not admit a prompt.
- Editing command, shell, project, Location, directory or deadline requires
  explicit invalidation confirmation. The previous fingerprint is kept, the
  state becomes `approval-stale`, and the stored directory identity is
  cleared. `setGrants([])` revokes the shell approval. `approval-stale` is
  visible before any spawn. Reapproval calls `approveShell`, which stats the
  directory and stores the identity beside the new fingerprint.
- Immediately before spawn the dispatcher rereads the schedule, the directory
  identity and the policy. A changed or unreadable directory skips the
  occurrence and does not spawn. The process runs as the service user. That
  approval does not widen the user. Reach, including the Docker Engine when
  ADR 0055 applies, stays the authority of that user under policy. The
  effective gate is `schedule.trigger.fixed_shell` for the schedule name.
  `deny` is `skipped` / `policy-deny`. `ask` is `blocked` / `policy-ask`.
  Revocation after reserve and before that reread is `blocked` /
  `grants-absent` and does not spawn.
- The shell job id is the schedule run id. The receipt owner is
  `{ type: "schedule", scheduleID, runID }`. The process cycle, the six
  receipt states and the refusal to relaunch an uncertain job are ADR 0058.
  The schedule run observes that receipt. An uncertain run keeps the receipt
  and blocks a new claim until `reconcileShell(runID, jobID)`. There is no
  automatic replay. When the observed state is `uncertain`, the operator
  sentence is the one fixed in ADR 0058: "A execução pode ter tido efeito e
  não será relançada."
- Pausing a fixed shell sets `enabled` false and clears the next due time.
  New claims are refused. The Markdown definition and the run history remain.
  An already reserved, running or uncertain job stays recoverable and
  cancellable through the supervisor that owns it. Pause does not attach the
  V2 prompt invalidation marker, because a fixed shell has no V2 session
  target. Deleting the definition removes the Markdown and the schedule index
  and leaves the history rows.

## Consequences

- Schedules without explicit grants continue through normal policy and may
  block when the policy asks for an operator.
- Consent is narrow to the schedule revision and current run. Editing the
  prompt, project, destination, timing or grants requires renewed review.
- `succeeded` still means the session turn finished without an assistant
  runtime error; it does not prove the semantic success of every requested
  external action.
- Run history and operator interfaces must expose `blocked`, denial detail,
  retry count and explicit retry.
- `schedule audit` reports the definition's last recorded modification time
  when an approval is stale. This is not an approval timestamp; the system does
  not persist approval history, and manually removing both grants and fingerprint
  cannot be distinguished from a definition that was never approved.
- For a blocked run with absent or stale approval, the operator can inspect
  `positronic schedule audit <name>`, reauthorize the current definition with
  `positronic schedule authorize <name> --grant permission=pattern
  --approve-automation`, then use `positronic schedule retry <run-id>`. The
  audit compares the current Markdown definition with the SQLite index without
  reindexing the schedule; it does not predict policy decisions or future file edits.
- Finalize the prompt before approving unattended grants. Reconfirming an edit
  acknowledges that existing approval will become stale; it does not approve
  the new prompt. Reauthorization still requires the operator to review the
  current definition and grants.
- The first implementation targets the existing `wake_session` runtime;
  future trigger adapters must preserve the same run authorization boundary.
- A fixed shell does not inherit prompt grants and does not count as a prompt
  admission or a model call. `succeeded` for that action means the shell
  receipt completed. It does not prove every effect the command may have had
  outside the recorded exit code and clipped output. `uncertain` means the
  effect may already have happened and the same id will not be launched again.
- Operator review of a fixed shell uses the existing schedule surfaces:
  `positronic schedule authorize <name> --approve-automation`,
  `positronic schedule revise-shell`, history, and
  `positronic schedule cancel <name> <runID> --server`. Cancel forwards the
  job id to the server process that reserved it and closes the slot only
  after that call. The short operator guide is
  [fixed-shell.md](../guides/fixed-shell.md).

## Alternatives considered

- Raising project trust to `full`: rejected because it authorizes unrelated
  project actions.
- Persisting schedule grants as project policy rules: rejected because they
  outlive or exceed the schedule/run and affect manual sessions.
- Adding grants to generic session rules: rejected because the session can
  contain manual work and session permissions have broader lifetime.
- Inferring grants from natural-language prompts: rejected because an LLM
  interpretation is not operator consent.
- Automatically retrying failed/ambiguous runs: rejected because an external
  side effect may already have occurred.

## References

- [Schedule preapproval plan](../plans/closed/POSITRONIC_CAPABILITY_SCHEDULE_PREAPPROVAL_PLAN.md)
- [ADR 0010 — Schedules](./0010-schedules.md)
- [ADR 0011 — Policy Hierarchy](./0011-policy-hierarchy.md)
- [ADR 0055 — Trusted host Docker access](./0055-trusted-host-docker-access.md)
- [ADR 0058 — V2 background shell](./0058-v2-background-shell.md)
- [Plan 18](../plans/closed/18-POSITRONIC_SCHEDULE_FIXED_SHELL_PLAN.md)
- [Fixed shell operator guide](../guides/fixed-shell.md)
