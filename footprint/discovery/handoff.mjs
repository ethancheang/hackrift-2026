import { publicSourceUrl } from './public-source.mjs';

const verdicts = new Set(['mine', 'wrong-person', 'unsure']);
const scoringCategories = new Set(['employer', 'school']);

// Use a terminal snapshot held by the session owner. Only the verdicts come
// from the player. The originals and the claims stay bound to the session.
export function prepareHandoff(state, reviews = {}) {
  if (!['complete', 'incomplete'].includes(state?.status)) throw new Error('Finish the search before reviewing it.');
  if (!reviews || typeof reviews !== 'object' || Array.isArray(reviews)) throw new Error('Supply verdicts by finding ID.');
  const ids = new Set(state.findings.map(finding => finding.id));
  for (const [id, verdict] of Object.entries(reviews)) {
    if (!ids.has(id) || !verdicts.has(verdict)) throw new Error('Unknown finding or review decision.');
  }
  const scoreInputs = [];
  const findings = state.findings.map(finding => {
    const review = Object.hasOwn(reviews, finding.id) ? reviews[finding.id] : 'unreviewed';
    const sources = finding.sources;
    const eligibleForScoring = state.mode === 'live' && review === 'mine' && sources.length > 0 &&
      sources.every(source => publicSourceUrl(source.url) && typeof source.passage === 'string' && source.passage.trim());
    if (eligibleForScoring) {
      const [primary] = sources;
      scoreInputs.push({
        id: finding.id, category: scoringCategories.has(finding.category) ? finding.category : 'other',
        discoveryCategory: finding.category, claim: finding.claim,
        sourceUrl: primary.url, sourceType: primary.source || new URL(primary.url).hostname,
        confidence: 1, confidenceBasis: 'player-confirmed', sources: structuredClone(sources),
      });
    }
    return { ...structuredClone(finding), review, eligibleForScoring };
  });
  return { sessionId: state.sessionId, mode: state.mode, status: state.status, reason: state.reason ?? null, findings, scoreInputs };
}
