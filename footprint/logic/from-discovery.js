// Turn a discovery hand-off into findings rank() can score.
// This module does not import the discovery pipeline. It reads plain objects.

import { validateFinding } from '../shared/findings.js';

/**
 * Input. A plain object in the shape `prepareHandoff` returns, plus the
 * player-memory lists the session audit keeps beside that object.
 *
 * prepareHandoff(state, reviews) returns:
 * {
 *   sessionId: string,
 *   mode: 'live' | 'fictional',
 *   status: 'complete' | 'incomplete',
 *   reason: string | null,          // 'wrong-person' when the profile was dismissed
 *   findings: DiscoveryFinding[],
 *   scoreInputs: ScoreInput[]        // live + review 'mine' only; confidence is always 1
 * }
 *
 * DiscoveryFinding (session finding, with the review fields prepareHandoff adds):
 * {
 *   id: string,
 *   category: string,                // discovery category, not a ranker category
 *   claim: string,
 *   attribution?: 'direct' | 'provisional',
 *   review?: 'mine' | 'wrong-person' | 'unsure' | 'unreviewed',
 *   eligibleForScoring?: boolean,
 *   playerConfirmedSource?: boolean,
 *   dialogueReason?: string,         // 'offline-fixture' on a fictional reveal
 *   sources: { url: string, source?: string, passage?: string, exposure?: string, selfDisclosure?: boolean }[]
 * }
 *
 * ScoreInput, present only for an accepted live finding:
 * {
 *   id, claim, sourceUrl, sourceType, sources,
 *   category: 'employer' | 'school' | 'other',
 *   discoveryCategory: string,
 *   confidence: 1,
 *   confidenceBasis: 'player-confirmed'
 * }
 *
 * Player memory is not inside prepareHandoff. The audit stores it separately.
 * Pass it on the same object when you have the audit:
 * {
 *   selfExposures?: { kind: 'email' | 'birthday', matchedName?: string, url: string,
 *                     playerConfirmedSource?: boolean, value?: string }[],
 *   socialLinks?: { sourceUrl: string, targetUrl: string, matchedName?: string,
 *                   linkPassage?: string, status?: 'matched' | 'unresolved' | 'unavailable' | 'ambiguous-owner' }[]
 * }
 * `value` on a self-exposure is ignored. The audit's real entries store kind and
 * URL only. Email and birthday discoveries never become findings upstream.
 *
 * Kinds this adapter handles:
 * - selfExposure birthday -> dob; selfExposure email -> contact
 * - public_contact (email address and phone number, already masked) -> contact
 * - employer, and a contribution that states a workplace or role -> employer
 * - school, and a contribution that states study at an institution -> school
 * - a stated course or degree -> course
 * - anecdote photo or picture -> photo
 * - anecdote "with family", or a family-relationship exposure note -> family
 * - community, interest, or anecdote that states a hobby, club, or sport on a
 *   recurring time and in a place -> routine
 * - a neighbourhood, estate, block, or "lives near" claim -> home_area
 * - socialLinks status 'matched' -> social_handle
 * - project, talk, publication, creative, public-mention, athletics listings,
 *   and pastimes with no schedule -> other
 *
 * Output:
 * {
 *   findings: { id, category, claim, sourceUrl, sourceType, confidence }[],
 *   skipped: { item, reason }[]
 * }
 * Every emitted finding passes validateFinding. Fixture URLs (`fixture:`),
 * dialogueReason `offline-fixture`, mode `fictional`, and a player verdict of
 * `wrong-person` (also the words `not me` / `not-me`) are skipped, not scored.
 *
 * Confidence uses the hand-off's own evidence, not the flat 1 on scoreInputs:
 * - 1   player confirmed: review `mine`, playerConfirmedSource, or confidenceBasis `player-confirmed`
 * - 0.8 pipeline verified: attribution `direct`, or a social link whose status is `matched`
 * - 0.4 unverified: provisional, unreviewed, unsure, or an unconfirmed exposure
 * An explicit `unsure` stays at 0.4 even when attribution is `direct`.
 * A per-finding review wins over a scoreInput. `unreviewed` does not become 1.
 */

const PLAYER_CONFIRMED = 1;
const PIPELINE_VERIFIED = 0.8;
const UNVERIFIED = 0.4;

const ACTIVITY = /\b(?:hobby|pastime|club|sport|futsal|badminton|tennis|football|basketball|volleyball|rugby|archery|running|marathon|cycling|swimming|gym|train(?:s|ing|ed)?|practice|practise|chess|hiking|pottery|guitar|piano|yoga|dance)\b/iu;
const RECURRING = /\b(?:every|each|weekly|nightly|most)\b|\b(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)s?\b|\b(?:mornings|evenings|nights)\b|\b\d{1,2}(?::\d{2})?\s*(?:am|pm)\b/iu;
const PLACE = /(?:^|\s)(?:at|in|near|from)\s+(?:the\s+)?\p{Lu}|\bfrom home\b|\bat home\b/u;
const HOME = /\b(?:neighbourhoods?|neighborhoods?|housing estate|lives? near|stays? near|home area)\b|\bblock\s+\d+\b/iu;
const WORK = /\b(?:works?|worked|interns?|interned) (?:for|at|with)\b|\b(?:is|was) an? (?:[\p{L}'’-]+ ){0,6}(?:at|for)\b/iu;
const SCHOOL_TEXT = /\b(?:stud(?:y|ies|ied|ying) at|graduated from|enrolled at)\b/iu;
const INSTITUTION = /\b(?:university|institute|polytechnic|school|college|academy)\b/iu;
const NOT_ME = new Set(['wrong-person', 'not me', 'not-me']);

function asArray(value) {
  return Array.isArray(value) ? value : [];
}

function reviewOf(finding) {
  return typeof finding?.review === 'string' ? finding.review.trim().toLowerCase() : '';
}

function isFixtureUrl(url) {
  return typeof url === 'string' && url.trim().startsWith('fixture:');
}

function hostname(url) {
  try {
    return new URL(url).hostname;
  } catch {
    return '';
  }
}

function leaksContact(url) {
  return typeof url === 'string' && (/[\w.+%-]+@[\w.-]+\.[A-Za-z]{2,}/u.test(url)
    || /(?:tel(?:ephone)?|sms|whatsapp|mobile|phone|dob|birthdate)[=/:_-]/iu.test(url)
    || /\+\d(?:[ ().-]*\d){6,}/u.test(url));
}

function maskClaim(text, category) {
  if (typeof text !== 'string') return '';
  let claim = text
    .replace(/[\w.+%-]+@[\w.-]+\.[A-Za-z]{2,}/gu, '[email address hidden]')
    .replace(/(\b(?:my (?:personal )?(?:mobile|phone|telephone)(?: number)? (?:is|was)|call me (?:at|on))\s+)(\+?\d(?:[\d() .-]*\d){7,14})/giu, '$1[phone number hidden]');
  if (category === 'dob' || /\bbirth/iu.test(claim)) {
    const month = 'Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?';
    const day = '(?:0?[1-9]|[12]\\d|3[01])(?:st|nd|rd|th)?';
    const date = new RegExp(`(?:${day}\\s+(?:${month})|(?:${month})\\s+${day})(?:\\s*,?\\s*(?:19|20)\\d{2})?`, 'giu');
    claim = claim.replace(date, '[birthday hidden]');
  }
  return claim.replace(/[ \t]{2,}/gu, ' ').trim();
}

function noteText(finding) {
  return asArray(finding?.sources).map(source => source?.exposure).filter(note => typeof note === 'string').join(' ');
}

function isCourse(claim) {
  return /\b(?:bachelor|masters?|diploma|phd|undergraduate|postgraduate|degree)\b/iu.test(claim)
    || /\b(?:stud(?:y|ies|ied|ying)|enrolled in|majoring in)\b[^.]{0,80}\b(?:course|programme|program)\b/iu.test(claim)
    || /\b(?<!of )course\b/iu.test(claim);
}

function isBirthdayClaim(claim) {
  if (/\b(?:sister|brother|mother|father|mum|dad|parent|friend) was born\b/iu.test(claim)) return false;
  return /\b(?:my birthday|birthday is|date of birth|i was born|was born on)\b/iu.test(claim);
}

function isContactClaim(claim) {
  return /[\w.+%-]+@[\w.-]+\.[A-Za-z]{2,}/u.test(claim)
    || /\[(?:email address|phone number) hidden\]/iu.test(claim)
    || /\b(?:my (?:personal )?(?:e-?mail|mobile|phone|telephone)|e-?mail me at|call me (?:at|on))\b/iu.test(claim);
}

/**
 * Map one discovery category and claim onto a ranker category.
 * @param {string} category
 * @param {string} claim
 * @param {string} note
 * @returns {import('../shared/findings.js').Category}
 */
function categoryFor(category, claim, note) {
  if (category === 'public_contact' || isContactClaim(claim)) return 'contact';
  if (category === 'employer' || category === 'school') return category;
  if (category === 'dob' || category === 'contact' || category === 'photo' || category === 'family'
    || category === 'routine' || category === 'home_area' || category === 'course'
    || category === 'social_handle' || category === 'full_name') return category;
  if ((category === 'anecdote' || /\b(?:photo|picture)\b/iu.test(note)) && /\b(?:photo|picture)\b/iu.test(claim + ' ' + note)) return 'photo';
  if (/\bfamily relationship\b/iu.test(note) || (category === 'anecdote' && /\bwith family\b/iu.test(claim))) return 'family';
  if (isBirthdayClaim(claim)) return 'dob';
  const hobby = category === 'community' || category === 'interest' || ACTIVITY.test(claim);
  if (hobby && RECURRING.test(claim) && PLACE.test(claim)) return 'routine';
  if (HOME.test(claim)) return 'home_area';
  if (isCourse(claim) && category !== 'project' && category !== 'talk' && category !== 'publication' && category !== 'creative') return 'course';
  if (['contribution', 'public-mention', 'anecdote', 'interest'].includes(category) && SCHOOL_TEXT.test(claim) && INSTITUTION.test(claim)) return 'school';
  if (['contribution', 'public-mention', 'anecdote'].includes(category) && WORK.test(claim)) return 'employer';
  return 'other';
}

function confidenceFor(finding, scoreInput, verified) {
  const review = reviewOf(finding);
  if (review === 'mine') return PLAYER_CONFIRMED;
  if (review === 'unsure') return UNVERIFIED;
  if (review === 'unreviewed') return finding?.attribution === 'direct' ? PIPELINE_VERIFIED : UNVERIFIED;
  if (finding?.playerConfirmedSource === true || scoreInput?.confidenceBasis === 'player-confirmed') return PLAYER_CONFIRMED;
  if (verified || finding?.attribution === 'direct') return PIPELINE_VERIFIED;
  return UNVERIFIED;
}

function urlsOf(finding, scoreInput) {
  const urls = asArray(finding?.sources).map(source => source?.url);
  if (typeof scoreInput?.sourceUrl === 'string') urls.push(scoreInput.sourceUrl);
  return urls;
}

function isOffline(handoff, finding, scoreInput) {
  if (handoff?.mode === 'fictional' || handoff?.reason === 'offline-fixture') return true;
  if (finding?.dialogueReason === 'offline-fixture' || finding?.reason === 'offline-fixture') return true;
  return urlsOf(finding, scoreInput).some(isFixtureUrl);
}

function isRejected(handoff, finding) {
  if (handoff?.reason === 'wrong-person' || NOT_ME.has(typeof handoff?.reason === 'string' ? handoff.reason.trim().toLowerCase() : '')) return true;
  return NOT_ME.has(reviewOf(finding));
}

function emit(findings, skipped, seen, item, draft) {
  if (typeof draft.id !== 'string' || seen.has(draft.id)) {
    skipped.push({ item, reason: draft.id && seen.has(draft.id) ? 'duplicate' : 'invalid finding: id must be a non-empty string' });
    return;
  }
  const validation = validateFinding(draft);
  if (!validation.ok) {
    skipped.push({ item, reason: `invalid finding: ${validation.errors.join('; ')}` });
    return;
  }
  seen.add(draft.id);
  findings.push(draft);
}

function sourceOf(finding, scoreInput) {
  const source = asArray(finding?.sources)[0];
  const sourceUrl = typeof source?.url === 'string' && source.url.trim()
    ? source.url.trim()
    : (typeof scoreInput?.sourceUrl === 'string' ? scoreInput.sourceUrl.trim() : '');
  const named = typeof source?.source === 'string' && source.source.trim()
    ? source.source.trim()
    : (typeof scoreInput?.sourceType === 'string' ? scoreInput.sourceType.trim() : '');
  return { sourceUrl, sourceType: named || hostname(sourceUrl) };
}

function emitRecord(findings, skipped, seen, handoff, item, { id, category, claim, finding, scoreInput, verified = false }) {
  if (isOffline(handoff, finding ?? item, scoreInput)) {
    skipped.push({ item, reason: 'offline-fixture' });
    return;
  }
  if (isRejected(handoff, finding ?? item)) {
    skipped.push({ item, reason: 'not-me' });
    return;
  }
  const safeClaim = maskClaim(claim, category);
  if (!safeClaim) {
    skipped.push({ item, reason: 'empty-claim' });
    return;
  }
  const { sourceUrl, sourceType } = sourceOf(finding ?? {}, scoreInput);
  if (leaksContact(sourceUrl) || urlsOf(finding, scoreInput).some(leaksContact)) {
    skipped.push({ item, reason: 'unsafe-url' });
    return;
  }
  emit(findings, skipped, seen, item, {
    id,
    category,
    claim: safeClaim,
    sourceUrl,
    sourceType,
    confidence: confidenceFor(finding, scoreInput, verified),
  });
}

function discoveryCategory(finding, scoreInput) {
  if (typeof finding?.category === 'string' && finding.category.trim()) return finding.category.trim();
  if (typeof scoreInput?.discoveryCategory === 'string' && scoreInput.discoveryCategory.trim()) return scoreInput.discoveryCategory.trim();
  if (typeof scoreInput?.category === 'string' && scoreInput.category.trim()) return scoreInput.category.trim();
  return '';
}

function emitDiscoveryFinding(findings, skipped, seen, handoff, finding, scoreInput) {
  const categoryName = discoveryCategory(finding, scoreInput);
  const claim = typeof finding?.claim === 'string' ? finding.claim : scoreInput?.claim;
  emitRecord(findings, skipped, seen, handoff, finding ?? scoreInput, {
    id: typeof finding?.id === 'string' && finding.id.trim() ? finding.id : scoreInput?.id,
    category: categoryFor(categoryName, typeof claim === 'string' ? claim : '', noteText(finding)),
    claim,
    finding,
    scoreInput,
  });
}

function emitExposure(findings, skipped, seen, handoff, exposure) {
  const kind = exposure?.kind;
  if (kind !== 'birthday' && kind !== 'email') {
    skipped.push({ item: exposure, reason: 'unsupported-kind' });
    return;
  }
  const url = typeof exposure.url === 'string' ? exposure.url : '';
  emitRecord(findings, skipped, seen, handoff, exposure, {
    id: `self-${kind}-${url}`,
    category: kind === 'birthday' ? 'dob' : 'contact',
    claim: kind === 'birthday' ? 'A signed page discloses a birthday.' : 'A signed page discloses an email address.',
    finding: { playerConfirmedSource: exposure.playerConfirmedSource === true, sources: [{ url }] },
    scoreInput: null,
  });
}

function emitSocial(findings, skipped, seen, handoff, link) {
  if (link?.status !== 'matched') {
    skipped.push({ item: link, reason: 'unmatched-profile' });
    return;
  }
  const passage = typeof link.linkPassage === 'string' ? link.linkPassage.trim() : '';
  emitRecord(findings, skipped, seen, handoff, link, {
    id: `social-${link.targetUrl ?? ''}`,
    category: 'social_handle',
    claim: passage ? `A public page links this social profile: ${passage}.` : 'A public page links this social profile.',
    finding: { sources: [{ url: link.targetUrl }, { url: link.sourceUrl }] },
    scoreInput: null,
    verified: true,
  });
}

/**
 * Map a discovery hand-off onto ranker findings.
 * The input object is not modified.
 * @param {object} [handoff]
 * @returns {{ findings: import('../shared/findings.js').Finding[], skipped: { item: unknown, reason: string }[] }}
 */
export function fromDiscovery(handoff) {
  const findings = [];
  const skipped = [];
  if (!handoff || typeof handoff !== 'object' || Array.isArray(handoff)) return { findings, skipped };
  const seen = new Set();
  const inputs = new Map();
  for (const input of asArray(handoff.scoreInputs)) {
    if (typeof input?.id === 'string') inputs.set(input.id, input);
  }

  if (Array.isArray(handoff.findings)) {
    const covered = new Set();
    for (const finding of handoff.findings) {
      covered.add(finding?.id);
      emitDiscoveryFinding(findings, skipped, seen, handoff, finding, inputs.get(finding?.id));
    }
    for (const input of asArray(handoff.scoreInputs)) {
      if (!covered.has(input?.id)) emitDiscoveryFinding(findings, skipped, seen, handoff, null, input);
    }
  } else {
    for (const input of asArray(handoff.scoreInputs)) emitDiscoveryFinding(findings, skipped, seen, handoff, null, input);
  }
  for (const exposure of asArray(handoff.selfExposures)) emitExposure(findings, skipped, seen, handoff, exposure);
  for (const link of asArray(handoff.socialLinks)) emitSocial(findings, skipped, seen, handoff, link);
  return { findings, skipped };
}
