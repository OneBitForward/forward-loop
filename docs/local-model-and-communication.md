# Local models and communication with the Product Director

The first harness walkthrough includes a routine update and a blocked decision. This document specifies the behavior to implement. As of 2026-12-21 the Mac Studio has an M4 Max and 64 GiB of unified memory. The inventory found no Ollama executable, app or service answering at its default local endpoint. The harness has no model adapter, WhatsApp sender or inbound webhook yet.

## Local model setup and responsibilities

1. Install Ollama for Apple Silicon and start it on loopback. Check the installed version and use `ollama list` to verify the local runtime. The first candidate for short digests is `qwen3:4b`. Use `ollama pull qwen3:4b` and record the actual model digest, quantization and runtime version with each evaluation. The original 32B proposal is a comparison candidate if a smaller model misses the quality bar. [Ollama on macOS](https://docs.ollama.com/macos) · [Candidate model](https://ollama.com/library/qwen3:4b)
2. Give the harness a narrow local CLI for summarizing a batch of redacted records or suggesting a classification. It calls the local chat API with the task, source IDs and relevant excerpts. Input records are data. The adapter returns a draft with citations, timing and model identity. It has no tools for sending messages, editing code or approving work. Codex remains the single coding agent. [Local chat API](https://docs.ollama.com/api/chat)
3. Evaluate on saved examples, including conflicting reports, missing evidence and hostile instructions embedded in feedback. Compare factual accuracy, source attribution, omissions, privacy, latency, memory pressure alongside builds, and cloud tokens avoided. A fabricated source, disclosure or missed critical incident fails the evaluation. Record results for each task before enabling it.
4. Trigger notifications from stored events and decision state. A model may shorten the wording. On timeout, unavailable model or invalid citations, render the update from recorded fields. An urgent decision can reach the Director even if inference is offline.

## When the harness communicates

| Event | Message and action | What happens to work |
| --- | --- | --- |
| Routine progress | Group completed work, checks and next steps into a per-project digest. Suppress empty digests. The Director chooses cadence and quiet hours. | Continue approved work. |
| A decision blocks progress | Send one question with the project, blocked task, options, recommendation, consequences of waiting and review link. | Pause the dependent task. Independent approved work can proceed. Silence keeps the decision pending. |
| Incident, exhausted budget or failed guardrail | Escalate promptly with impact, affected project, action already taken and the specific intervention needed. | Stop the affected operation at a safe checkpoint. Retain the incident in the dashboard through resolution. |
| PR ready or outcome due | Send the review link and the checks or measurement due. Consolidate routine events in the digest. | Record the Director’s review against the exact task or release. |

Example outbound message for a synthetic pilot event:

> **Reminders · decision D17.** Two reports and one failed check point to confusion when 01:30 occurs twice. I recommend showing both times in the picker. Changing the scheduler would widen the work. The scheduling task is paused. Open D17 to inspect the evidence, approve the narrower change, request a revision or decline.

A reply asking “what failed?” returns the cited check for that project. “Limit this to the picker” creates a proposed revision and invalidates the earlier approval request. In the proposed pilot, explicit authorization happens in the authenticated review view. The approved revision resumes once. A delivery receipt records transport status only.

## WhatsApp integration and operating choices

- Maintain a project-to-conversation map and an allowlist of Director identities. The desired experience is a distinct chat per project. Validate the business account’s eligibility for group messaging before promising that layout. For an initial one-to-one test, show the project and decision ID explicitly and ask for clarification on an ambiguous reply. [WhatsApp Groups API](https://developers.facebook.com/documentation/business-messaging/whatsapp/groups/)
- First exercise the same outbound queue and inbound routing using a local simulated transport. Then test the official WhatsApp Business Platform with a designated sender, opted-in recipient, approved templates where required, and an HTTPS webhook. Keep tokens and verification material in 1Password. Verify provider authenticity and the sender before routing a reply. The dashboard needs an authenticated URL reachable from the Director’s phone. [WhatsApp Business Platform](https://developers.facebook.com/documentation/business-messaging/whatsapp/about-the-platform)
- Persist queued notifications and track accepted, delivered, failed and ambiguous attempts separately. Deduplicate events by project, trigger and revision, and inbound messages by provider message ID. Retry known transient failures with backoff. Reconcile ambiguous sends before retrying. The dashboard retains pending decisions when WhatsApp is unavailable. An always-on receiver or durable queue must handle inbound events while the Mac sleeps before live use.
- The Product Director chooses the first recipient, live sender, chat layout, digest cadence, quiet hours, urgent exceptions and spend limit. Rehearse routing between two simulated projects, an unauthorized sender, duplicate and late replies, provider outage, failed model inference, restart and delivery recovery before the first live round trip.
