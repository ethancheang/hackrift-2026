import { readFile } from 'node:fs/promises';
import { parseEnv } from 'node:util';

const keys = ['EXA_API_KEY', 'ADAPTION_API_KEY', 'ELEVENLABS_API_KEY'];

export function missingDiscoveryKeys(env = process.env) {
  return keys.filter(key => !env[key]?.trim());
}

export async function loadDiscoverySettings(file, env = process.env) {
  const config = file ?? (env.BREADCRUMBS_ENV_FILE || new URL('../../.env', import.meta.url));
  const missing = keys.filter(key => !env[key]?.trim());
  if (!missing.length) return;
  try {
    const local = parseEnv(await readFile(config, 'utf8'));
    for (const key of missing) {
      if (local[key]?.trim()) env[key] = local[key].trim();
    }
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
}
