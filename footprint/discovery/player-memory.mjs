import { claimId } from './discover.mjs';
import { publicSourceUrl } from './public-source.mjs';

// These captions explicitly describe the author's own experience. Complete
// clauses keep names of relatives, bystanders, and locations out of the finding.
const photo = /^I (shared|posted) (?:a throwback|an old) (?:photo|picture) (?:from|of) my (?:first|school) (?:race|concert|performance|competition|recital|tournament)[.!]?$/iu;
const hobby = /^I (?:learned|learnt) (to (?:bake(?: bread)?|cook|knit|sew|cycle|swim|dance|play (?:chess|guitar|the piano))) with my (family|mum|dad|mother|father|grandma|grandmother|grandpa|grandfather|sister|brother)[.!]?$/iu;
const pastime = /^(?:In my (?:free|spare) time,? )?I (enjoy (?:playing (?:chess|board games|badminton|tennis|football|basketball|the piano|guitar)|making pottery|baking(?: bread)?|hiking|cycling|swimming|birdwatching|gardening|knitting|painting|running|photography)|play (?:chess|board games|badminton|tennis|football|basketball|the piano|guitar) in my spare time)[.!]?$/iu;
const personalPhoto = /^I (?:posted|shared|published) (?:a family (?:photo|picture)|a (?:photo|picture) of my family|(?:an? (?:old|embarrassing|awkward)|a throwback) (?:photo|picture) of myself)(?=[.!]?$| (?:at|from|on|with|when|where)\b| \[…\]$)/iu;

function signedCaption(text, names, url) {
  if (!publicSourceUrl(url) || typeof text !== 'string') return null;
  const lines = text.split(/\r?\n/u).map(line => line.trim()).filter(Boolean);
  const index = lines[0]?.startsWith('# ') ? 1 : 0;
  const byline = /^By\s+([\s\S]+)$/iu.exec(lines[index] ?? '')?.[1] ?? '';
  const link = /^\[([^\]]+)\]\((https:\/\/[^\s)]+)\)$/iu.exec(byline);
  if (link && !publicSourceUrl(link[2])) return null;
  const author = link?.[1] ?? byline;
  if (!author || !names.some(name => author.normalize('NFC').toLowerCase() === name.normalize('NFC').toLowerCase())) return null;
  const caption = lines[index + 1] ?? '';
  return { author, caption };
}

const firstPersonEmail = /^(?:my (?:personal )?e-?mail(?: address)? is|e-?mail me at)\s+[\w.+%-]+@[\w.-]+\.[a-z]{2,}\b/iu;
const month = '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const day = '(?:0?[1-9]|[12][0-9]|3[01])(?:st|nd|rd|th)?';
const firstPersonBirthday = new RegExp('^(?:my birthday is(?: on)?|I was born on)\\s+(?:' + day + '\\s+' + month + '|' + month + '\\s+' + day + ')\\b', 'iu');

// Only the disclosure type and signed byline leave here. The caller discards
// this page body before scoring candidates or sending passages to a model.
export function signedExposure(text, names, url) {
  const signed = signedCaption(text, names, url);
  if (!signed) return null;
  const kind = firstPersonEmail.test(signed.caption) ? 'email' : firstPersonBirthday.test(signed.caption) ? 'birthday' : null;
  return kind ? { kind, matchedName: signed.author, url } : null;
}

export function playerMemoryFinding(text, { name }, url) {
  const signed = signedCaption(text, [name], url);
  if (!signed) return null;
  const { author, caption } = signed;
  const family = hobby.exec(caption);
  const interest = pastime.exec(caption)?.[1];
  const shared = personalPhoto.exec(caption)?.[0];
  if (!shared && !family && !interest && !photo.test(caption)) return null;
  const excerpt = shared && shared.length < caption.replace(/[.!]$/u, '').length ? shared + ' […]' : caption;
  const fact = interest ? interest.replace(/\bmy\b/iu, 'their') : family ? 'learnt ' + family[1] + ' with family' : (shared ?? caption).slice(2)
    .replace(/\bmyself\b/iu, 'themselves').replace(/\bmy\b/iu, 'their').replace(/[.!]$/u, '');
  const claim = author + ' wrote that they ' + fact + '.';
  const exposure = interest ? 'The signed post identifies a personal pastime.' : family ? 'The signed post connects a family relationship to a personal hobby.' :
    'The signed caption makes the existence and context of a personal photo discoverable by name.';
  return { id: claimId('memory', claim), category: 'anecdote', claim, sources: [{
    url, source: new URL(url).hostname, matchedName: author, selfDisclosure: true, exposure,
    passage: 'By ' + author + '\n' + excerpt,
  }] };
}
