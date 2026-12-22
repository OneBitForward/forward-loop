import { duringQuietHours } from './notification-policy.js';
import { telegramClient } from './telegram-client.js';
import { findTelegramPairing } from './telegram-pairing.js';

async function main(args) {
  if (args.length !== 5) {
    throw new Error('Usage: npm run telegram:pair -- <project-id> <pairing-phrase> <time-zone> <quiet-start> <quiet-end>');
  }
  const [projectId, challenge, timeZone, start, end] = args;
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(projectId)) throw new Error('Invalid project ID');
  const quietHours = { timeZone, start, end };
  duringQuietHours(quietHours, new Date());
  const client = telegramClient(process.env.FORWARD_LOOP_TELEGRAM_TOKEN);
  const updates = await client.poll(null);
  const pairing = findTelegramPairing(updates, challenge);
  console.log(JSON.stringify({ projectId, ...pairing, quietHours }, null, 2));
}

try {
  await main(process.argv.slice(2));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
