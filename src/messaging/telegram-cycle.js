import { duringQuietHours, readyNotifications } from './notification-policy.js';
import { TelegramError } from './telegram-client.js';
import { telegramProjectReply, telegramQuestion } from './telegram-status.js';

export async function telegramCycle({ store, journal, client, pairing, quietHours, answerQuestion, now = () => new Date() }) {
  // Validate both the project and quiet-hours settings before contacting the provider.
  const projectId = pairing.projectId;
  store.projectReviewStatus(projectId);
  duringQuietHours(quietHours, now());

  const offset = journal.offset();
  // Process one update per poll when using the model, so several questions cannot block a batch.
  const updates = await client.poll(offset, answerQuestion ? 1 : undefined);
  const replies = new Map();
  if (answerQuestion) {
    for (const update of updates) {
      const question = telegramQuestion(pairing, update);
      if (!question || replies.has(update.update_id) || journal.hasHandled(update.update_id)) continue;
      const result = question.length <= 2000 && !question.includes('\0')
        ? await answerQuestion({ question, status: store.projectReviewStatus(projectId), history: journal.recentAnswers() })
        : { text: 'Send a question of up to 2,000 characters.' };
      replies.set(update.update_id, {
        chatId: pairing.chatId, text: result.text,
        ...(result.answer ? { question, answer: result.answer } : {}),
      });
    }
  }
  const preparedAt = now();
  journal.recordBatch(offset, updates, update =>
    replies.get(update.update_id) ?? telegramProjectReply(store, pairing, update), preparedAt.getTime());

  for (const notification of readyNotifications(store, projectId, quietHours, preparedAt)) {
    journal.enqueueNotification(notification.id, pairing.chatId, notification.message, preparedAt.getTime());
  }

  const delivery = journal.claim(preparedAt.getTime());
  if (!delivery) return { received: updates.length, delivery: 'none' };

  if (delivery.key.startsWith('notification/')) {
    const checkedAt = now();
    if (duringQuietHours(quietHours, checkedAt)) {
      journal.defer(delivery.key, checkedAt.getTime() + 60_000);
      return { received: updates.length, delivery: 'quiet-hours' };
    }
    const ready = readyNotifications(store, projectId, quietHours, checkedAt);
    if (!ready.some(notification => `notification/${notification.id}` === delivery.key)) {
      journal.markRejected(delivery.key);
      return { received: updates.length, delivery: 'expired' };
    }
  }

  try {
    const messageId = await client.sendText(delivery.chatId, delivery.text);
    journal.markSent(delivery.key, messageId);
    return { received: updates.length, delivery: 'sent' };
  } catch (error) {
    if (!(error instanceof TelegramError)) throw error;
    if (error.kind === 'rate-limited') {
      journal.defer(delivery.key, now().getTime() + (error.retryAfterSeconds ?? 60) * 1000);
    }
    if (error.kind === 'rejected') journal.markRejected(delivery.key);
    return {
      received: updates.length, delivery: error.kind,
      ...(error.kind === 'rate-limited' ? { retryAfterSeconds: error.retryAfterSeconds } : {}),
    };
  }
}
