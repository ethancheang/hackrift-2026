import { isAffiliationCategory, namedAffiliation } from './affiliation.mjs';
import { eligiblePublicPassage } from './discover.mjs';
import { matchedFullName } from './full-name.mjs';
import { profileKey } from './profile.mjs';
import { isPeopleDirectory, publicSourceUrl } from './public-source.mjs';
import { originalRole } from './role-candidates.mjs';
import { describesPersonalActivity } from './personal-review.mjs';

const directory = /(?:^|\.)(?:theorg\.com|exa\.ai|elitetrackr\.com|velocitra\.com)$/iu;
const feed = /\b(?:started|updated) this project\s*[\p{Pd}:|]\s*(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\w*\s+\d{1,2},?\s+\d{4}/iu;
const unsuitable = /\?|\b(?:image|sign in|total professional experience|personal best|gossip|diagnos\w*|private|rumour\w*|alleg\w*)\b/iu;
const social = /(?:^|\.)linkedin\.com$/iu;
const publicActivity = /\b(?:hackathon|[\p{L}]{2,}\d{3,}|conference|summit|competition|showcase|fest(?:ival)?|workshop|tournament|demo|exhibition|project)\b/iu;
const action = /\b(?:attend(?:ed)?|took part|present(?:ed)?|exhibit(?:ed)?|demonstrat(?:e|ed)|showcas(?:e|ed)|won|built|participat(?:e|ed)|wrapped up)\b/iu;
const orgMarker = /\b(?:[A-Z][A-Z\d]{1,}|[Gg]roup|[Ll]td|[Ii]nc|[Uu]niversity|[Cc]ollege|[Aa]rts|[Ll]abs|[Ss]tudios|[Gg]allery|[Aa]cademy|[Ii]nstitute|[Cc]ouncil|[Bb]oard)\b/u;

export function unsuitableWorkSource(source) {
  return !publicSourceUrl(source?.url) || isPeopleDirectory(source.url) || directory.test(new URL(source.url).hostname) || feed.test(source.passage);
}

// A named card or a signed first-person headline can establish the public
// credit without inferring anything from neighbouring speakers or the URL.
export function publishedWorkCredit(source, name) {
  if (unsuitableWorkSource(source) || typeof source.passage !== 'string') return null;
  const line = source.passage.trim().replace(/^#{1,6}\s+/u, '');
  if (/[\r\n]/u.test(line) || line.length > 550 || unsuitable.test(line)) return null;
  const host = new URL(source.url).hostname;
  const headline = line.replace(/\s+· LinkedIn(?:\s+· [\dT:+Z-]+)?$/u, '').trim();
  const separator = headline.lastIndexOf(' | ');
  if (separator > 0) {
    const label = headline.slice(separator + 3), text = headline.slice(0, separator);
    if (matchedFullName(label, name) === label && eligiblePublicPassage(headline) &&
        !/\b(?:never|didn’t|didn't|did not|might|could have|would have)\b/iu.test(text)) {
      const firstPerson = /^(?:I |In my (?:free|spare) time,? I )/iu.test(text);
      if (firstPerson && describesPersonalActivity(text)) return { passage: headline, category: 'anecdote' };
      if (!/^(?:I |We |Our team |Just wrapped up |Had the chance to )/iu.test(text) ||
          !publicActivity.test(text) || !action.test(text)) return null;
      return { passage: headline, category: 'community' };
    }
  }
  const card = line.split(/\s+As (?:a|an|the)\s/u, 1)[0].trim();
  const byline = matchedFullName(card, name);
  if (!byline || !card.startsWith(byline) || !eligiblePublicPassage(card) || card.length > 155) return null;
  // A public member's named title card is evidence. An activity post's
  // scraped profile summaries can belong to other participants.
  const member = profileKey(source.url);
  if (social.test(host) && !member) return null;
  const labelled = /^\s*(?:,|[|\u2013\u2014])/u.test(card.slice(byline.length));
  const affiliation = (labelled || member) && namedAffiliation(card, byline);
  if (affiliation && isAffiliationCategory(affiliation.category)) return { passage: card, ...affiliation };
  if (social.test(host)) return null;
  const employer = /(?:\s+(?:at|with|for)\s+|[,|]\s*)([\p{Lu}][\p{L}\p{M}\d&'-]*(?:\s+(?:(?:of|and|the)\s+)?[\p{Lu}][\p{L}\p{M}\d&'-]*){0,6})\.?$/u.exec(card)?.[1];
  if (!employer || !orgMarker.test(employer) || !originalRole({ url: source.url, passage: card }, name)) return null;
  const role = card.slice(byline.length).replace(/^[\s,|:]+/u, '');
  const past = /^(?:formerly|previously|was|served as|worked as)\b/iu.test(role);
  return { passage: card, category: 'employer', organisation: employer, past };
}
