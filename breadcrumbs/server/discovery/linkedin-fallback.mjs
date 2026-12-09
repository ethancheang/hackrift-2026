import { claimId, eligiblePublicPassage, normaliseClaim } from './discover.mjs';
import { linkedInActivityId, profileKey } from './profile.mjs';
import { publicSourceUrl } from './public-source.mjs';
import { namedAffiliation, signedAffiliation } from './affiliation.mjs';
import { originalRole } from './role-candidates.mjs';

const action = /^I (?:currently |recently |previously |also )?(?:(?:am|was) (?:(?:a|an|the) |(?:studying|enrolled|part of)\b)|(?:work(?:ed)?|interned|teach|taught|study|studied|graduated|volunteer(?:ed)?|serve(?:d)?|presented|built|created|designed|developed|founded|co-founded|led|organised|launched|published|wrote|completed|joined|won|participated|attended|enjoy|play(?:ed)?)\b)/iu;
const section = /^(?:#{1,6}\s*)?(?:About|Summary)\s*$/iu;
const sectionEnd = /^(?:#{1,6}\s|activity\b|experience\b|education\b|recommendations?\b|comments?\b|reposts?\b|people also viewed\b)/iu;
const regionOnly = /^I (?:currently )?(?:work in Singapore|am (?:a |an )?(?:Singaporean|(?:Singapore[- ]based )?resident)(?: (?:of|in) Singapore)?)[.!]?$/iu;
const trimHeading = line => line.trim().replace(/^#{1,6}\s*/u, '').replace(/\s+[·|]\s+LinkedIn$/iu, '').trim();
const same = (a, b) => a.normalize('NFC').toLowerCase() === b.normalize('NFC').toLowerCase();

function authorLink(line, name) {
  const link = /^(?:By\s+)?\[([^\]]+)\]\((https:\/\/[^\s)]+)\)$/iu.exec(trimHeading(line));
  return link && same(link[1], name) && profileKey(link[2]) ? link[2] : null;
}

// Reconstruct only the named header, section, and author's quoted sentence.
// The stored excerpt can go back through this parser during review.
export function linkedInStatements(text, name, url) {
  if (!publicSourceUrl(url) || typeof text !== 'string' || !name) return [];
  const parsed = new URL(url);
  if (!/^(?:[a-z]{2}\.|www\.)?linkedin\.com$/iu.test(parsed.hostname) || parsed.port) return [];
  const member = profileKey(url);
  if (!member && !/^\/posts\/[^/]+\/?$/iu.test(parsed.pathname) && !linkedInActivityId(url)) return [];
  const lines = text.split(/\r?\n/u).map(line => line.trim()).filter(Boolean);
  if (!lines.length) return [];
  const header = trimHeading(lines[0]);
  let body, start, prefix, authorProfile;
  if (member) {
    const heading = header.split(/\s+[-|·]\s+/u)[0];
    if (!same(heading, name)) return [];
    start = lines.findIndex(line => section.test(line));
    if (start < 1 || lines.slice(1, start).some(line => sectionEnd.test(line) || /^By\s+/iu.test(line))) return [];
    prefix = [heading, lines[start]];
    body = lines.slice(start + 1);
    authorProfile = url;
  } else {
    const byline = header.lastIndexOf(' | ');
    const signedTitle = byline > 0 && same(header.slice(byline + 3), name);
    if (signedTitle && !eligiblePublicPassage(header, { maxLength: 550 })) return [];
    const signedBy = same(header, 'By ' + name) || authorLink(lines[0], name);
    if (!signedTitle && !signedBy) return [];
    const nextLink = signedTitle ? authorLink(lines[1] ?? '', name) : null;
    authorProfile = nextLink || authorLink(lines[0], name);
    prefix = nextLink ? [lines[0], lines[1]] : [lines[0]];
    body = lines.slice(prefix.length);
    if (signedTitle) body.unshift(header.slice(0, byline));
  }
  const findings = new Map();
  for (const paragraph of body.slice(0, 4)) {
    if (sectionEnd.test(paragraph) || !/^I\s/iu.test(paragraph)) break;
    for (const sentence of paragraph.split(/(?<=[.!?])\s+(?=[\p{Lu}“"])/u)) {
      const excerpt = sentence.length < 18 && signedAffiliation(sentence, name) ? name + ' ' + sentence : sentence;
      if (!action.test(sentence) || regionOnly.test(sentence) || !eligiblePublicPassage(excerpt) || /[!?]|\b(?:asked|said|told) me to\b/iu.test(sentence)) continue;
      const statement = sentence.trim();
      if (findings.has(normaliseClaim(statement))) continue;
      const claim = name + ' wrote, “' + statement + '”';
      const fullTitle = !member && trimHeading(prefix[0]).startsWith(statement + ' | ');
      const passage = fullTitle ? prefix.join('\n') : [...prefix, statement].join('\n');
      findings.set(normaliseClaim(statement), { id: claimId('linkedin', claim), category: 'contribution', claim,
        sources: [{ url, source: parsed.hostname, matchedName: name, passage, linkedInSelfStatement: true,
          ...(authorProfile && { memberUrl: 'https://www.linkedin.com' + profileKey(authorProfile) }) }] });
    }
  }
  return [...findings.values()];
}

export function linkedInStatementFor(row, name) {
  for (const source of row.sources ?? []) {
    for (const item of linkedInStatements(source.passage, source.matchedName ?? row.matchedName ?? name, source.url)) {
      if (row.claim === item.claim || row.claim === trimHeading(item.sources[0].passage)) {
        return item.claim.slice(item.claim.indexOf('“') + 1, -1);
      }
    }
  }
  return null;
}

export const npcRevealLimit = 3;

function revealFactKey(row, statement, name) {
  const affiliation = statement ? signedAffiliation(statement, name) : namedAffiliation(row.claim, name);
  const role = row.category === 'employer' && row.sources.map(source =>
    originalRole(source, source.matchedName ?? name)).find(Boolean);
  const years = row.claim.match(/\b(?:19|20)\d{2}\b/gu) ?? [];
  if (role) {
    const past = affiliation?.past ?? /\b(?:formerly|previously|retired|worked as|served as|was)\b/iu.test(row.claim);
    return JSON.stringify(['employer', role, past, ...years]);
  }
  if (affiliation) {
    const { category, organisation, past, title } = affiliation;
    return JSON.stringify([category, normaliseClaim(organisation), past, ...(title ? [normaliseClaim(title)] : []), ...years]);
  }
  if (!statement) return normaliseClaim(row.claim);
  return normaliseClaim(statement).replace(/^i (?:also |recently )?/u, '')
    .replace(/^(?:developed|created|built) (?:the |a |an )?/u, 'built ')
    .replace(/^(?:presented|demonstrated|showcased) (?:the |a |an )?/u, 'presented ');
}

export function npcFindingCandidates(rows, name, focus) {
  const independent = rows.filter(row => !row.identityQuestionNumber && !row.reason && row.sources?.length);
  if (focus !== 'personal') return independent;

  const personal = [], linkedIn = [], publicCredits = [], publicMentions = [];
  for (const row of independent) {
    const statement = linkedInStatementFor(row, name);
    const key = revealFactKey(row, statement, row.matchedName ?? name);
    if (row.personalReview?.eligible) personal.push({ row, key });
    else if (statement) linkedIn.push({ row: { ...row, revealBasis: 'linkedin-fallback' }, key });
    else {
      const fallback = { row: { ...row, revealBasis: 'public-fallback' }, key };
      (row.category === 'public-mention' ? publicMentions : publicCredits).push(fallback);
    }
  }

  const seen = new Set();
  return [...personal, ...linkedIn, ...publicCredits, ...publicMentions].flatMap(({ row, key }) => {
    if (seen.has(key)) return [];
    seen.add(key);
    return [row];
  });
}

export function npcRevealPathway(findings, focus) {
  if (focus !== 'personal') return 'all';
  const sources = new Set(findings.map(row => row.revealBasis ?? 'personal'));
  if (sources.size > 1) return 'mixed';
  return [...sources][0] ?? 'none';
}

export function selectNpcFindings(rows, name, focus = 'personal') {
  const findings = npcFindingCandidates(rows, name, focus).slice(0, npcRevealLimit);
  return { pathway: npcRevealPathway(findings, focus), findings };
}
