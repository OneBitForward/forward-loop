# Local models and messaging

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

## Queue a local preview

With a synthetic project and pending proposal, queue a digest and a decision request. Substitute the current proposal ID and revision.

```sh
node src/cli.js .local/pilot.sqlite queue-digest reminders
node src/cli.js .local/pilot.sqlite queue-decision-blocker reminders 1 1
node src/cli.js .local/pilot.sqlite list-notifications reminders
```

The digest is a snapshot for the current UTC day. Decision requests are keyed by proposal and revision. The commands persist previews locally.

## Telegram pilot

1. Use the [free Telegram Bot API](https://core.telegram.org/bots/faq#broadcasting-to-users) for one direct chat. The Product Director starts the chat. Store the bot token in 1Password and allowlist the Director’s user ID and private chat ID. Keep paid broadcasts disabled.
2. Run long polling from the Mac. Render a synthetic digest from stored fields and handle a read-only status request. Keep approvals and proposal edits in the authenticated dashboard. Recheck that a queued decision request is current before delivering it.
3. Persist outbound events and deduplicate inbound updates by provider ID. Commit the handling result before advancing the poll offset. Honor retry delays and mark uncertain sends for review before retrying them. Test restart, duplicate updates and unauthorized senders. [Bot API reference](https://core.telegram.org/bots/api#getupdates).

Preview a Telegram `/status` reply without a connection using `node src/cli.js .local/pilot.sqlite preview-telegram-reply pairing.json update.json`. The pairing file contains `projectId`, `chatId`, and `userId`. Use a synthetic Bot API update for the preview. The reply contains counts for the paired project. Other users, chats and commands produce no reply.
