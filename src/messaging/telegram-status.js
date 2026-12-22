function validId(value) {
  return Number.isSafeInteger(value) && value > 0;
}

// A pairing binds one Telegram private chat and user to one local project.
function pairedText(pairing, update) {
  const { chatId, userId, projectId } = pairing;
  if (!validId(chatId) || !validId(userId) || typeof projectId !== 'string' || !projectId) {
    throw new Error('Telegram pairing requires positive chat and user IDs and a project ID');
  }
  const message = update?.message;
  if (!Number.isSafeInteger(update?.update_id) || update.update_id < 0) return null;
  if (message?.chat?.type !== 'private' || message.chat.id !== chatId
    || message.from?.id !== userId || message.from.is_bot !== false) return null;
  return typeof message.text === 'string' ? message.text.trim() : null;
}

export function telegramQuestion(pairing, update) {
  const text = pairedText(pairing, update);
  return text && !text.startsWith('/') ? text : null;
}

export function telegramStatusReply(store, pairing, update) {
  if (pairedText(pairing, update) !== '/status') return null;
  const { projectId, chatId } = pairing;
  const status = store.projectReviewStatus(projectId);
  return {
    updateId: update.update_id,
    chatId,
    text: `${status.projectName} · Review status\nAwaiting review: ${status.pending}\nDecided: ${status.decided}`,
  };
}

export function telegramProjectReply(store, pairing, update) {
  const text = pairedText(pairing, update);
  if (text === '/status') return telegramStatusReply(store, pairing, update);
  if (text !== '/note' && !text?.startsWith('/note ')) return null;

  const note = text.slice('/note'.length).trim();
  const reply = { updateId: update.update_id, chatId: pairing.chatId };
  if (!note || note.length > 2000 || note.includes('\0')) {
    return { ...reply, text: 'Send /note followed by a project question or instruction of up to 2,000 characters.' };
  }
  const { projectName } = store.projectReviewStatus(pairing.projectId);
  return { ...reply, note, text: `Saved to Forward Loop for ${projectName}.` };
}
