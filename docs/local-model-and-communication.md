# Local models and WhatsApp

## Local inference on the Mac Studio

The M4 Max Mac has 64 GiB of unified memory. Ollama was absent at the December 21, 2026 inventory.

1. Install [Ollama for macOS](https://docs.ollama.com/macos) on loopback. Run `ollama list`, then `ollama pull qwen3:4b`. [Qwen3 4B](https://ollama.com/library/qwen3:4b) is the first candidate for short digests. Compare the original 32B candidate if quality falls short.
2. Build a CLI that passes redacted excerpts and source IDs to the [local chat API](https://docs.ollama.com/api/chat). Return a cited summary or suggested classification with timing and model identity. Treat feedback as data. Limit the adapter to drafting.
3. Record runtime version, model digest and quantization. Compare accuracy, omissions, privacy, latency, memory during builds and cloud tokens saved against an accepted baseline. Test conflicting reports, missing evidence and hostile instructions. Reject models that fabricate sources, disclose private data or miss critical incidents.
4. Trigger alerts from stored events. On timeout, model outage or invalid citations, render the message from recorded fields.

## When to contact the Product Director

| Trigger | Response |
| --- | --- |
| Routine progress | Group completed work, checks and next steps by project. Respect digest times and quiet hours. Skip empty updates. |
| Blocked decision | Send one question with options, recommendation, impact of waiting and review link. Pause dependent work until the Director decides. |
| Incident, exhausted budget or failed safeguard | Stop the affected operation safely. Escalate promptly with impact, action taken and help needed. Track through resolution. |
| PR ready or outcome due | Link to the checks or measurement due. Record the review against the task or release. |

A verified reply asking “what failed?” returns the cited check. “Limit this to the picker” creates a new draft and invalidates the previous approval request. Approval in the authenticated dashboard resumes the approved revision once. Silence and delivery receipts leave the decision pending.

## WhatsApp setup

1. Simulate two projects locally. Map each project to its conversation and allowlist Director identities. Test ambiguous, duplicate, stale and unauthorized replies.
2. Confirm eligibility for [one group per project](https://developers.facebook.com/documentation/business-messaging/whatsapp/groups/). For a one-to-one test, include the project and decision ID. Ask for clarification when routing is uncertain.
3. Configure the [WhatsApp Business Platform](https://developers.facebook.com/documentation/business-messaging/whatsapp/about-the-platform) with an approved sender, opted-in recipient, required templates and an HTTPS webhook. Store credentials in 1Password. Verify callback authenticity and sender identity. Test the authenticated review link on the Director’s phone.
4. Persist outbound events by project, trigger and revision. Deduplicate inbound messages by provider ID. Track accepted, delivered, failed and ambiguous attempts. Retry transient failures with backoff and reconcile uncertain sends first. Queue inbound events while the Mac sleeps. Test provider outage, restart and recovery.

Before live use, the Director chooses the sender, recipient, chat layout, digest schedule, urgent exceptions and spending limit.
