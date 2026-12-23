# Scoped coding worker pilot

H10 begins with a fixture-only runner. `runScopedTask` loads an already exported approved task through `EvidenceStore.showTask`, checks its acceptance requirements, requires a clean repository and creates a detached Git worktree at the source commit. The caller supplies allowed repository paths, a time limit and a token ceiling. Each task identity gets one run directory and an owner-only checkpoint. A repeated start leaves the existing run untouched.

The fixture executor receives the task, worktree, limits and cancellation signal. On completion, the runner inspects changed paths and records them for review. Out-of-scope edits, missing token usage and cancellation leave a blocked or cancelled checkpoint. The source checkout is not modified. The test suite uses a disposable Git repository and never starts Codex.

Live Codex execution is deliberately gated in the runner. H09 must provide an isolated worker identity, and H10 still needs enforceable spend metering and process-level termination before enabling a Codex subprocess. A prompt, path check after execution or cooperative timeout cannot enforce these boundaries against an unrestricted coding process. H11 will add validation and browser evidence before a PR lifecycle is enabled.
