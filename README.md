# Forward Loop

Forward Loop helps the human Product Director decide what work deserves investment and see whether it paid off. For each change, the harness keeps the original evidence, the approved scope, the delivery record and the eventual outcome together. This repository owns the harness dashboard, decision history and task export. Product code and shared design components live in [platform](https://github.com/OneBitForward/platform).

The [implementation backlog](docs/implementation-backlog.md) lists the required capabilities, dependencies and acceptance checks. The [local model and communication specification](docs/local-model-and-communication.md) covers the Mac setup, per-project WhatsApp conversations and the rules for interrupting the Product Director.

## What the first pilot delivers

A local review inbox and a task a coding agent can act on. The following walkthrough is the acceptance scenario for the first implementation. All evidence and outcomes in it are synthetic.

| Step | What the Product Director sees or receives |
| --- | --- |
| Inspect | Two reports say a reminder scheduled for 01:30 fired an hour later than expected. A failed check shows the clock displayed 01:30 twice when daylight saving time ended in New York. The proposal links to all three sources. Real user impact is unknown. |
| Refine | The first draft proposes changing the scheduler. The Director narrows it to showing both occurrences in the time picker and confirming the selected one. The dashboard keeps both revisions. |
| Approve | The harness exports one task tied to the approved revision. Its acceptance test says that selecting the first or second 01:30 on 2026-11-01 in New York must resolve to 05:30 or 06:30 UTC, respectively. Declining the proposal produces no task. |
| Review the outcome | A labeled replay shows whether the example passed. The Director can trace the result back to the task, decision and three sources. Once a product is live, the same view should link to the release and show actual delivery failures over an agreed observation window. |

The pilot passes when importing the fixture twice and restarting preserves three sources, refining a proposal makes the older revision ineligible for approval, and repeating approval produces one task. The first implementation step is the fixture importer and local SQLite store. The same scenario must produce a cited local digest, deliver a blocked question through a simulated WhatsApp conversation, and route the reply to its project. The pilot can run before a Reminders app exists.

## Where the harness goes next

For a real product, the coding agent takes an approved task to a PR and returns the checks it ran. The Director can then see what shipped and decide whether the evidence supports keeping, revising or reverting it. If the same kind of failure keeps escaping review, the harness can propose a change to its own checks for a separate decision.
