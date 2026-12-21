import { EvidenceStore } from '../evidence-store.js';
import { createReviewServer } from './server.js';

const [path, port = '4317'] = process.argv.slice(2);
if (!path || !/^\d+$/.test(port) || Number(port) < 1 || Number(port) > 65535) {
  console.error('Usage: npm start -- <database> [port]');
  process.exitCode = 1;
} else {
  const store = new EvidenceStore(path);
  const server = createReviewServer(store);
  server.on('close', () => store.close());
  server.on('error', error => {
    console.error(error.message);
    server.close();
    process.exitCode = 1;
  });
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, () => server.close());
  }
  server.listen(Number(port), '127.0.0.1', () => console.log(`Review inbox at http://127.0.0.1:${port}/`));
}
