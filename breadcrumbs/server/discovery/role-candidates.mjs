import { normaliseClaim } from './discover.mjs';
import { containsFullName, visibleText } from './full-name.mjs';
import { isPeopleDirectory, publicSourceUrl } from './public-source.mjs';
import { profileKey } from './profile.mjs';
import { speakerCredits } from './speaker-credits.mjs';

const titleWords = new Set(('asean assistant associate chief corporate creative deputy digital director engineer engineering environmental founding global ' +
  'governance head lead leadership manager marketing national of officer operating operations planning policy principal product programme public ' +
  'regional research researcher science scientist senior services software strategy sustainability systems technical technology transformation vice president').split(' '));
const job = /\b(?:director|engineer|head|manager|officer|president|scientist)\b/u;
const generic = /^(?:assistant|associate|chief|deputy|director|engineer|global|head|lead|manager|national|of|officer|president|principal|regional|scientist|senior|vice)$/u;
const uncertain = /\b(?:not|never|might|may be|allegedly|unconfirmed|rumoured|claimed to be|candidate for)\b|\?/iu;
const organisation = /^(?:the )?(\p{Lu}[\p{L}\p{M}\d&'-]*(?: +(?:(?:of|and|the|for) +)?\p{Lu}[\p{L}\p{M}\d&'-]*){0,6})(?=$|[.,;:|)\s])/u;
const normalEmployer = value => value.replace(/^([A-Z]{2,8}) (?:Group|Pte Ltd)\.?$/u, '$1').toLowerCase();

function roleKey(role, employer) {
  const words = normaliseClaim(role).replace(/\bcoo\b/gu, 'chief operating officer').replace(/\bprogram\b/gu, 'programme').split(/\s+/u);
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
  return words.join(' ') + '|' + normalEmployer(company);
}

export function originalRole(source, name) {
  if (!publicSourceUrl(source.url) || !containsFullName(source.passage, name)) return null;
  if (source.cardClaim) {
    const role = speakerCredits(source.passage, name, source.url)
      .find(credit => credit.category === 'employer' && credit.claim === source.cardClaim);
    return role ? roleKey(role.title.replace(/,/gu, ''), role.organisation) : null;
  }
  const line = visibleText(source.passage).normalize('NFKC').replace(/\s+/gu, ' ').trim();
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

function profileCreditsEmployer(source, name, employer, approvedProfile) {
  const profile = profileKey(source.url);
  if (!profile || profile !== profileKey(approvedProfile)) return false;
  const text = visibleText(source.passage).trim();
  const heading = /^#\s+([^\r\n]+)\r?\n/u.exec(text);
  if (heading?.[1].trim().toLowerCase() !== name.toLowerCase()) return false;
  const about = text.split(/^##[ \t]+About[ \t]*\r?$/imu)[1]?.split(/^#{1,6} /mu)[0].trim();
  if (!about || uncertain.test(about) || /["“”>]|\b(?:if|wish|would|could|quoted|said|told|testimonial)\b/iu.test(about)) return false;
  const statement = /(?:^|[.!]\s+)As (?:an? |the )([\p{L} -]{4,70}?) at ([\p{L}\p{M}\d&' -]{2,80}), I \p{L}+/iu.exec(about);
  if (!statement) return false;
  const company = roleKey(statement[1], statement[2])?.split('|')[1];
  return company === employer || company === employer + ' singapore';
}

// A reviewer's known employer needs its own named original. A visit, event
// venue, or second person's employer cannot satisfy that input.
export function originalCreditsEmployer(source, name, employer, approvedProfile) {
  if (!publicSourceUrl(source.url) || !containsFullName(source.passage, name)) return false;
  const target = normalEmployer(employer);
  if (originalRole(source, name)?.split('|')[1] === target || profileCreditsEmployer(source, name, target, approvedProfile)) return true;
  const line = visibleText(source.passage).normalize('NFC').replace(/\s+/gu, ' ').trim();
  if (uncertain.test(line) || !line.toLowerCase().startsWith(name.toLowerCase() + ' ')) return false;
  const employment = /^(?:currently |formerly |previously )?(?:works? (?:for|at)|worked (?:for|at)|(?:is|was) employed by) /iu.exec(line.slice(name.length + 1));
  if (!employment) return false;
  const rest = line.slice(name.length + 1 + employment[0].length);
  const company = organisation.exec(rest);
  return Boolean(company && normalEmployer(company[1]) === target &&
    /^(?:$|[.,;|:]|\s+(?:since|from|until|where|as|during|before|after)\b)/iu.test(rest.slice(company[0].length)));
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

const historicalRole = /\b(?:former(?:ly)?|previously|was|served as|worked as|retired|ex[- ])\b/iu;
const titleModifier = /^(?:assistant|associate|deputy|chief|director|founding|global|head|lead|national|of|officer|president|principal|regional|senior|vice)$/u;
const completeName = name => name.normalize('NFC').toLowerCase().trim().split(/\s+/u).sort().join(' ');

function publisherSite(value) {
  if (!publicSourceUrl(value) || isPeopleDirectory(value)) return null;
  const labels = new URL(value).hostname.toLowerCase().replace(/\.$/u, '').split('.');
  const suffix = labels.slice(-2).join('.');
  return /^(?:ac|co|com|edu|gov|net|org)\.[a-z]{2}$/u.test(suffix) ? labels.slice(-3).join('.') : suffix;
}

function distinctiveRole(key) {
  const title = key.split('|', 1)[0];
  if (/\bchief (?:[a-z]+ )+officer$/u.test(title)) return true;
  const department = title.split(' ').filter(word => !titleModifier.test(word));
  return /\b(?:director|head|president)$/u.test(title) && department.length >= 2;
}

function separateMemberSites(left, right) {
  const leftSite = publisherSite(left.profile), rightSite = publisherSite(right.profile);
  if (!leftSite || !rightSite || leftSite === rightSite) return false;
  const endpoints = new Map();
  for (const group of [left, right]) {
    const members = [group.profile, ...(group.regionMembers ?? []), ...group.rows.map(row => row.memberUrl)];
    for (const member of members) {
      const site = publisherSite(member);
      if (!site) continue;
      const path = profileKey(member) ?? new URL(member).pathname.replace(/\/$/u, '');
      if (endpoints.has(site) && endpoints.get(site) !== path) return false;
      endpoints.set(site, path);
    }
  }
  return true;
}

function provisionalRoleLink(members, byRole) {
  if (members.size !== 2) return false;
  const [left, right] = members;
  if (!separateMemberSites(left, right)) return false;
  for (const { groups, origins } of byRole.values()) {
    const leftOrigins = origins.get(left), rightOrigins = origins.get(right);
    if (groups.size !== 2 || !leftOrigins || !rightOrigins) continue;
    if ([...leftOrigins].some(site => [...rightOrigins].some(other => site !== other))) return true;
  }
  return false;
}

// Distinct member URLs need an exclusive platform pair, independent publishers,
// and a specific role at the same employer. Callers opt in after geography checks.
export function mergeRoleCandidates(ranked, name, { allowCrossProfile = false } = {}) {
  const byRole = new Map();
  for (const group of ranked) {
    for (const source of group.rows.flatMap(row => row.sources)) {
      const byline = source.matchedName ?? name;
      const role = originalRole(source, byline);
      if (!role) continue;
      const key = JSON.stringify([byline.toLowerCase(), role]);
      if (!byRole.has(key)) byRole.set(key, { groups: new Set(), pages: new Set(), origins: new Map() });
      const evidence = byRole.get(key);
      evidence.groups.add(group);
      evidence.pages.add(source.url.split('#')[0]);
      if (allowCrossProfile && distinctiveRole(role) && completeName(byline) === completeName(name)) {
        const passage = visibleText(source.passage).trim().replace(/^#{1,6}\s+/u, '');
        const site = publisherSite(source.url);
        if (site && passage.toLowerCase().startsWith(byline.toLowerCase()) && !historicalRole.test(passage)) {
          if (!evidence.origins.has(group)) evidence.origins.set(group, new Set());
          evidence.origins.get(group).add(site);
        }
      }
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
    const provisional = profiles.size > 1 && allowCrossProfile && provisionalRoleLink(set, byRole);
    if (set.size === 1 || (profiles.size > 1 && !provisional)) {
      result.push(group);
      continue;
    }
    if (seen.has(set)) continue;
    seen.add(set);
    const members = ranked.filter(candidate => set.has(candidate));
    const regionMembers = [...new Set([...profiles, ...members.flatMap(member => member.regionMembers ?? [])])];
    result.push({ ...group, profile: provisional ? null : [...profiles][0] ?? null,
      ...(provisional && { provisionalRoleLink: true, regionMembers }),
      rows: joinedRows(members), reviewedBiography: true });
  }
  return result;
}
