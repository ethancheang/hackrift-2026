import { matchedFullName, visibleText } from './full-name.mjs';
import { publicSourceUrl, isPeopleDirectory } from './public-source.mjs';
import { hasSeparateProfiles, publicMemberUrl } from './review-passage.mjs';
import { isConfirmedSource } from './confirmed-sources.mjs';
import { profileKey } from './profile.mjs';

const locationVerb = /^(?:(?:is|am) (?:currently |now )?(?:based|living|resident) in|(?:currently |now )?(?:lives?|resides?) in)\s+/iu;
const regions = new Intl.DisplayNames('en-GB', { type: 'region', fallback: 'none' });
const countryCodes = new Map([['uk', 'GB'], ['usa', 'US'], ['us', 'US']]);
for (const first of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') for (const second of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') {
  const code = first + second;
  const country = regions.of(code);
  if (country && new Intl.Locale('en-' + code).region === code &&
      !['EU', 'EZ', 'QO', 'UN', 'XA', 'XB', 'ZZ'].includes(code)) countryCodes.set(country.toLowerCase(), code);
}
const normalise = text => text.normalize('NFC').trim().replace(/\s+/gu, ' ').toLowerCase();

function countryField(value, allowPlacePrefix = false) {
  const field = value.trim().replace(/[.!]$/u, '');
  const pieces = field.split(/\s*,\s*/u);
  if (pieces.length > 1 && !allowPlacePrefix) return null;
  const actual = pieces.at(-1);
  const match = /^([^()]+?)(?:\s*\(([A-Z]{2})\))?$/iu.exec(actual);
  if (!match) return null;
  const code = countryCodes.get(normalise(match[1]).replace(/^the\s+/u, ''));
  if (!code || (match[2] && code !== match[2].toUpperCase())) return null;
  if (pieces.slice(0, -1).some(prefix => countryCodes.has(normalise(prefix)) && countryCodes.get(normalise(prefix)) !== code)) return null;
  // Only retain the country component of a more specific profile location.
  const text = pieces.length === 1 || (code === 'SG' && /^Singapore,\s*Singapore\b/iu.test(field)) ? field : '[…] ' + actual;
  return { country: regions.of(code), state: code === 'SG' ? 'supported' : 'conflicting', text };
}

// Only store the country-level statement. Unrelated details in the sentence,
// neighbouring contributors, and event locations do not belong in the proof.
function currentBase(predicate) {
  if (/\?|\b(?:formerly|previously|until|no longer|used to|but now|on behalf of)\b/iu.test(predicate)) return null;
  const descriptor = /^(?:is |am )?(?:a |an )?(Singapore[- ]based)\s+(?:artist|athlete|author|consultant|designer|developer|director|engineer|founder|musician|professional|researcher|student|writer)\b/iu.exec(predicate);
  if (descriptor) return { country: 'Singapore', text: descriptor[0], state: 'supported' };
  const verb = locationVerb.exec(predicate);
  if (!verb) return null;
  const remainder = predicate.slice(verb[0].length).split(/[.!;|]|,?\s+(?:where|and (?:works?|studies|I))\b/iu, 1)[0];
  const location = countryField(remainder, true);
  return location ? { ...location, text: verb[0] + location.text } : null;
}

function statedOrigin(predicate) {
  const match = /^((?:is|am) from)\s+([^.!?;|]+)(?:[.!]|$)/iu.exec(predicate);
  if (!match || /[?]|\b(?:allegedly|supposedly|possibly)\b/iu.test(predicate)) return null;
  const country = countryField(match[2]);
  return country ? { ...country, basis: 'stated-origin', text: match[1] + ' ' + country.text } : null;
}

const personalCountry = predicate => currentBase(predicate) ?? statedOrigin(predicate);

function competitorRegion(lines, name, url) {
  const page = new URL(url);
  if (!['worldcubeassociation.org', 'www.worldcubeassociation.org'].includes(page.hostname) || page.port) return null;
  const id = /^\/persons\/(\d{4}[A-Z0-9]{4}\d{2})\/?$/iu.exec(page.pathname)?.[1];
  if (!id) return null;
  const start = lines.findIndex((line, i) => normalise(line) === normalise(name) &&
    /^WCA ID$/iu.test(lines[i + 1] ?? '') && lines[i + 2]?.toUpperCase() === id.toUpperCase());
  if (start < 0) return null;
  for (let i = start + 3; i < Math.min(lines.length, start + 17); i++) {
    if (/^(?:Competitions|Rankings|Results|Personal Records|Event|Venue)\b/iu.test(lines[i])) break;
    const label = /^(Country\s*\/\s*Region|Country|Region)(?:\s*:\s*(.+))?$/iu.exec(lines[i]);
    if (!label) continue;
    const location = countryField(label[2] ?? lines[i + 1] ?? '');
    if (location) return { ...location, basis: 'competition-region', text: label[1] + ' · ' + location.text };
  }
  return null;
}

function namedMember(line, name) {
  const links = [...line.matchAll(/\[([^\]\n]+)\]\((https:\/\/[^\s)]+)\)/gu)]
    .filter(match => normalise(match[1]) === normalise(name)).map(match => publicMemberUrl(match[2])).filter(Boolean);
  return new Set(links).size === 1 ? links[0] : null;
}

export function extractSingaporeEvidence(text, names, url) {
  if (typeof text !== 'string' || !publicSourceUrl(url) || isPeopleDirectory(url)) return [];
  text = text.replace(/<!--[\s\S]*?-->|<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/giu, '\n');
  const lines = [];
  for (const line of text.split(/\r?\n/u)) {
    if (/^\s*(?:#{1,6}\s*)?(?:comments?|people also viewed|you may also like|similar profiles)\s*:?\s*$/iu.test(line)) break;
    if (line.trim()) lines.push(line);
  }
  const clean = line => visibleText(line).replace(/^\s*#{1,6}\s+|\*\*/gu, '').trim();
  const cleanLines = lines.map(clean);
  const proofs = [];
  for (const name of names) {
    const competition = competitorRegion(cleanLines, name, url);
    const heading = lines.slice(0, 2).find((line, i) => {
      if (i && !/^(?:#{1,6}\s+)?By\s+/iu.test(line.trim())) return false;
      const label = clean(line).replace(/^By\s+/iu, '').split(/\s+(?:\||[-–]|·)\s+/u)[0];
      return normalise(label) === normalise(name);
    });
    const singleSubject = (!!heading || !!competition) && !hasSeparateProfiles(text, { name });
    const member = singleSubject ? publicMemberUrl(url) ?? (heading && namedMember(heading, name)) : null;
    function add(base, speaker, memberUrl) {
      if (!base) return;
      const passage = speaker + ' ' + base.text;
      const proof = { url, matchedName: name, state: base.state, country: base.country, basis: base.basis ?? 'current-base', passage,
        ...(memberUrl && { memberUrl }), ...(singleSubject && { singleSubject: true }) };
      if (!proofs.some(prior => prior.url === url && prior.matchedName === name && prior.passage === passage &&
        prior.memberUrl === memberUrl && prior.state === base.state)) proofs.push(proof);
    }
    if (competition && singleSubject) add(competition, name + ' ·', null);
    for (const line of lines) {
      const original = clean(line);
      const byline = matchedFullName(original, name);
      if (byline && normalise(original).startsWith(normalise(byline) + ' ')) {
        add(personalCountry(original.slice(byline.length).trimStart()), byline, namedMember(line, name) ?? member);
      }
    }
    if (!singleSubject || !heading) continue;
    // Restrict account metadata to the heading area. A later comment or a
    // conference address belongs to its own section, even on a member page.
    for (const line of lines.slice(lines.indexOf(heading) + 1, lines.indexOf(heading) + 6)) {
      const original = clean(line);
      if (/^#|^By\s|^(?:comments?|other profiles|experience|education|activity|posts?|venues?|events?|conferences?|competitions?|concerts?|festivals?|visits?|projects?|company address)\b/iu.test(line.trim())) break;
      if (/^I\s+/u.test(original)) add(personalCountry(original.slice(2)), name + ' · I', member);
      if (member && publicMemberUrl(url) === member) {
        const label = /^((?:Location|Based in|Country of origin)\s*:\s*)(.+)$/iu.exec(original);
        if (!label && !profileKey(url)) continue;
        const location = countryField(label?.[2] ?? original, true);
        if (location) add({ ...location, basis: /^Country of origin/iu.test(original) ? 'stated-origin' : 'current-base',
          text: (label?.[1] ?? '') + location.text }, name + ' ·', member);
      }
    }
  }
  return proofs;
}

function ownedLinks(proof, result) {
  if (!proof.singleSubject) return [];
  const matched = (result.socialLinks ?? []).filter(link => link.status === 'matched');
  return matched.filter(link => normalise(link.matchedName) === normalise(proof.matchedName) &&
    isConfirmedSource(link.sourceUrl, [proof.url]) &&
    !matched.some(other => isConfirmedSource(link.targetUrl, [other.targetUrl]) && !isConfirmedSource(link.sourceUrl, [other.sourceUrl])));
}

function ownershipOrigins(result) {
  const owners = new Map();
  const keyFor = (url, name) => JSON.stringify([url, normalise(name)]);
  for (const proof of result.regionEvidence ?? []) {
    if (proof.singleSubject && proof.state === 'supported') owners.set(keyFor(proof.url, proof.matchedName), proof);
  }
  for (const link of result.socialLinks ?? []) {
    if (link.status !== 'matched') continue;
    // A validated ownership statement also joins credits when country is unknown.
    // Its source URL and named subject establish ownership only.
    const key = keyFor(link.sourceUrl, link.matchedName);
    if (!link.linkPassage || owners.has(key)) continue;
    const owner = { url: link.sourceUrl, matchedName: link.matchedName,
      memberUrl: publicMemberUrl(link.sourceUrl), singleSubject: true };
    if (ownedLinks(owner, result).length) owners.set(key, owner);
  }
  return owners.values();
}

function matchesDestination(source, profile, link) {
  const account = publicMemberUrl(link.targetUrl);
  return isConfirmedSource(source.url, [link.targetUrl]) || Boolean(account && account === profile);
}

// A named original can link to an account whose only useful statement is a
// country. Carry that evidence back even if the account supplies no reveal.
export function linkedCountryProof(source, profile, proof, result) {
  if (!proof.singleSubject || !matchedFullName(source.passage, proof.matchedName) ||
      source.matchedName && normalise(source.matchedName) !== normalise(proof.matchedName)) return false;
  return (result.socialLinks ?? []).some(link => {
    if (link.status !== 'matched' || normalise(link.matchedName) !== normalise(proof.matchedName)) return false;
    const ownerAccount = publicMemberUrl(link.sourceUrl);
    if (!(ownerAccount && ownerAccount === profile) && !isConfirmedSource(source.url, [link.sourceUrl])) return false;
    if (profile && ownerAccount && profile !== ownerAccount) return false;
    if (!matchesDestination(proof, proof.memberUrl, link)) return false;
    return ownedLinks({ url: link.sourceUrl, matchedName: link.matchedName, singleSubject: true }, result).includes(link);
  });
}

export function assessCandidateRegion(group, result) {
  const members = group.rows.flatMap(row => row.sources);
  const accounts = group.regionMembers ?? (group.profile ? [group.profile] : []);
  const confirmed = result.confirmedSourceUrls ?? [];
  const evidence = (result.regionEvidence ?? []).filter(proof => members.some(source => {
    const byline = source.matchedName ?? proof.matchedName;
    if (!matchedFullName(source.passage, byline)) return false;
    if (linkedCountryProof(source, group.profile, proof, result)) return true;
    if (normalise(byline) === normalise(proof.matchedName) &&
        ownedLinks(proof, result).some(link => matchesDestination(source, group.profile, link))) return true;
    if (accounts.length && proof.memberUrl) return accounts.includes(proof.memberUrl);
    if (proof.memberUrl && publicMemberUrl(source.url) === proof.memberUrl) return true;
    if (members.length === 1 && isConfirmedSource(source.url, [proof.url]) && proof.passage &&
        normalise(source.passage).includes(normalise(proof.passage))) return true;
    if (normalise(byline) !== normalise(proof.matchedName) || !proof.singleSubject) return false;
    const samePage = isConfirmedSource(source.url, [proof.url]);
    return samePage || (isConfirmedSource(proof.url, confirmed) && isConfirmedSource(source.url, confirmed));
  }));
  const status = evidence.some(proof => proof.state === 'conflicting') ? 'excluded' :
    evidence.some(proof => proof.state === 'supported') ? 'supported' : 'unverified';
  return { status, sources: evidence };
}

// Join the named owner to their directly linked account independently of
// geography. Only a separate original with a country statement can establish it.
export function mergeSingaporeGroups(groups, result) {
  if (result.requiredCountry !== 'SG') return groups;
  let joined = groups;
  for (const proof of ownershipOrigins(result)) {
    const links = ownedLinks(proof, result);
    const connected = joined.filter(group => group.rows.some(row => row.sources.some(source =>
      (source.matchedName ? normalise(source.matchedName) === normalise(proof.matchedName) : matchedFullName(source.passage, proof.matchedName)) &&
      ((isConfirmedSource(source.url, [proof.url]) && !(group.profile && proof.memberUrl && group.profile !== proof.memberUrl)) ||
       (proof.memberUrl && proof.memberUrl === group.profile) ||
       links.some(link => matchesDestination(source, group.profile, link))))));
    if (connected.length < 2) continue;
    const first = connected[0];
    const regionMembers = [...new Set([proof.memberUrl, ...connected.flatMap(group => group.regionMembers ?? [group.profile]),
      ...links.map(link => publicMemberUrl(link.targetUrl))].filter(Boolean))];
    const summary = { ...first, profile: proof.memberUrl ?? first.profile, regionMembers, rows: [] };
    const retained = new Map();
    for (const group of connected) for (const row of group.rows) {
      const key = normalise(row.passage);
      const existing = retained.get(key);
      if (existing) {
        for (const source of row.sources) if (!existing.sources.some(other => other.url === source.url && other.passage === source.passage)) existing.sources.push(source);
      } else {
        const item = { ...row, sources: [...row.sources] };
        summary.rows.push(item);
        retained.set(key, item);
      }
    }
    joined = joined.flatMap(group => group === first ? [summary] : connected.includes(group) ? [] : [group]);
  }
  return joined;
}

export function singaporeExposureEvidence(item, result, region, selected = []) {
  if (region?.status === 'excluded') return false;
  const assessment = assessCandidateRegion({ rows: [{ sources: [{ ...item, passage: 'By ' + item.matchedName }] }] }, result);
  if (assessment.status === 'excluded') return false;
  if (isConfirmedSource(item.url, result.confirmedSourceUrls)) return true;
  if (selected.length) return selected.some(row => row.sources.some(source => isConfirmedSource(item.url, [source.url])));
  return assessment.status === 'supported';
}
