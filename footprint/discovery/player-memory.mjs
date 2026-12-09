import { claimId } from './discover.mjs';
import { publicSourceUrl } from './public-source.mjs';

// These captions explicitly describe the author's own experience. Complete
// clauses keep names of relatives, bystanders, and locations out of the finding.
const photo = /^I (shared|posted) (?:a throwback|an old) (?:photo|picture) (?:from|of) my (?:first|school) (?:race|concert|performance|competition|recital|tournament)[.!]?$/iu;
const hobby = /^I (?:learned|learnt) (to (?:bake(?: bread)?|cook|knit|sew|cycle|swim|dance|play (?:chess|guitar|the piano))) with my (family|mum|dad|mother|father|grandma|grandmother|grandpa|grandfather|sister|brother)[.!]?$/iu;
const personalPhoto = /^I (?:posted|shared|published) (?:a family (?:photo|picture)|a (?:photo|picture) of my family|(?:an? (?:old|embarrassing|awkward)|a throwback) (?:photo|picture) of myself)(?=[.!]?$| (?:at|from|on|with|when|where)\b| \[…\]$)/iu;

export function playerMemoryFinding(text, { name }, url) {
  if (!publicSourceUrl(url) || typeof text !== 'string') return null;
  const lines = text.split(/\r?\n/u).map(line => line.trim()).filter(Boolean);
  const index = lines[0]?.startsWith('# ') ? 1 : 0;
  const byline = /^By\s+([\s\S]+)$/iu.exec(lines[index] ?? '')?.[1] ?? '';
  const link = /^\[([^\]]+)\]\((https:\/\/[^\s)]+)\)$/iu.exec(byline);
  if (link && !publicSourceUrl(link[2])) return null;
  const author = link?.[1] ?? byline;
  if (!author || author.normalize('NFC').toLowerCase() !== name.normalize('NFC').toLowerCase()) return null;
  const caption = lines[index + 1] ?? '';
  const family = hobby.exec(caption);
  const shared = personalPhoto.exec(caption)?.[0];
  if (!shared && !family && !photo.test(caption)) return null;
  const excerpt = shared && shared.length < caption.replace(/[.!]$/u, '').length ? shared + ' […]' : caption;
  const fact = family ? 'learnt ' + family[1] + ' with family' : (shared ?? caption).slice(2)
    .replace(/\bmyself\b/iu, 'themselves').replace(/\bmy\b/iu, 'their').replace(/[.!]$/u, '');
  const claim = author + ' wrote that they ' + fact + '.';
  const exposure = family ? 'The signed post connects a family relationship to a personal hobby.' :
    'The signed caption makes the existence and context of a personal photo discoverable by name.';
  return { id: claimId('memory', claim), category: 'anecdote', claim, sources: [{
    url, source: new URL(url).hostname, matchedName: author, selfDisclosure: true, exposure,
    passage: 'By ' + author + '\n' + excerpt,
  }] };
}
