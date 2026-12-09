import { conflictingProfile, creditsFor } from './attribution.mjs';
import { eligiblePublicPassage } from './discover.mjs';
import { containsFullName } from './full-name.mjs';
import { profileKey } from './profile.mjs';
import { publicSourceUrl } from './public-source.mjs';

const privateMaterial = /\b(?:leaked|hacked|stolen) (?:private )?(?:messages?|recordings?|diar(?:y|ies)|footage|emails?|correspondence|documents?)\b/i;
const markdownLink = /\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/giu;
const boilerplate = /\b(?:search results? (?:for|about)|people (?:named|also search)|log in|sign in|forgot (?:your )?password|privacy policy|cookie settings)\b/i;
const sensitive = /\b(?:private|password|passcode|medical|health|medication|diagnos\w*|religio\w*|sexual\w*|accus\w*|alleg\w*|criminal|arrest\w*|gossip|rumou?r\w*)\b|(?:\bwww\.|<[^>]+>)/iu;

export function withholdOriginal(text, identity, title = '') {
  return conflictingProfile(text, identity) || privateMaterial.test(title + '\n' + text);
}

const gitHubSitePages = new Set(('about account apps blog collections contact customer-stories dashboard enterprise ' +
  'events explore features issues login logout marketplace new notifications organisations organizations orgs ' +
  'pricing pulls readme search security settings site sponsors team topics trending users').split(' '));

export function publicMemberUrl(value) {
  if (!publicSourceUrl(value)) return null;
  const linkedIn = profileKey(value);
  if (linkedIn) return 'https://www.linkedin.com' + linkedIn;
  const url = new URL(value);
  if (url.port || !['github.com', 'www.github.com'].includes(url.hostname)) return null;
  const login = /^\/([a-z0-9]+(?:-[a-z0-9]+)*)\/?$/iu.exec(url.pathname)?.[1].toLowerCase();
  return login && login.length <= 39 && !gitHubSitePages.has(login) ? 'https://github.com/' + login : null;
}

const labelKey = text => text.normalize('NFC').trim().replace(/\s+/gu, ' ').toLowerCase();

// Keep only member links labelled with the input name inside the chosen
// passage. A profile in a different paragraph cannot identify its subject.
export function scopedReviewCredit(text, identity) {
  if (!identity || !containsFullName(text, identity.name) || withholdOriginal(text, identity)) return null;
  const credits = creditsFor(text, identity, true, true);
  const nameWords = identity.name.match(/[\p{L}\p{M}\p{N}]+/gu)?.length ?? 0;
  for (const original of [...credits.map(credit => credit.original), ...text.split(/\r?\n/u)]) {
    const links = [...original.matchAll(markdownLink)];
    if (links.some(([, , url]) => !publicSourceUrl(url))) continue;
    const passage = original.replace(markdownLink, '$1').trim();
    if (!eligiblePublicPassage(passage) || !containsFullName(passage, identity.name) ||
        boilerplate.test(passage) || sensitive.test(passage) || /\[[^\]]*\]\s*[(\[]/u.test(passage)) continue;
    if (/^(?:#{1,6}\s*)?by\s+/iu.test(passage) && !/[\r\n]/u.test(passage)) continue;
    if ((passage.match(/[\p{L}\p{M}\p{N}]+/gu)?.length ?? 0) < nameWords + 2) continue;
    const profileLinks = [...new Set(links.filter(([, label]) => labelKey(label) === labelKey(identity.name))
      .map(([, , url]) => publicMemberUrl(url)).filter(Boolean))];
    if (profileLinks.length > 1) continue;
    return profileLinks.length ? { passage, profileLinks } : { passage };
  }
  return null;
}

export function reviewPassage(text, identity) {
  return scopedReviewCredit(text, identity)?.passage ?? '';
}
