import { randomUUID } from 'node:crypto';
import { readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { createGuidedDiscovery } from './guided.mjs';
import { loadDiscoverySettings } from './settings.mjs';

const validName = value => typeof value === 'string' && value.length <= 120 &&
  /\p{L}/u.test(value) && !/[\x00-\x1f\x7f"]/u.test(value);

// The reviewer identifies people from public work. Their answers never enter player scoring.
export async function collectPublicWork(person, providers = {}) {
  const name = person.searchName || person.name;
  if (!validName(name) || !validName(person.name)) throw new Error('Supply a full public name.');
  const topics = [
    'staff biography employer alumni profile',
    'conference speaker panel event programme',
    'project contributor showcase competition',
    'publication professional achievement' + (person.hint ? ' ' + person.hint : ''),
  ];
  const initialSearches = topics.map(topic => ({
    label: topic,
    query: '"' + name + '" ' + topic,
    objective: 'Find original public work and professional credits. Prefer explicit full names, organisations, and attributed activities.',
  }));
  const discovery = createGuidedDiscovery({ name, profileUrl: '' }, {
    ...providers, identityMode: 'name-only', initialSearches, shouldClarify: () => false,
  });
  const result = await discovery.start();
  const { status, reason, note, requests, pageReads, matchesForReview } = result;
  const findings = result.findings.filter(item => !['anecdote', 'interest', 'public_contact'].includes(item.category));
  return { status, reason, note, requests, pageReads, findings, matchesForReview };
}

async function readSaved(path) {
  try { return JSON.parse(await readFile(path, 'utf8')); }
  catch (error) { if (error.code !== 'ENOENT') throw error; return null; }
}

async function save(path, content) {
  const temp = path + '.' + randomUUID() + '.tmp';
  await writeFile(temp, content, { mode: 0o600 });
  await rename(temp, path);
}

const checkpoint = (folder, index) => join(folder, 'subject-' + (index + 1) + '.json');

async function collect(folder, roster, subset) {
  await loadDiscoverySettings();
  for (const index of subset) {
    const path = checkpoint(folder, index);
    const person = roster[index];
    const saved = await readSaved(path);
    if (saved) {
      if (JSON.stringify(saved.person) !== JSON.stringify(person)) throw new Error('The roster changed. Start it in a new review folder.');
      continue;
    }
    const evidence = await collectPublicWork(person);
    await save(path, JSON.stringify({ person, evidence, decisions: [] }, null, 2) + '\n');
    console.log('Subject %d: %s; %d searches, %d original pages attempted.', index + 1, evidence.status, evidence.requests, evidence.pageReads);
  }
}

async function main() {
  const [action, file, selected] = process.argv.slice(2);
  if (action !== 'collect' || !file) throw new Error('Use collect <local-roster.json> [person-number].');
  const roster = JSON.parse(await readFile(file, 'utf8'));
  if (!Array.isArray(roster) || !roster.length || roster.some(p => !validName(p?.name) ||
    (p.searchName !== undefined && !validName(p.searchName)) || (p.hint !== undefined && !validName(p.hint)))) {
    throw new Error('Supply an array of names with optional searchName, group, and public work hint.');
  }
  const subset = selected === undefined ? [...roster.keys()] : [Number(selected) - 1];
  if (subset.some(i => !Number.isInteger(i) || !roster[i])) throw new Error('Unknown roster entry.');
  await collect(dirname(resolve(file)), roster, subset);
}

if (import.meta.main) main().catch(error => { console.error(error.message); process.exitCode = 1; });
