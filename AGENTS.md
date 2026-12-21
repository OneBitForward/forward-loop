# Working on Forward Loop

The human Product Director approves scope and reviews outcomes. Codex is the current coding agent. Start with the [pilot walkthrough](README.md) for the deliverable and acceptance criteria. Build the first milestone with synthetic local inputs. Keep real credentials, production data and local databases outside Git.

This repository owns harness implementation. The platform monorepo owns product code and the shared design system.

Develop on a feature branch and open a PR against `main`. Have a separate agent review the diff, address actionable findings, and verify checks before merging under the repository’s branch rules. Once the PR is ready, merge it and continue from the updated `main`.

Use lower-cost agents for well-scoped work when delegation saves tokens without sacrificing quality. If a rate limit blocks active work, wait until the limit resets, then resume from the last completed step.

Capture durable instructions and decisions from the Product Director when they are given. Update this file for working agreements and the relevant plan, specification or backlog for product decisions. When a correction exposes a recurring failure, record the rule that prevents it and add a regression check when the behavior can be tested. Replace superseded guidance and leave private details and conversation transcripts out of Git.
