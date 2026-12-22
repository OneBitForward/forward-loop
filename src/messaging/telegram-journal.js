import { DatabaseSync } from 'node:sqlite';

export class TelegramJournal {
  #database;
  #chatId;

  constructor(path, { botId, chatId, userId, projectId }) {
    if (typeof botId !== 'string' || !/^\d+$/.test(botId) || !Number.isSafeInteger(chatId) || chatId <= 0
      || !Number.isSafeInteger(userId) || userId <= 0 || !projectId) {
      throw new Error('Telegram journal requires a bot and a complete pairing');
    }
    const pairing = JSON.stringify([botId, chatId, userId, projectId]);
    this.#chatId = chatId;
    this.#database = new DatabaseSync(path, { timeout: 5000 });
    try {
      this.#database.exec(`
        CREATE TABLE IF NOT EXISTS telegram_cursor (
          id INTEGER PRIMARY KEY CHECK (id = 1),
          next_offset INTEGER,
          pairing TEXT NOT NULL
        ) STRICT;

        CREATE TABLE IF NOT EXISTS telegram_updates (
          id INTEGER PRIMARY KEY
        ) STRICT;

        CREATE TABLE IF NOT EXISTS telegram_notes (
          update_id INTEGER PRIMARY KEY REFERENCES telegram_updates(id),
          note TEXT NOT NULL,
          received_at INTEGER NOT NULL
        ) STRICT;

        CREATE TABLE IF NOT EXISTS telegram_answers (
          update_id INTEGER PRIMARY KEY REFERENCES telegram_updates(id),
          question TEXT NOT NULL,
          answer TEXT NOT NULL
        ) STRICT;

        CREATE TABLE IF NOT EXISTS telegram_deliveries (
          key TEXT PRIMARY KEY NOT NULL,
          chat_id INTEGER NOT NULL,
          message TEXT NOT NULL,
          state TEXT NOT NULL CHECK (state IN ('pending', 'uncertain', 'sent', 'rejected')),
          ready_at INTEGER NOT NULL,
          provider_id INTEGER
        ) STRICT;
      `);
      this.#database.prepare('INSERT OR IGNORE INTO telegram_cursor (id, pairing) VALUES (1, ?)').run(pairing);
      if (this.#database.prepare('SELECT pairing FROM telegram_cursor WHERE id = 1').get().pairing !== pairing) {
        throw new Error('Telegram journal belongs to a different bot or pairing');
      }
    } catch (error) {
      this.#database.close();
      throw error;
    }
  }

  close() {
    this.#database.close();
  }

  offset() {
    return this.#database.prepare('SELECT next_offset FROM telegram_cursor WHERE id = 1').get().next_offset;
  }

  hasHandled(updateId) {
    return Boolean(this.#database.prepare('SELECT 1 FROM telegram_updates WHERE id = ?').get(updateId));
  }

  recentAnswers() {
    return this.#database.prepare(`
      SELECT a.question, a.answer FROM telegram_answers a
      JOIN telegram_deliveries d ON d.key = 'reply/' || a.update_id
      WHERE d.state = 'sent' ORDER BY d.rowid DESC LIMIT 3
    `).all().reverse();
  }

  #transaction(operation) {
    this.#database.exec('BEGIN IMMEDIATE');
    try {
      const result = operation();
      this.#database.exec('COMMIT');
      return result;
    } catch (error) {
      this.#database.exec('ROLLBACK');
      throw error;
    }
  }

  #enqueue(key, chatId, text, readyAt) {
    if (chatId !== this.#chatId) throw new Error('Telegram delivery must target the paired chat');
    return this.#database.prepare(`
      INSERT INTO telegram_deliveries (key, chat_id, message, state, ready_at)
      VALUES (?, ?, ?, 'pending', ?) ON CONFLICT (key) DO NOTHING
    `).run(key, chatId, text, readyAt).changes === 1;
  }

  recordBatch(requestedOffset, updates, replyFor, now = Date.now()) {
    return this.#transaction(() => {
      if (this.offset() !== requestedOffset) throw new Error('Telegram polling offset changed');
      let nextOffset = null;
      for (const update of updates) {
        const id = update.update_id;
        if (!Number.isSafeInteger(id) || id < (requestedOffset ?? 0) || id === Number.MAX_SAFE_INTEGER) {
          throw new Error('Invalid Telegram update ID');
        }
        nextOffset = Math.max(nextOffset ?? 0, id + 1);
        const insert = this.#database.prepare('INSERT OR IGNORE INTO telegram_updates (id) VALUES (?)').run(id);
        if (!insert.changes) continue;
        const reply = replyFor(update);
        if (reply) {
          this.#enqueue(`reply/${id}`, reply.chatId, reply.text, now);
          if (reply.question && reply.answer) {
            this.#database.prepare('INSERT INTO telegram_answers (update_id, question, answer) VALUES (?, ?, ?)')
              .run(id, reply.question, reply.answer);
          }
          if (reply.note) {
            this.#database.prepare('INSERT INTO telegram_notes (update_id, note, received_at) VALUES (?, ?, ?)')
              .run(id, reply.note, now);
          }
        }
      }
      this.#database.prepare('UPDATE telegram_cursor SET next_offset = ? WHERE id = 1').run(nextOffset);
      return nextOffset;
    });
  }

  enqueueNotification(id, chatId, text, now = Date.now()) {
    if (!Number.isSafeInteger(id) || id < 1) throw new Error('Invalid notification ID');
    return this.#enqueue(`notification/${id}`, chatId, text, now);
  }

  claim(now = Date.now()) {
    // Persist uncertainty before making any network request. A restart cannot resend it.
    return this.#database.prepare(`
      UPDATE telegram_deliveries SET state = 'uncertain'
      WHERE key = (
        SELECT key FROM telegram_deliveries
        WHERE state = 'pending' AND ready_at <= ? ORDER BY ready_at, rowid LIMIT 1
      )
      RETURNING key, chat_id AS chatId, message AS text
    `).get(now) ?? null;
  }

  markSent(key, messageId) {
    if (!Number.isSafeInteger(messageId) || messageId < 1) throw new Error('Invalid Telegram message ID');
    return this.#finish(key, 'sent', messageId);
  }

  markRejected(key) {
    return this.#finish(key, 'rejected', null);
  }

  #finish(key, state, messageId) {
    return this.#database.prepare(`
      UPDATE telegram_deliveries SET state = ?, provider_id = ? WHERE key = ? AND state = 'uncertain'
    `).run(state, messageId, key).changes === 1;
  }

  defer(key, readyAt) {
    if (!Number.isSafeInteger(readyAt) || readyAt < 0) throw new Error('Invalid Telegram retry time');
    return this.#database.prepare(`
      UPDATE telegram_deliveries SET state = 'pending', ready_at = ?
      WHERE key = ? AND state = 'uncertain'
    `).run(readyAt, key).changes === 1;
  }
}

export function listTelegramNotes(path) {
  const database = new DatabaseSync(path, { readOnly: true, timeout: 5000 });
  try {
    const [, , , projectId] = JSON.parse(database.prepare('SELECT pairing FROM telegram_cursor WHERE id = 1').get().pairing);
    if (!database.prepare("SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = 'telegram_notes'").get()) {
      return { projectId, notes: [] };
    }
    const notes = database.prepare(`
      SELECT update_id AS updateId, note, received_at AS receivedAt
      FROM telegram_notes ORDER BY received_at, update_id
    `).all();
    return { projectId, notes: notes.map(note => ({ ...note })) };
  } finally {
    database.close();
  }
}
