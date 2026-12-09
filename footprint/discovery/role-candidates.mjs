import { normaliseClaim } from './discover.mjs';
import { containsFullName, visibleText } from './full-name.mjs';
import { publicSourceUrl } from './public-source.mjs';

const titleWords = new Set(('assistant associate chief corporate creative deputy digital director engineer engineering environmental founding global ' +
  'governance head lead leadership manager marketing national of officer operating operations planning policy principal product programme public ' +
  'regional research researcher science scientist senior services software strategy sustainability systems technical technology transformation vice president').split(' '));
const job = /\b(?:director|engineer|head|manager|officer|president|scientist)\b/u;
const generic = /^(?:assistant|associate|chief|deputy|director|engineer|global|head|lead|manager|national|of|officer|president|principal|regional|scientist|senior|vice)$/u;
const uncertain = /\b(?:not|never|might|may be|allegedly|unconfirmed|rumoured|claimed to be|candidate for)\b|\?/iu;
const organisation = /^(?:the )?(\p{Lu}[\p{L}\p{M}\d&'-]*(?: +(?:(?:of|and|the|for) +)?\p{Lu}[\p{L}\p{M}\d&'-]*){0,6})(?=$|[.,;:|)\s])/u;

function roleKey(role, employer) {
  const words = normaliseClaim(role).replace(/\bprogram\b/gu, 'programme').split(/\s+/u);
  if (words.length < 2 || words.length > 8 || words.every(word => generic.test(word)) ||
      !words.every(word => titleWords.has(word)) || !job.test(words.join(' '))) return null;
  // Conference cards may print "Director of Sustainability" as "Sustainability Director".
  if (['director', 'manager', 'head'].includes(words[0])) {
    const title = words.shift();
    if (words[0] === 'of') words.shift();
    words.push(title);
  }
  const company = organisation.exec(employer)?.[1];
  if (!company || /^(?:Group|Company|Organisation|University|School|Singapore)$/u.test(company)) return null;
  const normalEmployer = company.replace(/^([A-Z]{2,8}) Group$/u, '$1').toLowerCase();
  return words.join(' ') + '|' + normalEmployer;
}

function originalRole(source, name) {
  if (!publicSourceUrl(source.url) || !containsFullName(source.passage, name)) return null;
  const line = visibleText(source.passage).normalize('NFC').replace(/\s+/gu, ' ').trim();
  if (uncertain.test(line)) return null;
  const at = line.toLowerCase().indexOf(name.toLowerCase());
  // Only read the target's own role. Compound credits require a separate, complete attribution.
  const start = line.slice(at + name.length);
  if (!/^[\s,|:]/u.test(start)) return null;
  const tail = start.replace(/^[ ,|:]+/u, '').replace(/^(?:(?:currently|previously|formerly) )?(?:(?:is|was) (?:listed as )?|(?:serves?|served|works?|worked) as )(?:an? |the )?/iu, '');
  const beforeEmployer = /^([\p{L} -]{4,90}?)\s+(?:at|with|for)\s+(.+)/iu.exec(tail);
  if (beforeEmployer) return roleKey(beforeEmployer[1], beforeEmployer[2]);
  const fields = tail.split(/\s*[,|]\s*/u);
  if (fields.length >= 3 && /^(?:director|manager|head)$/iu.test(fields[0])) return roleKey(fields[0] + ' ' + fields[1], fields[2]);
  if (fields.length >= 2) return roleKey(fields[0], fields[1]);
  return null;
}

function joinedRows(groups) {
  const rows = new Map();
  for (const group of groups) for (const row of group.rows) {
    const key = normaliseClaim(row.passage);
    if (!rows.has(key)) rows.set(key, { ...row, sources: [] });
    const merged = rows.get(key);
    merged.verified ||= row.verified;
    if (row.verified) merged.category = row.category;
    for (const source of row.sources) {
      if (!merged.sources.some(other => other.url === source.url && other.passage === source.passage)) merged.sources.push(source);
    }
  }
  return [...rows.values()];
}

// The role and employer must occur together in a named original credit.
// A role shared by conflicting linked profiles cannot identify an unlinked page.
export function mergeRoleCandidates(ranked, name) {
  const byRole = new Map();
  for (const group of ranked) {
    for (const source of group.rows.flatMap(row => row.sources)) {
      const key = originalRole(source, name);
      if (!key) continue;
      if (!byRole.has(key)) byRole.set(key, { groups: new Set(), pages: new Set() });
      const evidence = byRole.get(key);
      evidence.groups.add(group);
      evidence.pages.add(source.url.split('#')[0]);
    }
  }
  const owner = new Map(ranked.map(group => [group, new Set([group])]));
  for (const { groups, pages } of byRole.values()) {
    if (groups.size < 2 || pages.size < 2) continue;
    const members = new Set([...groups].flatMap(group => [...owner.get(group)]));
    for (const group of members) owner.set(group, members);
  }
  const seen = new Set(), result = [];
  for (const group of ranked) {
    const set = owner.get(group);
    const profiles = new Set([...set].map(member => member.profile).filter(Boolean));
    if (set.size === 1 || profiles.size > 1) {
      result.push(group);
      continue;
    }
    if (seen.has(set)) continue;
    seen.add(set);
    const members = ranked.filter(candidate => set.has(candidate));
    result.push({ ...group, profile: [...profiles][0] ?? null,
      rows: joinedRows(members), reviewedBiography: true });
  }
  return result;
}
