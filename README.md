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

The pilot uses synthetic data. Two reports and a failed check show that 01:30 occurs twice when clocks move back in New York. A local model summarizes the evidence. A simulated chat message asks whether to change the scheduler or let people choose which 01:30 they mean.

The Director narrows the fix to the time picker and approves the new revision. Declining would end the proposal without creating a task. The harness exports one task with a precise test. On November 1, 2026, the two choices must resolve to 05:30 and 06:30 UTC. A simulated result links back to the decision and the three sources.

[Implementation backlog and acceptance checks](docs/implementation-backlog.md) · [Local models and messaging](docs/local-model-and-communication.md)

## Set up a coding agent on another machine

Clone this repository, use the Node version in `.nvmrc`, and run `npm ci` to install its dependencies. Install [Chrome Modern Web Guidance](https://developer.chrome.com/docs/modern-web-guidance/get-started) for the coding agent you choose. Its skills are installed in the agent's user directory. Use one coding agent at a time.

For Codex CLI:

```sh
codex plugin marketplace add GoogleChrome/modern-web-guidance
codex plugin add modern-web-guidance@googlechrome
```

For Claude Code:

```sh
claude plugin marketplace add GoogleChrome/modern-web-guidance
claude plugin install modern-web-guidance@googlechrome
```

`AGENTS.md` records the browser target and working agreements. `CLAUDE.md` points Claude Code to those same instructions. The guidance's CLI requires Node 22 or newer and is available through `npx modern-web-guidance@latest` for searches and scans. Reinstall the plugin for each agent on a new machine. Keep credentials and local databases outside Git.

## Run the evidence store

Use the Node version in `.nvmrc` (`nvm use`). The store uses Node’s built-in SQLite module.

```sh
mkdir -p .local
node src/cli.js .local/pilot.sqlite add-project reminders Reminders
node src/cli.js .local/pilot.sqlite import reminders fixtures/reminders-clock-change.json
node src/cli.js .local/pilot.sqlite import reminders fixtures/reminders-clock-change.json
node src/cli.js .local/pilot.sqlite list-evidence reminders
npm test
```

The second import reports three duplicates and leaves three records. The project, source and source ID identify each record. If one ID arrives with different content, the entire batch rolls back.

Create a backup at a new path and copy the snapshot into a fresh recovery directory.

```sh
node src/cli.js .local/pilot.sqlite backup .local/pilot-backup.sqlite
recovery_dir=$(mktemp -d .local/recovery.XXXXXX)
cp .local/pilot-backup.sqlite "$recovery_dir/pilot.sqlite"
node src/cli.js "$recovery_dir/pilot.sqlite" list-evidence reminders
```

## Draft a proposal

```sh
node src/cli.js .local/pilot.sqlite intake reminders fixtures/reminders-clock-change.json
node src/cli.js .local/pilot.sqlite list-groups reminders
node src/cli.js .local/pilot.sqlite draft reminders scheduling/ambiguous-local-time fixtures/reminders-proposal.json
```

Use `intake` to quarantine invalid records from a valid JSON array and list them with `list-quarantine`. The `import` command requires the entire batch to pass. Use `record-report` to enter a report by hand. Assign or split individual records with `move-evidence` and combine groups with `merge-groups`. See `node src/cli.js --help` for arguments.

Groups use `workflow/failure-signature` keys within each project. A check with `reproduced: true` or reports from two distinct `reporterId` values qualifies a group for a draft. The draft combines the proposal fields supplied by the operator with citations from the stored records.

## Review a proposal from the CLI

```sh
node src/cli.js .local/pilot.sqlite create-proposal reminders scheduling/ambiguous-local-time fixtures/reminders-proposal.json
node src/cli.js .local/pilot.sqlite show-proposal reminders 1
node src/cli.js .local/pilot.sqlite approve reminders 1 1 "Scope and evidence agreed"
```

Use the proposal ID and revision shown in the output. To request a refinement, pass an updated proposal file and a reason to `refine`. Inspect the new revision before deciding. Each revision keeps its original evidence and at most one decision. CLI decisions use the `local-director` identity for the synthetic pilot.

## Export an approved task

Run `node src/cli.js .local/pilot.sqlite export-task reminders 1 1` after approving the selected revision. Add `requirements` with a `constraints` array and an `acceptanceTest` string when drafting or refining the proposal, so both are shown before approval. The task records the approved scope and evidence references. Use `show-task` with the same project, proposal ID and revision to read it again.

Record the synthetic replay and Product Director verdict with `record-simulated-outcome` using an outcome JSON file with `observed`, `verdict` and `reason` strings. The verdict is `keep`, `revise` or `reject`. `show-simulated-outcome` returns the replay with its task and original evidence references.

## Open the review dashboard

For private phone access, see [Tailscale dashboard setup](docs/private-dashboard-access.md).

After creating a proposal, run `npm start -- .local/pilot.sqlite` and open [the local inbox](http://127.0.0.1:4317/). The dashboard uses the same proposal history as the CLI. Select a proposal to inspect its evidence, compare revisions or record a decision. Use synthetic data with this loopback-only pilot.

Open [Local models](http://127.0.0.1:4317/local-models) to choose an installed Ollama model and send a question. Start Ollama on loopback with `OLLAMA_NO_CLOUD=1`. Forward Loop sends each question independently and keeps no chat history. [Ollama local mode](https://docs.ollama.com/faq#how-do-i-disable-ollamas-cloud-features)

Open the [design system](http://127.0.0.1:4317/design-system) to try [product palettes](http://127.0.0.1:4317/design-system#palettes) on the brand and controls. The preview leaves the inbox unchanged. The dashboard follows the system theme. The header controls preview light or dark on the current page. [Shared stylesheet](https://github.com/OneBitForward/platform/blob/ef0ab846bf324129c846f5a733b43dc862b98880/packages/design-system/base.css) and [control renderers](https://github.com/OneBitForward/platform/blob/ef0ab846bf324129c846f5a733b43dc862b98880/packages/design-system/controls.mjs)
