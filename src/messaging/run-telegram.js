import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { EvidenceStore } from '../evidence-store.js';
import { telegramClient } from './telegram-client.js';
import { telegramCycle } from './telegram-cycle.js';
import { TelegramJournal } from './telegram-journal.js';
import { createTelegramAnswer } from './telegram-answers.js';
import { watchTelegram } from './telegram-worker.js';

async function main(args) {
  const watch = args[0] === '--watch';
  if (watch) args = args.slice(1);
  const [pilotDb, journalDb, configPath] = args;
  if (args.length !== 3 || resolve(pilotDb) === resolve(journalDb)) {
    throw new Error('Usage: npm run telegram:once -- <pilot-db> <journal-db> <pairing.json>');
  }
  const token = process.env.FORWARD_LOOP_TELEGRAM_TOKEN;
  const client = telegramClient(token);
  const { projectId, chatId, userId, quietHours } = JSON.parse(await readFile(configPath, 'utf8'));
  const pairing = { projectId, chatId, userId, botId: token.split(':')[0] };
  const store = new EvidenceStore(pilotDb);
  try {
    const journal = new TelegramJournal(journalDb, pairing);
    try {
      const answerQuestion = createTelegramAnswer();
      const cycle = () => telegramCycle({ store, journal, client, pairing, quietHours, answerQuestion });
      const report = result => console.log(JSON.stringify(result));
      if (!watch) report(await cycle());
      else {
        const shutdown = new AbortController();
        const stop = () => shutdown.abort();
        process.on('SIGINT', stop);
        process.on('SIGTERM', stop);
        try {
          report({ worker: 'started' });
          await watchTelegram(cycle, { signal: shutdown.signal, report });
          report({ worker: 'stopped' });
        } finally {
          process.removeListener('SIGINT', stop);
          process.removeListener('SIGTERM', stop);
        }
      }
    } finally {
      journal.close();
    }
  } finally {
    store.close();
  }
}

try {
  await main(process.argv.slice(2));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
