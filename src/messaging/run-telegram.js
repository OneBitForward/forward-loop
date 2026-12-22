import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { EvidenceStore } from '../evidence-store.js';
import { telegramClient } from './telegram-client.js';
import { telegramCycle } from './telegram-cycle.js';
import { TelegramJournal } from './telegram-journal.js';

async function main(args) {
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
      console.log(JSON.stringify(await telegramCycle({ store, journal, client, pairing, quietHours })));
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
