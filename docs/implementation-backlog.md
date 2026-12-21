# Forward Loop implementation backlog

This is the harness implementation inventory. The walkthrough, architecture choices and acceptance criteria are documented. All implementation rows below are open. The first demonstration uses synthetic evidence and a simulated WhatsApp transport. A second milestone proves a real message round trip before the harness is relied on for remote supervision.

## First local demonstration

| ID | Deliverable | Depends on | Acceptance check |
| --- | --- | --- | --- |
| H01 | Project registry and local evidence store | Local Node toolchain | Import two reports and a failed check into SQLite twice, restart, and recover three records for the same project. Restore a backup into a clean directory. |
| H02 | Intake, grouping and proposal drafts | H01 | Manual entry and JSON import preserve source IDs, quarantine invalid data, allow split/merge, and produce a cited proposal showing unknowns, alternatives, scope and cost. |
| H03 | Review dashboard and decision history | H02, shared design primitives from platform | Inspect evidence by keyboard, compare revisions, approve, refine or decline. Reject stale or repeated decisions and show who decided what. |
| H04 | Approved task export and simulated outcome | H03 | Export one task per approved revision with scope, constraints and acceptance test. Link a labeled replay and Director verdict back to the original evidence. |
| H05 | Local inference setup, CLI adapter and evaluation | H01 and representative fixtures | Install and identify one local model, generate a cited digest, measure quality, latency, memory and tokens saved, and demonstrate fallback when inference is unavailable. |
| H06 | Director notification rules and durable outbox | H01, H03 | Produce one project digest and one actionable blocker. A model failure or restart preserves the blocker. Verify quiet hours, urgent exceptions and duplicate suppression. |
| H07 | Two-way project conversations with simulated delivery | H04, H06 | Route a status request and refinement to the correct project, link the authenticated decision, and resume the approved revision once. Silence, ambiguous messages and stale replies leave work pending. |

Use the [pilot walkthrough](../README.md) for H01–H04 and the [local model and communication specification](local-model-and-communication.md) for H05–H07.

## Live communication and supervised execution

| ID | Deliverable | Depends on | Acceptance check |
| --- | --- | --- | --- |
| H08 | WhatsApp business sender, per-project routing and webhook | H06–H07, Director’s sender and recipient choices | Deliver an opted-in test message, receive a reply and receipt, reject unrecognized senders, and survive duplicate callbacks or a Mac restart. Verify chat layout on the Director’s phone. |
| H09 | Private access, identities and secrets | Project registry, 1Password, trusted devices | The Director can reach the authenticated dashboard from the phone and reconnect to work on the Mac. Separate worker and Director identities. Verify revocation and keep credentials out of evidence and logs. |
| H10 | Scoped coding-agent worker | H04, H09, approved task and test repository | Codex takes one task in an isolated worktree, obeys path, permission, time and spend limits, and checkpoints progress. Cancellation stops further side effects. One coding agent runs at a time. |
| H11 | Build, browser verification and review evidence | H10, product manifest with named checks | Run affected unit, integration and browser checks, capture scrubbed evidence, surface architecture and security findings, and return a PR with a preview and rollback procedure. |
| H12 | PR lifecycle and release handoff | H10–H11 | Recover a worker interrupted during PR creation without opening another PR. Track review comments, bound repair attempts, and distinguish task approval from merge, deployment, migration and spending decisions. |

H09 is required for authenticated mobile review during the H08 live test. H10–H12 can first use a disposable fixture repository. A product adapter can follow the shared design system and approved product specification.

## Portfolio, operations and continuous improvement

| ID | Deliverable | Depends on | Acceptance check |
| --- | --- | --- | --- |
| H13 | Idea intake, discovery and investment review | H01–H03 | Record audience, problem, alternatives, research, non-goals, budget, validation threshold and stop rule. The Director can fund a prototype, request research or park the idea. |
| H14 | Specification and experiment handoff | H04, H13 | Turn an approved bet into a versioned spec and tasks, including human and agent workflows, domain boundaries and checks. Trace scope changes to a new decision. |
| H15 | Release, telemetry and outcome review | H04, H12, product instrumentation | Connect a release to its proposal, compare baseline and follow-up with denominators, flag missing data, and record a keep, revise, revert or retire decision. |
| H16 | Maintenance, incident and dependency intake | H01, H06, product adapters | Route an incident immediately, create maintenance proposals from recurring failures and dependency updates, and track recovery and owner follow-up. |
| H17 | Harness improvement and evaluation | H03–H05, H15 or H16 | Turn a missed failure into a redacted fixture. Replay a proposed rule or model on held-out cases, record quality and cost, obtain separate approval and demonstrate rollback. |
| H18 | Operational controls, costs and recovery | H01, expanded with every live integration | Set retention, budget and permission limits; monitor queue age, failures and spend; rehearse restore, revocation, kill switch and catch-up after downtime before relying on live operations. |
| H19 | Second project onboarding and isolation | Registry, versioned manifest, H07, H11 | Add another project with its own checks, destination and budgets. Demonstrate that replies, evidence, credentials and releases stay scoped to the intended project. |

Platform owns shared design assets and product implementations. The harness owns their review, execution and feedback workflows. The Director sets live channels, autonomy, spend limits and the order of post-pilot work.
