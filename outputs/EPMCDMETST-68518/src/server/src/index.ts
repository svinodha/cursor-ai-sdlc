import path from 'node:path';
import { createApp } from './app';
import { JsonFileLeaveRepository } from './repositories/jsonFileLeave.repository';

const DEFAULT_PORT = 3001;
const SERVER_ROOT = __dirname.includes(`${path.sep}dist${path.sep}`)
  ? path.resolve(__dirname, '../../..')
  : path.resolve(__dirname, '..');
const DEFAULT_STORE_PATH = path.resolve(SERVER_ROOT, 'data/store.json');

async function main(): Promise<void> {
  const port = Number(process.env.PORT ?? DEFAULT_PORT);
  const storePath = process.env.STORE_PATH ?? DEFAULT_STORE_PATH;

  const repository = await JsonFileLeaveRepository.create(storePath);
  const app = createApp({ repository });

  app.listen(port, () => {
    console.log(`[server] Leave Management API listening on http://localhost:${port}`);
    console.log(`[server] Using JSON store: ${storePath}`);
  });
}

main().catch((err) => {
  console.error('[server] Failed to start:', err);
  process.exit(1);
});
