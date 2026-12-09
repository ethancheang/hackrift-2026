import { collectCandidates } from './evidence-ranking.mjs';
import { eligiblePublicPassage, isPublicFindingCategory, normaliseClaim } from './discover.mjs';
import { containsFullName, findingNamesSubject, visibleText } from './full-name.mjs';
import { publicSourceUrl } from './public-source.mjs';
import { publicMemberUrl } from './review-passage.mjs';

const directory = /(?:^|\.)(?:signalhire\.com|rocketreach\.co|contactout\.com|zoominfo\.com|leadiq\.com|lusha\.com|theorg\.com|exa\.ai|elitetrackr\.com|velocitra\.com)$/iu;
const noise = /\?|\b(?:image|quick facts|profile search|on average|total professional experience|peers at other companies|minimum period of employment|how has|sign in|login|password|diagnosis|private|gossip)\b|\b\d{1,2}[ -.](?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[ -.](?:19|20)\d{2}\b/iu;
const activity = /^(?:(?:is|was|serves as|served as|works as|worked as|is currently|was formerly) (?:an? |the )?(?:[\p{L}’'-]+ ){0,5}(?:director|lead|manager|officer|engineer|founder|president|researcher|lecturer|professor)\b|(?:worked|studied|graduated|spoke|competed|presented|organised|created|designed|built|developed|co-founded|published|authored|won|served|joined|participated)\b)/iu;

function acceptable(source, name) {
  if (!publicSourceUrl(source?.url) || directory.test(new URL(source.url).hostname)) return false;
  const text = visibleText(source.passage ?? '');
  return containsFullName(text, name) && eligiblePublicPassage(text) && !noise.test(text);
}

function explicitCredit(source, name) {
  if (!acceptable(source, name)) return false;
  const text = visibleText(source.passage).trim().replace(/^#+\s*|\*\*/gu, '');
  if (!text.toLowerCase().startsWith(name.toLowerCase() + ' ')) return false;
  return activity.test(text.slice(name.length).trimStart());
}

// Unreviewed page fragments must explicitly credit the named subject. A human
// reviewer can also verify named speaker rows and bylines against the original.
export function rosterEvidence(evidence, name) {
  return { ...evidence,
    matchesForReview: (evidence.matchesForReview ?? []).filter(source => explicitCredit(source, name)),
    findings: (evidence.findings ?? []).filter(finding =>
      isPublicFindingCategory(finding.category) && !['interest', 'anecdote'].includes(finding.category) &&
      findingNamesSubject(finding, name) && eligiblePublicPassage(finding.claim) && !noise.test(finding.claim) &&
      finding.sources.every(source => acceptable(source, name))),
  };
}

// Only the local roster reviewer supplies reviewedOriginal and memberUrl. The
// claim is the reviewer's reading of the source; citations keep the exact text.
export function rosterCandidateGroups(evidence, name) {
  const accepted = rosterEvidence(evidence, name);
  const groups = collectCandidates({ ...accepted, findings: accepted.findings.filter(f => !f.reviewedOriginal) }, name, 'live');
  for (const finding of accepted.findings.filter(f => f.reviewedOriginal)) {
    const sources = finding.sources.map(({ url, passage }) => ({ url, passage, source: new URL(url).hostname }));
    const members = [...new Set(finding.sources.map(s => publicMemberUrl(s.memberUrl ?? s.url)).filter(Boolean))];
    if (members.length > 1) continue;
    const profile = members[0] ?? null;
    let group = groups.find(g => profile ? g.profile === profile : !g.profile &&
      g.rows.some(row => row.sources.some(s => sources.some(source => source.url === s.url))));
    if (!group) {
      group = { profile, rows: [] };
      groups.push(group);
    }
    if (finding.sources.every(s => s.singleSubject === true)) group.reviewedBiography = true;
    const key = normaliseClaim(finding.claim);
    const row = group.rows.find(item => normaliseClaim(item.passage) === key);
    if (row) {
      for (const source of sources) {
        if (!row.sources.some(s => s.url === source.url && s.passage === source.passage)) row.sources.push(source);
      }
    } else {
      group.rows.push({ passage: finding.claim, category: finding.category, verified: true, sources });
    }
  }
  return groups;
}
