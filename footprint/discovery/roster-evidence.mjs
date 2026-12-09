import { collectCandidates } from './evidence-ranking.mjs';
import { eligiblePublicPassage, isPublicFindingCategory, normaliseClaim } from './discover.mjs';
import { containsFullName, findingNamesSubject, matchedFullName, visibleText } from './full-name.mjs';
import { publicSourceUrl } from './public-source.mjs';
import { publicMemberUrl } from './review-passage.mjs';
import { publishedWorkCredit, unsuitableWorkSource } from './work-credit.mjs';

const noise = /\?|\b(?:image|quick facts|profile search|on average|total professional experience|peers at other companies|minimum period of employment|how has|sign in|login|password|diagnosis|private|gossip)\b|\b\d{1,2}[ -.](?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[ -.](?:19|20)\d{2}\b/iu;
const activity = /^(?:(?:is|was|serves as|served as|works as|worked as|is currently|was formerly) (?:an? |the )?(?:[\p{L}’'-]+ ){0,5}(?:director|lead|manager|officer|engineer|founder|president|researcher|lecturer|professor)\b|(?:worked|studied|graduated|spoke|competed|presented|organised|created|designed|built|developed|co-founded|published|authored|won|served|joined|participated)\b)/iu;

function acceptable(source, name, reviewed = false) {
  if (unsuitableWorkSource(source)) return false;
  const text = visibleText(source.passage ?? '');
  return containsFullName(text, name) && eligiblePublicPassage(text, { maxLength: reviewed ? 1200 : 450 }) && !noise.test(text);
}

function explicitCredit(source, name) {
  if (!acceptable(source, name)) return false;
  if (publishedWorkCredit(source, name)) return true;
  const text = visibleText(source.passage).trim().replace(/^#+\s*|\*\*/gu, '');
  if (!text.toLowerCase().startsWith(name.toLowerCase() + ' ')) return false;
  return activity.test(text.slice(name.length).trimStart());
}

// An editor may identify a person across originals after checking the cited
// biography. Keep that evidence distinct from the source for the finding.
function biographyProof(source, name) {
  const proof = source.identityEvidence;
  if (!proof || !acceptable({ url: proof.url, passage: proof.namePassage }, name)) return null;
  if (proof.url === source.url) return proof;
  if (proof.link && typeof proof.link.label === 'string' && proof.link.label.trim() &&
      publicSourceUrl(proof.link.target) && proof.link.target === source.url) return proof;
  const credit = proof.sharedCredit;
  if (typeof credit !== 'string' || credit.trim().length < 3 ||
      /^(?:director|engineer|manager|university|school|college|student|researcher|speaker|project|Singapore)$/iu.test(credit)) return null;
  const support = proof.sourcePassage ?? source.passage;
  if (!acceptable({ url: source.url, passage: support }, name) ||
      !eligiblePublicPassage(proof.bioPassage ?? '') || noise.test(proof.bioPassage)) return null;
  return containsFullName(proof.bioPassage, credit) && containsFullName(support, credit) ? proof : null;
}

function linkReviewedBiographies(groups, proofs) {
  const owner = new Map(groups.map(group => [group, new Set([group])]));
  for (const owners of proofs.values()) {
    const members = new Set([...owners].flatMap(group => [...owner.get(group)]));
    for (const group of members) owner.set(group, members);
  }
  const seen = new Set();
  return groups.flatMap(group => {
    const members = owner.get(group);
    const profiles = new Set([...members].map(member => member.profile).filter(Boolean));
    if (members.size === 1 || profiles.size > 1) return [group];
    if (seen.has(members)) return [];
    seen.add(members);
    return [{ profile: [...profiles][0] ?? null, reviewedBiography: true,
      rows: groups.filter(member => members.has(member)).flatMap(member => member.rows) }];
  });
}

// Unreviewed page fragments must explicitly credit the named subject. A human
// reviewer can also verify named speaker rows and bylines against the original.
export function rosterEvidence(evidence, name, nameVariants = [name]) {
  return { ...evidence,
    matchesForReview: (evidence.matchesForReview ?? []).filter(source => nameVariants.some(form => explicitCredit(source, form))),
    findings: (evidence.findings ?? []).filter(finding =>
      isPublicFindingCategory(finding.category) && (evidence.reviewFocus === 'personal' || !['interest', 'anecdote'].includes(finding.category)) &&
      nameVariants.some(form => findingNamesSubject(finding, form) &&
        finding.sources.every(source => acceptable(source, form, finding.reviewedOriginal === true))) &&
      eligiblePublicPassage(finding.claim) && !noise.test(finding.claim)),
  };
}

export function originalSliceKey(source) {
  return JSON.stringify([source.url, source.passage, source.matchedName?.normalize('NFC').toLowerCase() ?? '']);
}

function indexOriginals(groups) {
  const originals = new Map();
  for (const group of groups) for (const row of group.rows) for (const source of row.sources) {
    const key = originalSliceKey(source);
    if (!originals.has(key)) originals.set(key, []);
    originals.get(key).push({ group, row, source });
  }
  return originals;
}

// Only the local roster reviewer supplies reviewedOriginal and memberUrl. The
// claim is the reviewer's reading of the source; citations keep the exact text.
export function rosterCandidateGroups(evidence, name, nameVariants, approvedAlias) {
  const accepted = rosterEvidence(evidence, name, nameVariants);
  const raw = { ...accepted, findings: accepted.findings.filter(f => !f.reviewedOriginal) };
  const groups = collectCandidates(raw, name, 'live', nameVariants?.filter(form => form !== approvedAlias));
  if (approvedAlias) {
    for (const group of collectCandidates(raw, approvedAlias, 'live', [approvedAlias])) {
      const linked = group.profile && groups.find(other => other.profile === group.profile);
      if (linked) linked.rows.push(...group.rows);
      else groups.push(group);
    }
  }
  const automatic = indexOriginals(groups);
  const proofs = new Map();
  for (const finding of accepted.findings.filter(f => f.reviewedOriginal)) {
    const bylines = nameVariants?.map(form => matchedFullName(finding.claim, form)).filter(Boolean);
    if (bylines && bylines.length !== 1) continue;
    const byline = bylines?.[0];
    if (byline && finding.sources.some(source => nameVariants.filter(form => containsFullName(source.passage, form)).length !== 1 ||
      !containsFullName(source.passage, byline))) continue;
    const sources = finding.sources.map(source => {
      const { url, passage } = source;
      const identityEvidence = biographyProof(source, byline || name);
      return { url, passage, source: new URL(url).hostname, ...(identityEvidence && { identityEvidence }),
        ...(byline && { matchedName: matchedFullName(passage, byline) }) };
    });
    const members = [...new Set(finding.sources.map(s => publicMemberUrl(s.memberUrl ?? s.url)).filter(Boolean))];
    if (members.length > 1) continue;
    const sameSlices = sources.flatMap(source => automatic.get(originalSliceKey(source)) ?? []);
    const linked = new Set(sameSlices.map(copy => copy.group.profile).filter(Boolean));
    const profile = members[0] ?? (linked.size === 1 ? [...linked][0] : null);
    let group = groups.find(g => profile ? g.profile === profile : !g.profile &&
      g.rows.some(row => (!byline || row.matchedName?.toLowerCase() === byline.toLowerCase()) &&
        row.sources.some(s => sources.some(source => source.url === s.url))));
    if (!group) {
      group = { profile, rows: [] };
      groups.push(group);
    }
    if (finding.sources.every(s => s.singleSubject === true)) group.reviewedBiography = true;
    for (const { identityEvidence } of sources) {
      if (!identityEvidence) continue;
      const key = JSON.stringify([identityEvidence.url, identityEvidence.namePassage]);
      if (!proofs.has(key)) proofs.set(key, new Set());
      proofs.get(key).add(group);
    }
    const key = normaliseClaim(finding.claim);
    const row = group.rows.find(item => normaliseClaim(item.passage) === key);
    if (row) {
      row.category = finding.category;
      row.verified = true;
      if (byline && profile) row.memberUrl = profile;
      for (const source of sources) {
        const existing = row.sources.find(s => originalSliceKey(s) === originalSliceKey(source));
        if (existing) Object.assign(existing, source);
        else row.sources.push(source);
      }
    } else {
      group.rows.push({ passage: finding.claim, category: finding.category, verified: true, sources,
        ...(byline && { matchedName: byline }), ...(byline && profile && { memberUrl: profile }) });
    }
    // A reviewed summary can express the same quoted credit in different words.
    // Transfer only the matching citation; other excerpts on that page might
    // refer to a namesake. Conflicting member links retain their separate credits.
    for (const copy of sameSlices) {
      if (row === copy.row || linked.size > 1 || (copy.group.profile && copy.group.profile !== profile)) continue;
      copy.row.sources = copy.row.sources.filter(source => source !== copy.source);
      if (!copy.row.sources.length) copy.group.rows = copy.group.rows.filter(other => other !== copy.row);
    }
  }
  return linkReviewedBiographies(groups.filter(group => group.rows.length), proofs);
}
