import fs from 'node:fs/promises';
import path from 'node:path';
import { JsonFileLeaveRepository } from '../repositories/jsonFileLeave.repository';

const DEFAULT_STORE_PATH = path.resolve(__dirname, '../../data/store.json');

async function resetData(): Promise<void> {
  const storePath = process.env.STORE_PATH ?? DEFAULT_STORE_PATH;
  await fs.rm(storePath, { force: true });
  await JsonFileLeaveRepository.create(storePath);
  console.log(`[reset-data] Recreated deterministic seed store at ${storePath}`);
}

resetData().catch((err) => {
  console.error('[reset-data] Failed to reset data:', err);
  process.exit(1);
});
