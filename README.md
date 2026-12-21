# Forward Loop

Forward Loop is OneBit Forward’s product development and operations system. It helps the Product Director discover opportunities, build products through an integrated AI-powered software factory, launch and maintain them, and continuously improve both the products and the system itself.

## What the system will do

1. **Discovery** — Collect evidence, research alternatives and validate demand.
2. **Planning** — Agree on scope, architecture and acceptance tests.
3. **Software factory** — Turn approved work into code, run tests and security checks, open a pull request and address review feedback.
4. **Delivery** — Prepare a release, verify deployment and support rollback.
5. **Operations** — Monitor reliability, usage, cost and maintenance needs.
6. **Product improvement** — Propose changes and measure whether they helped.
7. **Self-improvement** — Replay missed failures and propose better tools, rules or tests.

The human Product Director decides what to fund, approve, merge and release. Codex is the current coding agent. Product code and shared design components belong in [platform](https://github.com/OneBitForward/platform).

## First pilot

The pilot uses synthetic data. Two reports and a failed check show that 01:30 occurs twice when clocks move back in New York. A local model summarizes the evidence. A simulated WhatsApp message asks whether to change the scheduler or let people choose which 01:30 they mean.

The Director narrows the fix to the time picker and approves the new revision. Declining would end the proposal without creating a task. The harness exports one task with a precise test. On November 1, 2026, the two choices must resolve to 05:30 and 06:30 UTC. A simulated result links back to the decision and the three sources.

[Implementation backlog and acceptance checks](docs/implementation-backlog.md) · [Local models and WhatsApp](docs/local-model-and-communication.md)
