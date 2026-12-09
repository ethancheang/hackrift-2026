import { matchedFullName, visibleText } from './full-name.mjs';
import { publicSourceUrl, isPeopleDirectory } from './public-source.mjs';
import { hasSeparateProfiles, publicMemberUrl } from './review-passage.mjs';
import { isConfirmedSource } from './confirmed-sources.mjs';
import { profileKey } from './profile.mjs';

const locationVerb = /^(?:(?:is|am) (?:currently |now )?(?:based|living|resident) in|(?:currently |now )?(?:lives?|resides?) in)\s+/iu;
const place = /^(Singapore)(?=$|[.!?,;|]|\s+(?:and (?:works?|studies|I)|where)\b)/iu;
const regions = new Intl.DisplayNames('en-GB', { type: 'region', fallback: 'none' });
const foreignPlaces = new Set(['uk', 'usa', 'us', 'london', 'kuala lumpur', 'new york', 'sydney', 'tokyo']);
for (const first of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') for (const second of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') {
  const country = regions.of(first + second);
  if (country && country !== 'Singapore') foreignPlaces.add(country.toLowerCase());
}
const foreignBase = text => foreignPlaces.has(text.split(/[.,;|!]/u, 1)[0].trim().toLowerCase());
const normalise = text => text.normalize('NFC').trim().replace(/\s+/gu, ' ').toLowerCase();

// Only store the country-level statement. Unrelated details in the sentence,
// neighbouring contributors, and event locations do not belong in the proof.
function currentBase(predicate) {
  if (/\?|\b(?:formerly|previously|until|no longer|used to|but now|on behalf of)\b/iu.test(predicate)) return null;
  const descriptor = /^(?:is |am )?(?:a |an )?(Singapore[- ]based)\s+(?:artist|athlete|author|consultant|designer|developer|director|engineer|founder|musician|professional|researcher|student|writer)\b/iu.exec(predicate);
  if (descriptor) return { text: descriptor[0], state: 'supported' };
  const verb = locationVerb.exec(predicate);
  if (!verb) return null;
  const remainder = predicate.slice(verb[0].length);
  const local = place.exec(remainder);
  if (local) {
    if (/^(?:,?\s*(?:and|or)\s+)(?!works?\b|studies\b|I\b)/iu.test(remainder.slice(local[0].length))) return null;
    return { text: verb[0] + local[0], state: 'supported' };
  }
  if (foreignBase(remainder)) return { state: 'conflicting' };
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
  const proofs = [];
  for (const name of names) {
    const heading = lines.slice(0, 2).find((line, i) => {
      if (i && !/^(?:#{1,6}\s+)?By\s+/iu.test(line.trim())) return false;
      const label = clean(line).replace(/^By\s+/iu, '').split(/\s+(?:\||[-–]|·)\s+/u)[0];
      return normalise(label) === normalise(name);
    });
    const singleSubject = !!heading && !hasSeparateProfiles(text, { name });
    const member = singleSubject ? publicMemberUrl(url) ?? namedMember(heading, name) : null;
    function add(base, speaker, memberUrl) {
      if (!base) return;
      const passage = base.state === 'conflicting' ? undefined : speaker + ' ' + base.text;
      const proof = { url, matchedName: name, state: base.state, ...(passage && { passage }),
        ...(memberUrl && { memberUrl }), ...(singleSubject && { singleSubject: true }) };
      if (!proofs.some(prior => prior.url === url && prior.matchedName === name && prior.passage === passage &&
        prior.memberUrl === memberUrl && prior.state === base.state)) proofs.push(proof);
    }
    for (const line of lines) {
      const original = clean(line);
      const byline = matchedFullName(original, name);
      if (byline && normalise(original).startsWith(normalise(byline) + ' ')) {
        add(currentBase(original.slice(byline.length).trimStart()), byline, namedMember(line, name) ?? member);
      }
    }
    if (!singleSubject) continue;
    // Restrict account metadata to the heading area. A later comment or a
    // conference address belongs to its own section, even on a member page.
    for (const line of lines.slice(lines.indexOf(heading) + 1, lines.indexOf(heading) + 6)) {
      const original = clean(line);
      if (/^#|^By\s|^(?:comments?|other profiles|experience|education|activity|posts?|venues?|events?|conferences?|competitions?|concerts?|festivals?|visits?|projects?|company address)\b/iu.test(line.trim())) break;
      if (/^I\s+/u.test(original)) add(currentBase(original.slice(2)), 'I', member);
      if (member && publicMemberUrl(url) === member) {
        const label = /^(?:Location|Based in)\s*:\s*(.+)$/iu.exec(original)?.[1];
        const where = label || original;
        if ((label || profileKey(url)) && /^Singapore(?:,\s*Singapore)?\.?$/iu.test(where)) {
          add({ state: 'supported', text: original }, name + ' ·', member);
        } else if (label && foreignBase(label)) add({ state: 'conflicting' }, name, member);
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

function matchesDestination(source, profile, link) {
  const account = publicMemberUrl(link.targetUrl);
  return isConfirmedSource(source.url, [link.targetUrl]) || Boolean(account && account === profile);
}

export function singaporeGroupEvidence(group, result) {
  const members = group.rows.flatMap(row => row.sources);
  const accounts = group.regionMembers ?? (group.profile ? [group.profile] : []);
  const confirmed = result.confirmedSourceUrls ?? [];
  const evidence = (result.regionEvidence ?? []).filter(proof => members.some(source => {
    const byline = source.matchedName ?? proof.matchedName;
    if (!matchedFullName(source.passage, byline)) return false;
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
  return evidence.some(proof => proof.state === 'conflicting') ? [] : evidence.filter(proof => proof.state === 'supported');
}

// Each joined account is directly owned by the named subject of the regional
// original. An unrelated namesake does not inherit the country or the credit.
export function mergeSingaporeGroups(groups, result) {
  if (result.requiredCountry !== 'SG') return groups;
  let joined = groups;
  for (const proof of result.regionEvidence ?? []) {
    if (!proof.singleSubject || proof.state !== 'supported') continue;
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

export function singaporeExposureEvidence(item, result, region) {
  const regionEvidence = region?.sources?.length ? region.sources :
    (result?.regionEvidence ?? []).filter(proof => isConfirmedSource(item.url, [proof.url]));
  return singaporeGroupEvidence({ rows: [{ sources: [{ ...item, passage: 'By ' + item.matchedName }] }] },
    { regionEvidence, confirmedSourceUrls: result?.confirmedSourceUrls }).length > 0;
}
