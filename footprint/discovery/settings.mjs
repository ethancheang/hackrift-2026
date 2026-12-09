import { readFile } from 'node:fs/promises';
import { parseEnv } from 'node:util';

export async function loadDiscoverySettings() {
  if (process.env.ADAPTION_API_KEY?.trim()) return;
  try {
    const local = parseEnv(await readFile(new URL('./.env.local', import.meta.url), 'utf8'));
    if (local.ADAPTION_API_KEY?.trim()) process.env.ADAPTION_API_KEY = local.ADAPTION_API_KEY.trim();
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
}
