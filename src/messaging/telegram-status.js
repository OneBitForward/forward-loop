function validId(value) {
  return Number.isSafeInteger(value) && value > 0;
}

// A pairing binds one Telegram private chat and user to one local project.
export function telegramStatusReply(store, pairing, update) {
  const { chatId, userId, projectId } = pairing;
  if (!validId(chatId) || !validId(userId) || typeof projectId !== 'string' || !projectId) {
    throw new Error('Telegram pairing requires positive chat and user IDs and a project ID');
  }
  const message = update?.message;
  if (!Number.isSafeInteger(update?.update_id) || update.update_id < 0) return null;
  if (message?.chat?.type !== 'private' || message.chat.id !== chatId
    || message.from?.id !== userId || message.from.is_bot !== false) return null;
  if (typeof message.text !== 'string' || message.text.trim() !== '/status') return null;

  const status = store.projectReviewStatus(projectId);
  return {
    updateId: update.update_id,
    chatId,
    text: `${status.projectName} · Review status\nAwaiting review: ${status.pending}\nDecided: ${status.decided}`,
  };
}
