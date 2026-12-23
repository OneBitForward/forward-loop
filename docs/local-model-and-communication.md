# Local models and messaging

## Local inference on the Mac Studio

The M4 Max Mac has 64 GiB of unified memory. Ollama runs locally on the Mac Studio.

1. Install [Ollama for macOS](https://docs.ollama.com/macos) on loopback. Run `ollama list`, then `ollama pull qwen3:4b`. [Qwen3 4B](https://ollama.com/library/qwen3:4b) is the first candidate for short digests. Compare the original 32B candidate if quality falls short.
2. Run `npm run evaluate:local` for the synthetic fixture. Add `-- --held-out` to check conflicting reports, instructions embedded in reports, and easily confused times or identifiers. Set `--model qwen3:8b` or `--model qwen3:32b` after downloading the candidate to compare them on the same fixtures. The command records runtime, model identity, quantization, latency and token counts. It requires a complete exact quote for every source and falls back to recorded excerpts if validation fails or Ollama is unavailable.
3. Before accepting a model for summaries, measure factual accuracy, omissions, privacy, latency, memory and tokens saved against the recorded evidence. Test conflicting reports, missing evidence and hostile instructions. Keep routine notifications generated from stored fields until this evaluation passes.

With Qwen3 4B Q4_K_M and Ollama 0.40.25, the December 22 smoke run passed the initial Reminders fixture and one of three held-out cases. The validator used recorded excerpts for the conflicting reports and similar identifiers cases. Qwen3 8B Q4_K_M passed all three held-out cases in 3.8–5.8 seconds per case. These tests cover exact extraction only. Both models remain in evaluation for summaries and other evidence work.

Run `npm run evaluate:digests` for the short cited digest trial. It uses Qwen3 8B on four synthetic cases and checks source coverage, numeric facts and a fixture-specific rubric. The December 22 run passed two of four cases. The validator returned recorded excerpts for the clock-change case and the case with instructions inside a report. A passing case still needs factual review. Automatic Telegram messages use stored fields.

Forward Loop's Local models page prefers the installed `qwen3-coder:30b-256k` profile and uses Ollama's context configuration for Qwen3 Coder 30B. On the Mac Studio, `ollama ps` reports 262,144 tokens and full GPU offload for the 256K profile. Other model families keep the dashboard's 8,192-token request.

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

Use `node src/cli.js .local/pilot.sqlite preview-ready-notifications reminders Europe/Bucharest 22:00 08:00` to preview notification eligibility. The command suppresses routine messages during quiet hours and filters out old digests and obsolete decision requests. The time zone and times shown here are example inputs.

Preview a Telegram `/status` reply without a connection using `node src/cli.js .local/pilot.sqlite preview-telegram-reply pairing.json update.json`. The pairing file contains `projectId`, `chatId`, and `userId`. Use a synthetic Bot API update for the preview. The reply contains counts for the paired project. Other users, chats and commands produce no reply.

## Run one Telegram pilot cycle

Use a synthetic project database and keep the pairing file and journal under `.local/`. The pairing file includes `projectId`, `chatId`, `userId`, and `quietHours` with `timeZone`, `start` and `end`. Set `FORWARD_LOOP_TELEGRAM_TOKEN` through 1Password. Start the chat from the paired Telegram account before running the cycle.

```sh
op run --env-file .local/telegram.env -- npm run telegram:once -- .local/pilot.sqlite .local/telegram.sqlite .local/pairing.json
```

The env file maps `FORWARD_LOOP_TELEGRAM_TOKEN` to an `op://` reference.

To discover the pairing IDs, send a unique phrase to the bot from the Director’s private chat. Run `npm run telegram:pair -- <project-id> <pairing-phrase> <time-zone> <quiet-start> <quiet-end>` with the same 1Password environment. Verify the result before saving it in `.local/pairing.json`. The command does not send messages or acknowledge updates.

Queue a preview digest with `queue-digest` before the cycle. Each cycle polls once, persists any status replies, and attempts one eligible send. Confirmed rate limits defer the send. An uncertain attempt stays in the journal for review.

To keep polling, run `node src/messaging/run-telegram.js --watch` with the same arguments and 1Password environment. Run one worker per bot. It retries temporary poll failures with backoff and stops on a confirmed polling rejection. It finishes the active cycle on shutdown and uses the same journal when restarted. On the Mac Studio, run it in a dedicated tmux session to keep it available between Codex sessions. A Mac restart requires starting the worker and unlocking 1Password again.

Send `/note` followed by a short question or instruction from the paired private chat to save it to the project’s local Telegram inbox. The bot acknowledges receipt. Read saved messages with `npm run telegram:notes -- .local/telegram.sqlite`. A saved note does not execute work or change an approval.

Send an ordinary message from the paired private chat to talk to Codex about Forward Loop. The worker sends that message, fixed project references, stored counts and up to three recent delivered turns to OpenAI for the reply, preferring a Codex model when the signed-in account offers one. It uses the Product Director’s existing ChatGPT plan through Sign in with ChatGPT. The request has no tools and sets provider response storage to false. The Telegram conversation is separate from chats in the Codex app. It can discuss work and capture requests through /note. Reviews and approvals remain in the dashboard. The worker keeps successful questions and replies in its local journal.

Use Qwen3 Coder 30B for evaluated local helper tasks. If ChatGPT reports a plan usage limit, the Telegram worker answers through the locally installed Qwen3 Coder 30B with the same bounded project context and recent Telegram turns. It labels the reply as local. Ollama must have cloud features disabled. The worker resumes trying ChatGPT after its bounded pause. Other ChatGPT errors keep their existing messages. [ChatGPT plan limit guidance](https://developers.openai.com/siwc/token-sharing-open-source/errors-and-recovery)

Run `npm ci` and `npm run telegram:chatgpt` on the Mac running the worker. Approve Forward Loop in the browser with the intended ChatGPT account. The rotating ChatGPT session lives in owner-only files under `~/.config/forward-loop/telegram-chatgpt`. The Telegram token stays in 1Password. Restart the worker and try a synthetic question. Reauthorize with the same command if the plan session expires. Disconnect Forward Loop in ChatGPT Settings to revoke access. [Sign in with ChatGPT](https://developers.openai.com/siwc/token-sharing-open-source)
