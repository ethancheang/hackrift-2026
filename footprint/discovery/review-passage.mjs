import { conflictingProfile, creditsFor } from './attribution.mjs';
import { eligiblePublicPassage } from './discover.mjs';
import { containsFullName } from './full-name.mjs';
import { profileKey } from './profile.mjs';
import { publicSourceUrl } from './public-source.mjs';
import { athleticsProfileUrl } from './athletics-credit.mjs';

const privateMaterial = /\b(?:leaked|hacked|stolen) (?:private )?(?:messages?|recordings?|diar(?:y|ies)|footage|emails?|correspondence|documents?)\b/i;
const markdownLink = /\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/giu;
const boilerplate = /\b(?:search results? (?:for|about)|people (?:named|also search)|log in|sign in|forgot (?:your )?password|privacy policy|cookie settings)\b/i;
const tagList = /^(?:#{1,6}\s+)?(?:people tagged|tagged people|tagged accounts|tags?|tagged)(?:\s*[:|]|\s*$)/iu;
const sensitive = /\b(?:private|password|passcode|medical|health|medication|diagnos\w*|religio\w*|sexual\w*|accus\w*|alleg\w*|criminal|arrest\w*|gossip|rumou?r\w*)\b|(?:\bwww\.|<[^>]+>)/iu;

export function withholdOriginal(text, identity, title = '', allowSeparateProfiles = false) {
  return privateMaterial.test(title + '\n' + text) || (!allowSeparateProfiles && conflictingProfile(text, identity));
}

const gitHubSitePages = new Set(('about account apps blog collections contact customer-stories dashboard enterprise ' +
  'events explore features issues login logout marketplace new notifications organisations organizations orgs ' +
  'pricing pulls readme search security settings site sponsors team topics trending users').split(' '));

const socialSitePages = new Set(('about accounts ads api business challenge channels community developer developers ' +
  'directory direct events explore facebook friends fundraisers gaming groups hashtags help home jobs legal live ' +
  'login logout marketplace messages notifications pages people plugins policies posts privacy profile.php reels ' +
  'reel p share sharer.php settings stories support terms videos watch web').split(' '));

function socialAccount(url) {
  const host = url.hostname.toLowerCase().replace(/^www\./u, '');
  let handle;
  if (host === 'instagram.com' || host === 'facebook.com') {
    handle = /^\/([a-z0-9_][a-z0-9._]{1,29})\/?$/iu.exec(url.pathname)?.[1];
    if (!handle || socialSitePages.has(handle.toLowerCase()) || /^(?:\d+)$|\.(?:php|html?)$/iu.test(handle)) return null;
  } else if (host === 'youtube.com' || host === 'tiktok.com') {
    handle = /^\/(@[a-z0-9_][a-z0-9._-]{1,29})\/?$/iu.exec(url.pathname)?.[1];
    if (!handle) return null;
  } else return null;
  return 'https://' + host + '/' + handle.toLowerCase();
}

export function publicMemberUrl(value) {
  if (!publicSourceUrl(value)) return null;
  const athlete = athleticsProfileUrl(value);
  if (athlete) return athlete;
  const linkedIn = profileKey(value);
  if (linkedIn) return 'https://www.linkedin.com' + linkedIn;
  const url = new URL(value);
  if (url.port) return null;
  if (!['github.com', 'www.github.com'].includes(url.hostname)) return socialAccount(url);
  const login = /^\/([a-z0-9]+(?:-[a-z0-9]+)*)\/?$/iu.exec(url.pathname)?.[1].toLowerCase();
  return login && login.length <= 39 && !gitHubSitePages.has(login) ? 'https://github.com/' + login : null;
}

const labelKey = text => text.normalize('NFC').trim().replace(/\s+/gu, ' ').toLowerCase();

export function hasSeparateProfiles(text, identity) {
  const members = new Set();
  for (const [, label, url] of text.matchAll(markdownLink)) {
    if (labelKey(label) !== labelKey(identity.name)) continue;
    const member = publicMemberUrl(url);
    if (member) members.add(member);
  }
  return members.size > 1;
}

// Keep only member links labelled with the input name inside the chosen
// passage. A profile in a different paragraph cannot identify its subject.
export function scopedReviewCredits(text, identity, allowSeparateProfiles = false) {
  if (!identity || !containsFullName(text, identity.name) || withholdOriginal(text, identity, '', allowSeparateProfiles)) return [];
  const mixed = allowSeparateProfiles && hasSeparateProfiles(text, identity);
  const passages = new Map();
  const nameWords = identity.name.match(/[\p{L}\p{M}\p{N}]+/gu)?.length ?? 0;
  const credits = creditsFor(text, identity, true, true).map(credit => credit.original);
  // A whole programme line can contain more than one person's credit. Keep
  // each parsed credit separate, including when only one of them has a link.
  const unparsed = text.split(/\r?\n|(?<=[.!?])\s+/u).filter(fragment => !credits.some(credit => credit.includes(fragment)));
  for (const original of [...credits, ...unparsed]) {
    const links = [...original.matchAll(markdownLink)];
    if (links.some(([, , url]) => !publicSourceUrl(url))) continue;
    const passage = original.replace(markdownLink, '$1').trim();
    if (tagList.test(passage) || !eligiblePublicPassage(passage) || !containsFullName(passage, identity.name) ||
        boilerplate.test(passage) || sensitive.test(passage) || /\[[^\]]*\]\s*[(\[]/u.test(passage)) continue;
    if (/^(?:#{1,6}\s*)?by\s+/iu.test(passage) && !/[\r\n]/u.test(passage)) continue;
    if ((passage.match(/[\p{L}\p{M}\p{N}]+/gu)?.length ?? 0) < nameWords + 2) continue;
    const profileLinks = [...new Set(links.filter(([, label]) => labelKey(label) === labelKey(identity.name))
      .map(([, , url]) => publicMemberUrl(url)).filter(Boolean))];
    if (profileLinks.length > 1 || (mixed && !profileLinks.length)) continue;
    const credit = profileLinks.length ? { passage, profileLinks } : { passage };
    passages.set(JSON.stringify(credit), credit);
  }
  return [...passages.values()];
}

export function scopedReviewCredit(text, identity) {
  return scopedReviewCredits(text, identity)[0] ?? null;
}

export function reviewPassage(text, identity) {
  return scopedReviewCredit(text, identity)?.passage ?? '';
}
