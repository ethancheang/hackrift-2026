import { matchedFullName } from './full-name.mjs';
import { publicSourceUrl } from './public-source.mjs';

// Scope the claim being reviewed. An unrelated detail elsewhere on the page
// cannot turn an employment credit into a personal finding.
const personalContext = /\b(?:as (?:a|an) (?:hobby|pastime)|for fun|in (?:my|his|her|their) (?:spare|free) time|outside (?:of )?(?:work|school)|(?:my|his|her|their) (?:hobby|hobbies|pastime|personal project)|on (?:my|his|her|their) own time)\b/iu;
const leisureActivity = /\b(?:enjoys?|enjoyed|plays?|played|practises?|practised|took up|competes? in|competed in|trains? for|trained for) (?:the |competitive |recreational )?(?:chess|badminton|tennis|football|basketball|volleyball|rugby|archery|running|a marathon|cycling|swimming|guitar|piano|violin|board games|pottery|birdwatching|photography)\b/iu;
const sportingRecord = /\b(?:is|was|is listed as|was listed as|competed as) (?:a|an) (?:track(?: and field)? athlete|sprinter|distance runner)\b/iu;
const volunteering = /\b(?:volunteered|volunteers) (?:at|for|with) (?:an? |the )?(?:animal shelter|charity|food bank|community kitchen|youth club|community garden)\b/iu;
const lessons = /\b(?:took|take|attended|started) (?:up )?(?:some )?(?:lessons? (?:in|for)|classes? (?:in|for)) (?:baking|painting|music|pottery|dance|swimming|cooking)\b|\b(?:took|attended|started) (?:some )?(?:baking|painting|music|pottery|dance|swimming|cooking) (?:classes|lessons)\b/iu;
const communityService = /\b(?:did|do|undertook|doing) (?:some )?(?:volunteering|volunteer work)\b/iu;
const distance = /\b\d{2,5}\s*(?:m|km|metres|kilometres)\b/iu;
const professional = /\b(?:employer|client|professional|career|at work|for work|product launch|conference|hackathon|internship|sponsor(?:ed)?|as (?:a|an|the) (?:director|engineer|manager|founder|instructor|coach))\b/iu;
const publicity = /\b(?:vote for|your vote|buy tickets|pre-order|buy now|register now|sign up (?:today|now)|check out my portfolio|portfolio showcases|official press release)\b/iu;
const personalAccount = /^(?:(?:personally |also )?(?:enjoy(?:s|ed)?|collect(?:s|ed)?|took up|grew up playing|has a passion for|have a passion for|recalls? (?:my|their|his|her) first|learnt (?:how )?to|learned (?:how )?to)\b|(?:completed|ran|finished) (?:my |their |his |her |the |a |an )?(?:[\d.]+\s*km |first )?(?:half[- ]?marathon|marathon|triathlon|ultramarathon)\b)/iu;

export function describesPersonalActivity(text) {
  if (/\b(?:did not|does not|never|didn['’]t|doesn['’]t|hopes? to|wants? to|might|could have|would have)\b/iu.test(text) ||
      /\b(?:reports?|reported|interviewed|described|describes|says?|said|heard|read|saw)\b[^.!?]*\b(?:someone|others?|colleague|friend|client|who|he|she|they)\b/iu.test(text)) return false;
  return personalContext.test(text) || leisureActivity.test(text) || volunteering.test(text) || lessons.test(text) || communityService.test(text);
}

function personalScope(row, displayName) {
  const claim = row.claim ?? '';
  const sources = row.sources ?? [];
  const names = [row.matchedName, ...sources.map(source => source.matchedName), displayName];
  const subject = names.filter(Boolean).map(name => matchedFullName(claim, name)).find(Boolean);
  const separator = claim.lastIndexOf(' | ');
  const signed = subject && separator > 0 && claim.slice(separator + 3).toLowerCase() === subject.toLowerCase() &&
    /\bI\s+/u.test(claim.slice(0, separator));
  const predicate = signed ? claim.slice(0, separator) :
    subject ? claim.slice(claim.toLowerCase().indexOf(subject.toLowerCase()) + subject.length) : claim;
  // Text following one of these constructions commonly describes somebody else.
  const subjectClause = predicate.split(/\b(?:whose|who|whereas|a colleague|a client|an employee|their colleague|the presenter|the speaker)\b|;/iu)[0];
  const signedMemory = sources.some(source => source.selfDisclosure === true);
  const athlete = sources.some(source => /^https:\/\/(?:www\.)?worldathletics\.org\/athletes\//iu.test(source.url ?? '')) && distance.test(claim);
  const declaresSport = sportingRecord.test(subjectClause);
  const attributedActivity = subject && ['interest', 'anecdote', 'community'].includes(row.category) &&
    !professional.test(predicate) && personalAccount.test(subjectClause.trim().replace(/^I\s+/iu, '')) &&
    sources.some(source => matchedFullName(source.passage, subject));
  const explicit = describesPersonalActivity(subjectClause) || attributedActivity;
  if (!signedMemory && !athlete && !declaresSport && !explicit) {
    return { eligible: false, priority: 'audit-only', reason: 'The claim does not establish a personal activity or experience.' };
  }
  if (professional.test(claim) || ['employer', 'school'].includes(row.category)) {
    return { eligible: true, priority: 'lower', reason: 'The personal activity overlaps with work or education.' };
  }
  if (publicity.test(claim) || sources.some(source => publicity.test(source.passage ?? ''))) {
    return { eligible: true, priority: 'lower', reason: 'The cited material explicitly promotes or requests support for the activity.' };
  }
  return { eligible: true, priority: 'standard', reason: signedMemory ? 'A signed personal account supports this experience.' :
    athlete || declaresSport ? 'The source records participation in a sport.' : 'The claim describes a personal pursuit.' };
}

const levelOrder = { high: 0, moderate: 1, low: 2 };

function exposureForFinding(row) {
  // A signed caption records what the author chose to share. Its subject can
  // establish exposure without inferring how the author feels about the post.
  if (row.sources?.some(source => source.selfDisclosure === true) &&
      /\b(?:with family|family (?:photo|picture)|(?:old|throwback|awkward|embarrassing) (?:photo|picture))\b/iu.test(row.claim || '')) {
    return { level: 'moderate', reason: 'The author connected a family experience or a personal photograph to their name.' };
  }
  return { level: 'low', reason: 'The source documents a public activity, interest, or profile fact.' };
}

export function prioritisePersonalFindings(rows, displayName) {
  const rank = { standard: 0, lower: 1, 'audit-only': 2 };
  return rows.map(row => ({ ...row, personalReview: personalScope(row, displayName), exposureReview: exposureForFinding(row) }))
    .sort((a, b) => levelOrder[a.exposureReview.level] - levelOrder[b.exposureReview.level] ||
      rank[a.personalReview.priority] - rank[b.personalReview.priority]);
}

// Inputs already belong to the region-checked audit. Unresolved identities
// stay visible at the end and never receive a privacy rating for the player.
export function rankExposureInventory(rows, selfExposures = [], filteredOut = []) {
  const exposures = selfExposures.filter(item => ['birthday', 'email'].includes(item.kind) && publicSourceUrl(item.url)).map(item => ({
    kind: 'self-disclosure', label: item.kind === 'email' ? 'Signed email disclosure' : 'Signed birthday disclosure',
    level: 'high', reason: item.kind === 'email' ? 'The signed original publishes a direct contact method.' :
      'The signed original publishes a date used for personal identification.',
    sources: [item.url],
  }));
  const findings = rows.map(row => ({
    kind: row.identityQuestionNumber ? 'identity-question' : 'finding', id: row.id, label: row.claim,
    ...(row.exposureReview ?? exposureForFinding(row)), sources: row.sources.map(source => source.url),
  }));
  const retained = [...exposures, ...findings].sort((a, b) => levelOrder[a.level] - levelOrder[b.level]);
  return retained.concat(filteredOut.map(row => ({
    kind: 'excluded', id: row.id, label: row.claim, level: null,
    reason: row.reason ?? 'The evidence did not establish a match.', sources: row.sources.map(source => source.url),
  })));
}
