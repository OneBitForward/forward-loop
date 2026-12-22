import { listTelegramNotes } from './telegram-journal.js';

try {
  if (process.argv.length !== 3) throw new Error('Usage: npm run telegram:notes -- <telegram-journal>');
  console.log(JSON.stringify(listTelegramNotes(process.argv[2]), null, 2));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
