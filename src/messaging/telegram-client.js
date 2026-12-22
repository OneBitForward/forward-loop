const api = 'https://api.telegram.org';

export class TelegramError extends Error {
  constructor(kind, retryAfterSeconds) {
    super(`Telegram request failed (${kind})`);
    this.name = 'TelegramError';
    this.kind = kind;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export function telegramClient(token, fetcher = fetch) {
  if (typeof token !== 'string' || !/^\d+:[A-Za-z0-9_-]+$/.test(token)) {
    throw new Error('A valid Telegram bot token is required');
  }

  async function request(method, body, timeout) {
    let response;
    try {
      response = await fetcher(`${api}/bot${token}/${method}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        redirect: 'error',
        signal: AbortSignal.timeout(timeout),
      });
    } catch {
      // The provider may have accepted the send before the connection failed.
      // Never retain an exception that may include the URL and bot token.
      throw new TelegramError('uncertain');
    }
    const payload = await response.json().catch(() => null);
    if (payload?.ok === false && payload.error_code === response.status
      && response.status >= 400 && response.status < 500) {
      if (response.status !== 429) throw new TelegramError('rejected');
      const delay = payload.parameters?.retry_after;
      throw new TelegramError('rate-limited', Number.isSafeInteger(delay) && delay > 0 ? delay : undefined);
    }
    if (!response.ok || payload?.ok !== true) throw new TelegramError('uncertain');
    return payload.result;
  }

  return {
    async poll(offset, limit) {
      if (offset !== null && (!Number.isSafeInteger(offset) || offset < 0)) throw new Error('Invalid Telegram update offset');
      const body = { timeout: 15, allowed_updates: ['message'] };
      if (offset !== null) body.offset = offset;
      if (limit !== undefined) body.limit = limit;
      const updates = await request('getUpdates', body, 20_000);
      if (!Array.isArray(updates) || updates.some(update => !Number.isSafeInteger(update?.update_id) || update.update_id < (offset ?? 0))) {
        throw new TelegramError('uncertain');
      }
      return updates;
    },

    async sendText(chatId, text) {
      if (!Number.isSafeInteger(chatId) || chatId <= 0) throw new Error('A private Telegram chat ID is required');
      if (typeof text !== 'string' || !text.trim() || Array.from(text).length > 4096) {
        throw new Error('Telegram text must contain 1 to 4096 characters');
      }
      const message = await request('sendMessage', {
        chat_id: chatId, text, allow_paid_broadcast: false, link_preview_options: { is_disabled: true },
      }, 10_000);
      if (!Number.isSafeInteger(message?.message_id) || message.message_id <= 0) throw new TelegramError('uncertain');
      return message.message_id;
    },
  };
}
