import { claimId, eligiblePublicPassage, eligibleWorkPassage } from './discover.mjs';
import { containsFullName } from './full-name.mjs';
import { profileKey } from './profile.mjs';
import { publicSourceUrl } from './public-source.mjs';

const link = /\[([^\]\n]{1,180})\]\((https?:\/\/[^\s)]+)\)/gi;
const workVerb = /^\s+(?:(?:has|co-)\s*)?(?:built|created|developed|presented|demonstrated|published|authored|maintains|contributed)\b/i;
const plain = value => value.normalize('NFC').trim().replace(/\s+/gu, ' ');
const same = (left, right) => plain(left).toLowerCase() === plain(right).toLowerCase();

export function conflictingProfile(text, identity) {
  const expected = profileKey(identity.profileUrl);
  const profiles = new Set();
  for (const [, label, url] of text.matchAll(link)) {
    const profile = profileKey(url);
    if (same(label, identity.name) && profile) profiles.add(profile);
  }
  if (!expected) return profiles.size > 1;
  return [...profiles].some(profile => profile !== expected);
}

function signedCredits(text, name, broad) {
  const passages = [];
  // Keep the signed introduction adjacent to the first-person sentence. A
  // byline elsewhere on an interview page cannot attribute another speaker.
  const statement = /(?:^|\n)((?:By|I am|I['’]m|My name is) [^\r\n.!?]{1,160})[.!]?\s+(I [^\r\n.!?]{1,245}(?:[.!?](?=\s|$)|(?=\r?\n|$)))/gi;
  for (const [original, byline, passage] of text.matchAll(statement)) {
    const author = byline.replace(/^(?:By|I am|I['’]m|My name is)\s+/i, '');
    if (same(author, name) && workVerb.test(passage.slice(1)) && eligibleWorkPassage(passage)) {
      passages.push({ passage: broad ? plain(author) + ': ' + passage : passage, original: original.trim(),
        attribution: 'The volunteer confirmed the original, which signs the adjacent first-person account with their name.' });
    }
  }
  return passages;
}

function publicAuthorCredits(text, identity, confirmed) {
  const credits = [];
  const expected = profileKey(identity.profileUrl);
  // An adjacent byline or speaker label binds a first-person paragraph. An
  // interview title or a distant name somewhere on a page does not.
  const lines = [...text.matchAll(/^[^\r\n]+/gm)].filter(line => line[0].trim());
  const dateLine = /^(?:\d{4}-\d\d?-\d\d?|\d{1,2}\s+[A-Za-z]+\s+\d{4}|[A-Za-z]+\s+\d{1,2},?\s+\d{4})$/;
  for (const [i, heading] of lines.entries()) {
    const author = heading[0].trim().replace(/^(?:#{1,6}\s+)?(?:By\s+|I am\s+|I['’]m\s+|My name is\s+)?/i, '')
      .replace(/\s+[|·]\s+[^|·]{1,120}$/, '')
      .replace(/,\s+[\p{L}\p{N} ’'-]{1,95}\b(?:club|guild|society|festival|showcase|ensemble|association|collective)\s*$/iu, '')
      .replace(/[.:]$/, '').trim();
    const member = /^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/.exec(author);
    const linked = member && expected && profileKey(member[2]) === expected;
    if (!same(member ? member[1] : author, identity.name) || (!confirmed && !linked)) continue;
    const body = dateLine.test(lines[i + 1]?.[0].trim()) ? lines[i + 2] : lines[i + 1];
    const paragraph = body?.[0].trim();
    if (!paragraph || !/^(?:(?:My|I)\b|(?:When|After|Before|During|At|In)\b[^:;“”"]{0,90}\bI\b)/i.test(paragraph) ||
        !eligiblePublicPassage(paragraph)) continue;
    const original = text.slice(heading.index, body.index + body[0].length);
    credits.push({ passage: plain(member ? member[1] : author) + ': ' + paragraph, original, attribution: linked
      ? 'The adjacent author credit links to the confirmed profile.'
      : 'The volunteer confirmed the author credit directly above this first-person account.' });
  }
  return credits;
}

function publicCredit(line, name) {
  line = plain(line);
  name = plain(name);
  const at = line.toLowerCase().indexOf(name.toLowerCase());
  if (at < 0 || !eligiblePublicPassage(line)) return false;
  const before = line.slice(0, at), after = line.slice(at + name.length);
  if (/[\p{L}\p{N}_]$/u.test(before) || /^[\p{L}\p{N}_]/u.test(after)) return false;
  if (!before) return /^(?:\s+\S|:\s*\S|,\s*\S|['’]s\s+\S)/.test(after);
  // Preserve the entire statement, including any context before the name.
  if (/^(?:at|in|during|on|for|as|among|when|after|before)\s+[^:;“”"]{1,160},\s*$/i.test(before)) {
    return /^\s+\S/.test(after);
  }
  if (/^[“"][^“”"]+[”"]\s+(?:said|says|recalled|recalls|wrote|writes|explained)\s+$/i.test(before)) return /^[.!?]?$/.test(after);
  return /(?:\b(?:performed|written|organised|painted|illustrated|composed|photographed|directed|choreographed) by |^(?:soloist|performer|illustrator|volunteer|director|arranger|photography):\s*)$/i.test(before) &&
    /^[.!?]?$/.test(after);
}

// Tokenise links before splitting sentences, since URLs can contain full stops.
export function creditsFor(text, identity, allowPlain = false, broad = false) {
  const expected = profileKey(identity.profileUrl);
  const links = [];
  const tokenised = text.replace(/[\uE000\uE001]/g, '').replace(link, (_raw, label, url) => {
    links.push({ label, url, raw: _raw });
    return '\uE000' + (links.length - 1) + '\uE001';
  });
  const tokens = /\uE000(\d+)\uE001/g;
  const render = value => value.replace(tokens, (_raw, index) => links[index].label);
  const credits = broad ? publicAuthorCredits(text, identity, allowPlain) : [];
  if (allowPlain) credits.push(...signedCredits(text, identity.name, broad));
  for (const part of tokenised.split(/\r?\n|(?<=[.!?])\s+/)) {
    const line = part.trim().replace(/^(?:#{1,6}|[-*])\s+/, '');
    if (line.length > 600) continue;
    const passage = render(line);
    const named = broad
      ? [...line.matchAll(tokens)].find(m => same(links[m[1]].label, identity.name))
      : /^\uE000(\d+)\uE001/.exec(line);
    let linked = false;
    if (named) {
      const { label, url } = links[named[1]];
      linked = Boolean(expected && profileKey(url) === expected);
      if (!same(label, identity.name) || (!linked && !(allowPlain && (!expected || !profileKey(url))))) continue;
    } else if (!allowPlain) continue;
    const startsWithName = named ? named.index === 0 : same(line.slice(0, identity.name.length), identity.name);
    const rest = line.slice(named ? named.index + named[0].length : identity.name.length);
    const directWork = startsWithName && workVerb.test(rest) && eligibleWorkPassage(passage);
    if (!directWork && !(broad && publicCredit(passage, identity.name))) continue;
    const original = line.replace(tokens, (_raw, index) => links[index].raw);
    if (original.length > 1200) continue;
    const project = directWork && /^\s+(?:built|created|developed|authored|published|maintains)\s+(?:the\s+)?\uE000(\d+)\uE001(?:[.!?]?$|\s+project[.!?]?$)/i.exec(rest);
    credits.push({ passage, original, project: project && links[project[1]],
      attribution: linked ? 'The original links the credited name to the confirmed profile.'
        : 'The original explicitly names the contributor, and the volunteer confirmed the credit on this page.' });
  }
  // The second model check and the local report both receive the original
  // markup. Its link destinations need the same checks as a search result URL.
  return broad ? credits.filter(({ original }) =>
    [...original.matchAll(link)].every(([, , url]) => publicSourceUrl(url))) : credits;
}

export function attributedPassages(text, identity) {
  if (!profileKey(identity.profileUrl)) return [];
  return creditsFor(text, identity).map(credit => credit.passage);
}

// The first source must directly link its credited project to the second
// original. A matching title on an unrelated page cannot establish this link.
export function combinedProjectClaims(pages, subjectName) {
  const findings = [];
  for (const page of pages.values()) {
    for (const { finding, title, target } of page.projectLinks) {
      const project = pages.get(target);
      if (!project || project === page) continue;
      const passage = project.text.split(/\r?\n|(?<=[.!?])\s+/).map(s => s.trim()).find(sentence =>
        sentence.startsWith(title) && /^\s+(?:won|received|earned|was (?:presented|published|exhibited|awarded))\b/i.test(sentence.slice(title.length)) &&
        eligibleWorkPassage(sentence, true) && (!subjectName || containsFullName(sentence, subjectName)));
      if (!passage) continue;
      const claim = finding.claim + ' ' + passage;
      const id = claimId('combined', claim);
      if (page.checkedCombinations.has(id + target)) continue;
      page.checkedCombinations.add(id + target);
      findings.push({ id, category: finding.category, claim, sources: [
        ...finding.sources, { url: project.url, source: new URL(project.url).hostname, passage,
          attribution: 'The credited work links to this original project page, which names the same project.' },
      ] });
    }
  }
  return findings;
}
