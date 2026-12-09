import { visibleText } from './full-name.mjs';

export const isAffiliationCategory = category => category === 'employer' || category === 'school';

const employment = /^(?:(?:currently|formerly|previously) )?(?:(?:works|worked|used to work) (?:for|at)|(?:is|was) (?:employed by|an employee (?:of|at)|(?:an?|the) (?:(?:senior|junior|lead|principal|founding|chief|technical|programme|program|software|research|engineering|assistant) ){0,3}(?:engineer|manager|director|developer|analyst|designer|scientist|editor|lecturer|professor|teacher) (?:at|for)))\s+/iu;
const education = /^(?:(?:currently|formerly|previously) )?(?:studies at|studied at|graduated from|(?:is|was) (?:studying at|enrolled at|(?:an?|the) (?:student|undergraduate|postgraduate|graduate|alumnus|alumna) (?:at|of)))\s+/iu;
const membership = /^(?:(?:currently|formerly|previously) )?(?:(?:is|was) (?:a member|part) of|(?:plays|played) for)\s+/iu;
const properName = /^(?:(?:the|The) )?\p{Lu}[\p{L}\p{M}\p{N}&’'-]*(?:\s+(?:(?:of|and|the|for|&)\s+)*\p{Lu}[\p{L}\p{M}\p{N}&’'-]*){0,9}/u;
const institution = /\b(?:university|institute|polytechnic|school|college|academy|conservatoire)\b/iu;
const occasion = /\b(?:event|conference|festival|showcase|hackathon|meetup|fair|camp|tournament|workshop|competition|concert|open day|summer school)\b/iu;
const uncertain = /\b(?:not|never|might|maybe|possibly|rumour|allegedly|apparently|supposedly|pretend|fictional|hypothetical|unconfirmed|incorrect|false|volunteer(?:ed|ing)?)\b/iu;
const firstPerson = new Map([['am', 'is'], ['was', 'was'], ['work', 'works'], ['worked', 'worked'], ['study', 'studies'],
  ['studied', 'studied'], ['graduated', 'graduated'], ['play', 'plays'], ['played', 'played']]);

// Require the named subject to be the grammatical subject of an explicit
// relationship. A speaker's venue and a colleague's affiliation are separate.
export function namedAffiliation(passage, name) {
  const line = visibleText(passage).normalize('NFC').replace(/\s+/gu, ' ').trim();
  const subject = name?.normalize('NFC').replace(/\s+/gu, ' ').trim();
  if (!subject || line.slice(0, subject.length).toLowerCase() !== subject.toLowerCase() ||
      !/^[ ,]/u.test(line.slice(subject.length))) return null;
  const predicate = line.slice(subject.length).replace(/^[ ,]+/u, '');
  if (uncertain.test(predicate) || predicate.includes('?')) return null;
  for (const [category, relationship] of [['employer', employment], ['school', education], ['membership', membership]]) {
    const verb = relationship.exec(predicate);
    if (!verb) continue;
    const target = predicate.slice(verb[0].length);
    const organisation = properName.exec(target)?.[0];
    if (!organisation || occasion.test(organisation) || /['’]s$/iu.test(organisation)) continue;
    const remainder = target.slice(organisation.length).trimStart();
    if (/^(?:open day|event|festival|workshop|fundraiser)\b/iu.test(remainder)) continue;
    if (category === 'school' && !institution.test(organisation) && !/^[A-Z]{2,10}$/u.test(organisation)) continue;
    const past = /\b(?:formerly|previously|worked|used to|was|studied|graduated|graduate|alumn\w+|played)\b/iu.test(verb[0]);
    return { category, organisation, past };
  }
  return null;
}

export function affiliationCategory(passage, name) {
  const affiliation = namedAffiliation(passage, name);
  return isAffiliationCategory(affiliation?.category) ? affiliation.category : null;
}

export function signedAffiliation(statement, name) {
  const first = /^I ((?:currently |previously |formerly )?)([a-z]+)\s+(.+)$/u.exec(statement ?? '');
  return first && firstPerson.has(first[2])
    ? namedAffiliation(`${name} ${first[1]}${firstPerson.get(first[2])} ${first[3]}`, name) : null;
}
