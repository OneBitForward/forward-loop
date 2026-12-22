export function findTelegramPairing(updates, challenge) {
  if (typeof challenge !== 'string' || challenge.length < 8 || challenge.trim() !== challenge) {
    throw new Error('Use an exact pairing phrase of at least eight characters');
  }
  const matches = new Map();
  for (const { message } of updates) {
    const chatId = message?.chat?.id;
    const userId = message?.from?.id;
    if (message?.text !== challenge || message.chat?.type !== 'private' || message.from?.is_bot !== false
      || !Number.isSafeInteger(chatId) || chatId <= 0 || !Number.isSafeInteger(userId) || userId <= 0) continue;
    matches.set(`${chatId}/${userId}`, { chatId, userId });
  }
  if (matches.size !== 1) throw new Error('Expected exactly one private Telegram chat with the pairing phrase');
  return matches.values().next().value;
}
