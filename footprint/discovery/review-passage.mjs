import { conflictingProfile, creditsFor } from './attribution.mjs';
import { eligiblePublicPassage } from './discover.mjs';
import { containsFullName } from './full-name.mjs';
import { publicSourceUrl } from './public-source.mjs';

const privateMaterial = /\b(?:leaked|hacked|stolen) (?:private )?(?:messages?|recordings?|diar(?:y|ies)|footage|emails?|correspondence|documents?)\b/i;
const markdownLink = /\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/giu;
const boilerplate = /\b(?:search results? (?:for|about)|people (?:named|also search)|log in|sign in|forgot (?:your )?password|privacy policy|cookie settings)\b/i;
const sensitive = /\b(?:private|password|passcode|medical|health|medication|diagnos\w*|religio\w*|sexual\w*|accus\w*|alleg\w*|criminal|arrest\w*|gossip|rumou?r\w*)\b|(?:\bwww\.|<[^>]+>)/iu;

export function withholdOriginal(text, identity, title = '') {
  return conflictingProfile(text, identity) || privateMaterial.test(title + '\n' + text);
}

// A manual review passage only records where the name occurs. It does not
// establish that the person mentioned is the volunteer.
export function reviewPassage(text, identity) {
  if (!identity || !containsFullName(text, identity.name) || withholdOriginal(text, identity)) return '';
  const credits = creditsFor(text, identity, true, true);
  const nameWords = identity.name.match(/[\p{L}\p{M}\p{N}]+/gu)?.length ?? 0;
  for (const original of [...credits.map(credit => credit.original), ...text.split(/\r?\n/u)]) {
    if ([...original.matchAll(markdownLink)].some(([, , url]) => !publicSourceUrl(url))) continue;
    const passage = original.replace(markdownLink, '$1').trim();
    if (!eligiblePublicPassage(passage) || !containsFullName(passage, identity.name) ||
        boilerplate.test(passage) || sensitive.test(passage) || /\[[^\]]*\]\s*[(\[]/u.test(passage)) continue;
    if (/^(?:#{1,6}\s*)?by\s+/iu.test(passage) && !/[\r\n]/u.test(passage)) continue;
    if ((passage.match(/[\p{L}\p{M}\p{N}]+/gu)?.length ?? 0) < nameWords + 2) continue;
    return passage;
  }
  return '';
}
