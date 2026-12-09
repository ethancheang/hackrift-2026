// Shared finding shape for discovery output and the vulnerability ranker.
// Logic validates this shape and does not fetch, store, or touch the page.

/** @typedef {'full_name'|'dob'|'home_area'|'routine'|'employer'|'school'|'course'|'contact'|'photo'|'social_handle'|'family'|'other'} Category */

/**
 * @typedef {Object} Finding
 * @property {string} id Stable id within the session.
 * @property {Category} category
 * @property {string} claim What the source supports, in one sentence.
 * @property {string} sourceUrl Exact http(s) page the claim came from.
 * @property {string} sourceType Where it was found, such as "LinkedIn experience".
 * @property {number} confidence From 0 to 1. How sure we are this source is the player.
 */

/** Categories a finding may use. Keep this list in sync with SEVERITY and TIPS. */
export const CATEGORIES = [
  'full_name',
  'dob',
  'home_area',
  'routine',
  'employer',
  'school',
  'course',
  'contact',
  'photo',
  'social_handle',
  'family',
  'other',
];

function httpUrl(value) {
  if (typeof value !== 'string' || value.trim() === '') return false;
  try {
    const url = new URL(value);
    return (url.protocol === 'http:' || url.protocol === 'https:') && url.hostname !== '';
  } catch {
    return false;
  }
}

/**
 * Check one finding against the shared schema.
 * Extra fields are ignored. The object is not modified.
 * @param {unknown} f
 * @returns {{ ok: boolean, errors: string[] }}
 */
export function validateFinding(f) {
  const errors = [];
  if (!f || typeof f !== 'object' || Array.isArray(f)) {
    return { ok: false, errors: ['finding must be an object'] };
  }
  if (typeof f.id !== 'string' || f.id.trim() === '') errors.push('id must be a non-empty string');
  if (!CATEGORIES.includes(f.category)) errors.push('category must be one of the known categories');
  if (typeof f.claim !== 'string' || f.claim.trim() === '') errors.push('claim must be a non-empty string');
  if (!httpUrl(f.sourceUrl)) errors.push('sourceUrl must be an http or https URL');
  if (typeof f.sourceType !== 'string' || f.sourceType.trim() === '') errors.push('sourceType must be a non-empty string');
  if (typeof f.confidence !== 'number' || Number.isNaN(f.confidence) || f.confidence < 0 || f.confidence > 1) {
    errors.push('confidence must be a number from 0 to 1');
  }
  return { ok: errors.length === 0, errors };
}
