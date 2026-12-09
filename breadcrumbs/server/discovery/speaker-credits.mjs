import { eligiblePublicPassage } from './discover.mjs';
import { matchedFullName } from './full-name.mjs';
import { isPeopleDirectory, publicSourceUrl } from './public-source.mjs';

const eventPath = /(?:^|\/)(?:events?|conferences?|programmes?|seminars?|webinars?)(?=[./_-]|$)/iu;
const eventHeading = /^#{1,2}[ \t]+(?<event>.+)$/u;
const speakerHeading = /^(?:#{1,6}\s+)?speakers:?\s*$/iu;
const sectionEnd = /^(?:#{1,6}\s+|(?:moderators?|panellists?|agenda|register|contacts?|sponsors?|registration|organisers?)\s*:?\s*$)/iu;
const sectionLabel = /^(?:about|event|programme|information|description|agenda|overview|registration)(?:\s+(?:the|this|event|programme|information|details|overview))*$/iu;
const properName = /^(?:[A-Z][\p{L}\p{M}\d&’'-]*)(?: (?:[A-Z][\p{L}\p{M}\d&’'-]*|of|for|the|and)){0,7}$/u;
const roleTitle = /^(?:(?:Assistant|Associate|Chief|Deputy|Executive|Founding|Managing|Senior|Technical|Programme|Program) ){0,3}(?:Analyst|Architect|Consultant|Designer|Developer|Director|Engineer|Founder|Lecturer|Manager|Officer|Professor|Researcher|Scientist)(?:(?:, | of | for )[A-Z][\p{L}\p{M} &’-]{1,55})?$/u;
const openingVerb = /^(?:builds|creates|develops|directs|heads|leads|manages|oversees|runs|works)\b/u;
const namedActor = /\b[\p{Lu}][\p{L}’'-]+ [\p{Lu}][\p{L}’'-]+\b/u;
const ambiguousActor = /\b(?:introduced|interviewed|said|told|reported|quoted|heard|named|described|according to|alongside|on behalf of|another|someone)\b|["“”]/iu;
const environmentalPurpose = /^(?<subject>he|she) (?<action>collaborates with (?:various |other )?(?:departments|teams) and (?:stakeholders|partners) to (?:minimise|reduce) the environmental footprint of business operations)(?:, while [\p{L}\p{M} ,’'-]{5,150})?\.$/iu;
const conditionalPurpose = /\b(?:claimed|if|imagined|might|never|not|pretend\w*|said|suspected|unless|whether|without|would)\b/u;
const sensitive = /\b(?:password|passcode|therapy|medication|diagnos\w*|religio\w*|sexual\w*|accus\w*|criminal|gossip)\b|<[^>]+>/iu;

function namedCard(text, name) {
  let heading;
  let marker;
  let card;
  for (const raw of text.split(/\r?\n/u)) {
    const line = raw.trim();
    if (speakerHeading.test(line)) {
      marker = line;
      continue;
    }
    if (sectionEnd.test(line)) {
      heading = eventHeading.exec(line);
      marker = undefined;
      continue;
    }
    if (!heading || !marker) continue;
    const event = heading.groups.event.trim();
    if (event.length < 12 || event.length > 120 || sectionLabel.test(event)) continue;
    const byline = matchedFullName(line, name);
    if (!byline || !line.startsWith(byline + ' ')) continue;
    // Two equally named cards in one original are ambiguous.
    if (card) return null;
    card = { byline, event, passage: [heading[0], marker, line].join('\n\n'), line };
  }
  return card;
}

function roleCard(line, byline) {
  const opening = /\s+As (?:a|an|the) [^,.!?]{2,75}, (?<honorific>Mr|Ms|Mrs|Dr)\.?\s+/u.exec(line);
  if (!opening) return null;
  const heading = line.slice(byline.length + 1, opening.index);
  const separator = heading.lastIndexOf(', ');
  if (separator < 0) return null;
  const title = heading.slice(0, separator);
  const organisation = heading.slice(separator + 2);
  const introduction = line.slice(opening.index + opening[0].length);
  if (!introduction.startsWith(byline + ' ') || !roleTitle.test(title) || !properName.test(organisation)) return null;
  const namedBody = introduction.slice(byline.length + 1);
  if (!openingVerb.test(namedBody)) return null;
  return { title, organisation, sentences: namedBody.split(/(?<=\.)\s+(?=\p{Lu})/u, 8),
    honorific: opening.groups.honorific };
}

function ownsPronoun(honorific, subject) {
  if (honorific === 'Dr') return true;
  return honorific === 'Mr' ? subject === 'he' : subject === 'she';
}

function formerRole({ sentences, organisation, honorific }) {
  if (sentences.length === 8) return null;
  const anchor = 'Prior to ' + organisation + ', ';
  const historyIndex = sentences.findIndex((sentence, index) => index > 0 && sentence.startsWith(anchor));
  if (historyIndex < 0) return null;
  const history = /^(?<subject>he|she) was (?<title>.+?) (?:at|in) (?<organisation>[^.]+)\.$/u.exec(
    sentences[historyIndex].slice(anchor.length))?.groups;
  if (!history || !roleTitle.test(history.title) || !properName.test(history.organisation) ||
      history.organisation === organisation || /\band\b/i.test(history.organisation)) return null;
  if (!ownsPronoun(honorific, history.subject)) return null;
  const subject = history.subject === 'he' ? 'He ' : 'She ';
  if (sentences.slice(0, historyIndex).some((sentence, index) =>
    (index !== 0 && !sentence.startsWith(subject)) || ambiguousActor.test(sentence) || namedActor.test(sentence))) return null;
  return { title: history.title, organisation: history.organisation };
}

// Extract only credits a programme explicitly lists, with an exact named card
// used as proof on both the original and its bounded archive excerpt.
export function speakerCredits(text, name, url) {
  if (typeof text !== 'string' || text.length > 16_000 || typeof name !== 'string' || !name.trim() ||
      !publicSourceUrl(url) || isPeopleDirectory(url) ||
      !eventPath.test(new URL(url).pathname)) return [];
  const card = namedCard(text, name);
  if (!card || !eligiblePublicPassage(card.passage, { maxLength: 1100 }) || sensitive.test(card.passage)) return [];
  const { byline, event, passage, line } = card;
  const current = roleCard(line, byline);
  if (!current) return [];
  const facts = [
    { category: 'talk', claim: byline + ' is listed as a speaker at ' + event + '.', passage, kind: 'listed-speaker', event },
    { category: 'employer', claim: byline + ' was listed as ' + current.title + ' at ' + current.organisation + '.',
      passage, kind: 'listed-role', organisation: current.organisation, title: current.title, past: true },
  ];
  const previous = formerRole(current);
  if (previous) facts.push({ category: 'employer', claim: byline + ' worked as ' + previous.title + ' at ' + previous.organisation + '.',
    passage, kind: 'role', organisation: previous.organisation, title: previous.title, past: true });
  const adjacentStatement = current.sentences[1] ?? '';
  const purpose = environmentalPurpose.exec(adjacentStatement)?.groups;
  if (purpose && ownsPronoun(current.honorific, purpose.subject.toLowerCase()) &&
      !ambiguousActor.test(current.sentences[0]) && !namedActor.test(current.sentences[0]) &&
      !conditionalPurpose.test(adjacentStatement)) {
    const { action } = purpose;
    const activity = action.replace(/^collaborates /iu, 'collaborating ');
    facts.push({ category: 'contribution',
      claim: byline + ' is described in the speaker bio as ' + activity + '.', passage, kind: 'responsibility', action });
  }
  return facts;
}
