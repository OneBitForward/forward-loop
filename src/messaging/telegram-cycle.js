import { duringQuietHours, readyNotifications } from './notification-policy.js';
import { TelegramError } from './telegram-client.js';
import { telegramProjectReply } from './telegram-status.js';

export async function telegramCycle({ store, journal, client, pairing, quietHours, now = () => new Date() }) {
  // Validate both the project and quiet-hours settings before contacting the provider.
  const projectId = pairing.projectId;
  store.projectReviewStatus(projectId);
  duringQuietHours(quietHours, now());

  const offset = journal.offset();
  const updates = await client.poll(offset);
  const preparedAt = now();
  journal.recordBatch(offset, updates, update => telegramProjectReply(store, pairing, update), preparedAt.getTime());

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
