// Draft vulnerability rubric for review. These weights are a starting point.
// They are not a probability that a player will be harmed.
//
// Formula
// --------
// 1. Reject a finding when validateFinding fails, or when confidence is below
//    the floor (default 0.5, set with opts.confidenceFloor). Rejected findings
//    are returned unchanged with a reason. They do not affect combos or score.
// 2. Base points = SEVERITY[category].score * confidence * 10. Severity is 1-10,
//    confidence is 0-1, so the base is 0-100.
// 3. A combo applies once when every category in its set is present among the
//    accepted findings. It adds `bonus` (points on the 0-100 scale) to each
//    accepted finding whose category is in that set, and appends its reason.
//    An extra finding of a category already present does not apply the combo again.
// 4. vulnerability = clamp(round(base + bonus), 0, 100).
//    tier is high at 70 and above, medium at 40 and above, otherwise low.
// 5. score is 0 when nothing is accepted. Otherwise
//    score = clamp(round(sum(vulnerability) / FULL_SCORE_POINTS * 100), 0, 100).
//    FULL_SCORE_POINTS is 600: six findings at vulnerability 100, the size of
//    one fully exposed prepared profile. Adding exposure never lowers the score,
//    and dropping a finding never raises it. Further exposure saturates at 100.
// 6. band is high at a score of 60 and above, medium at 30 and above, otherwise low.
//
// Ranked items keep the original finding object and add vulnerability, tier,
// reasons, and tips. Input objects and the input array are not modified.
// Ties on vulnerability break by id ascending, then by input order.

import { validateFinding } from '../shared/findings.js';

/**
 * Base severity by category, from 1 to 10.
 * `rationale` is copied onto each ranked finding of that category.
 * home_area and routine are high because together they enable physical stalking.
 * course is low because it is broad context with little locating power.
 */
export const SEVERITY = {
  full_name: { score: 6, rationale: 'A name is the label that ties every other detail to one person.' },
  dob: { score: 7, rationale: 'A date of birth is widely used to verify identity and to reset accounts.' },
  home_area: { score: 9, rationale: 'A home area shows where you live and, with a routine, enables physical stalking.' },
  routine: { score: 8, rationale: 'A repeated time and place shows where you will be and, with a home area, enables physical stalking.' },
  employer: { score: 5, rationale: 'A workplace lets someone pose as HR, IT, or a colleague with a believable request.' },
  school: { score: 4, rationale: 'A school is broad context and is less precise than a home or a routine.' },
  course: { score: 2, rationale: 'A course is broad context and does little to locate or impersonate you.' },
  contact: { score: 8, rationale: 'A phone number or email lets someone reach you without having to meet you.' },
  photo: { score: 5, rationale: 'A face photo makes you recognisable in person and easier to impersonate.' },
  social_handle: { score: 3, rationale: 'A handle links accounts, but on its own it does not show where you are.' },
  family: { score: 7, rationale: 'Family details give someone more people to impersonate or to pressure.' },
  other: { score: 3, rationale: 'Uncategorised details stay visible at a modest default until they are reviewed.' },
};

/**
 * Category sets that raise risk only when every category is present.
 * `bonus` is added to the vulnerability of each involved finding.
 */
export const COMBOS = [
  {
    categories: ['full_name', 'dob'],
    bonus: 20,
    reason: 'A full name together with a date of birth is enough to attempt identity theft.',
  },
  {
    categories: ['home_area', 'routine'],
    bonus: 20,
    reason: 'A home area together with a routine shows where to find you and when, which enables stalking.',
  },
  {
    categories: ['employer', 'full_name'],
    bonus: 15,
    reason: 'An employer together with a full name lets someone send targeted phishing that looks personal.',
  },
];

/** Concrete steps that reduce exposure for one category. */
export const TIPS = {
  full_name: [
    'Use a first name or a nickname where a legal name is not required.',
    'Check which accounts show your full name to anyone.',
  ],
  dob: [
    'Hide your birthday on social profiles and review who can see birthday posts.',
    'Do not use your date of birth as a password or as an account recovery answer.',
  ],
  home_area: [
    'Crop block numbers, street names, and estate names out of public photos.',
    'Limit posts taken at home to close friends, or turn location off before sharing them.',
  ],
  routine: [
    'Hide the start and end of exercise routes and make activities followers-only.',
    'Remove a recurring place and time, or share those posts with close friends.',
  ],
  employer: [
    'Remove internal team names from public work history.',
    'Confirm unexpected HR or IT requests through a channel you already trust.',
  ],
  school: [
    'Show the school only where it is useful, such as a jobs profile.',
    'Remove the school from accounts that do not need it.',
  ],
  course: [
    'Decide whether your course and year of study need to be public.',
    'Hide student details that are not needed for the people you want to reach.',
  ],
  contact: [
    'Remove your phone number and personal email from public profiles.',
    'Use a separate address for anything posted publicly.',
  ],
  photo: [
    'Limit face photos to people you know.',
    'Turn off public tagging on photos you are in.',
  ],
  social_handle: [
    'Review which profiles that share a handle are visible to anyone.',
    'Avoid a handle that includes your real name when the account is public.',
  ],
  family: [
    'Avoid posting relatives\' full names, schools, and routines.',
    'Limit family photos and tags to close friends.',
  ],
  other: [
    'Remove a detail you would not want a stranger to repeat.',
    'Tighten the audience on the post the detail came from.',
  ],
};

/** Sum of vulnerability points that maps to a score of 100. */
export const FULL_SCORE_POINTS = 600;

const HIGH_VULNERABILITY = 70;
const MEDIUM_VULNERABILITY = 40;
const HIGH_SCORE = 60;
const MEDIUM_SCORE = 30;

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function tierFor(vulnerability) {
  if (vulnerability >= HIGH_VULNERABILITY) return 'high';
  if (vulnerability >= MEDIUM_VULNERABILITY) return 'medium';
  return 'low';
}

function bandFor(score) {
  if (score >= HIGH_SCORE) return 'high';
  if (score >= MEDIUM_SCORE) return 'medium';
  return 'low';
}

function emptyResult() {
  return { ranked: [], rejected: [], score: 0, band: 'low' };
}

/**
 * Rank accepted findings and reject the rest.
 * @param {unknown} findings
 * @param {{ confidenceFloor?: number }} [opts]
 * @returns {{
 *   ranked: { finding: object, vulnerability: number, tier: 'high'|'medium'|'low', reasons: string[], tips: string[] }[],
 *   rejected: { finding: unknown, reason: string }[],
 *   score: number,
 *   band: 'high'|'medium'|'low'
 * }}
 */
export function rank(findings, opts = {}) {
  const options = opts ?? {};
  const floor = options.confidenceFloor ?? 0.5;
  if (!Array.isArray(findings) || findings.length === 0) return emptyResult();

  const rejected = [];
  const accepted = [];
  findings.forEach((finding, index) => {
    const validation = validateFinding(finding);
    if (!validation.ok) {
      rejected.push({ finding, reason: `invalid finding: ${validation.errors.join('; ')}` });
      return;
    }
    if (finding.confidence < floor) {
      rejected.push({ finding, reason: `confidence ${finding.confidence} is below the floor of ${floor}` });
      return;
    }
    const severity = SEVERITY[finding.category];
    if (!severity) {
      rejected.push({ finding, reason: `no severity for category ${finding.category}` });
      return;
    }
    accepted.push({ finding, index, severity });
  });

  const present = new Set(accepted.map(item => item.finding.category));
  const matched = COMBOS.filter(combo => combo.categories.every(category => present.has(category)));

  const ranked = accepted.map(item => {
    const applied = matched.filter(combo => combo.categories.includes(item.finding.category));
    const bonus = applied.reduce((sum, combo) => sum + combo.bonus, 0);
    const raw = item.severity.score * item.finding.confidence * 10 + bonus;
    const vulnerability = clamp(Math.round(raw), 0, 100);
    return {
      finding: item.finding,
      index: item.index,
      vulnerability,
      tier: tierFor(vulnerability),
      reasons: [item.severity.rationale, ...applied.map(combo => combo.reason)],
      tips: [...(TIPS[item.finding.category] ?? [])],
    };
  });

  ranked.sort((a, b) => {
    if (b.vulnerability !== a.vulnerability) return b.vulnerability - a.vulnerability;
    if (a.finding.id < b.finding.id) return -1;
    if (a.finding.id > b.finding.id) return 1;
    return a.index - b.index;
  });

  const sum = ranked.reduce((total, item) => total + item.vulnerability, 0);
  const score = ranked.length === 0 ? 0 : clamp(Math.round(sum / FULL_SCORE_POINTS * 100), 0, 100);
  return {
    ranked: ranked.map(({ finding, vulnerability, tier, reasons, tips }) => ({ finding, vulnerability, tier, reasons, tips })),
    rejected,
    score,
    band: bandFor(score),
  };
}
