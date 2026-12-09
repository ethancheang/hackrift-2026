import { readFile } from 'node:fs/promises';
import { parseEnv } from 'node:util';

const keys = ['EXA_API_KEY', 'ADAPTION_API_KEY'];

export async function loadDiscoverySettings(file = new URL('./.env.local', import.meta.url), env = process.env) {
  const missing = keys.filter(key => !env[key]?.trim());
  if (!missing.length) return;
  try {
    const local = parseEnv(await readFile(file, 'utf8'));
    for (const key of missing) {
      if (local[key]?.trim()) env[key] = local[key].trim();
    }
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
}
