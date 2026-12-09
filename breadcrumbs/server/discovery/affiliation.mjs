import { visibleText } from './full-name.mjs';

export const isAffiliationCategory = category => category === 'employer' || category === 'school';

const employment = /^(?:(?:currently|formerly|previously) )?(?:(?:works|worked|used to work) (?:for|at)|(?:is|was) (?:employed by|an employee (?:of|at)))\s+/iu;
const education = /^(?:(?:currently|formerly|previously) )?(?:studies at|studied at|graduated from|(?:is|was) (?:studying at|enrolled at))\s+/iu;
const employmentTitle = /^(?:(?:senior|junior|lead|principal|founding|chief|technical|programme|program|product|operations|software|research|engineering|assistant|associate|sustainability|digital|transformation|data|science|business|marketing|visual|graphic) ){0,5}(?:engineer|manager|director|developer|analyst|designer|scientist|officer|editor|lecturer|professor|teacher|intern|consultant|founder|co-founder|CEO|CIO|COO|CTO) (?:at|for|of)\s+/iu;
const educationTitle = /^(?:student|undergraduate(?: student)?|postgraduate(?: student)?|graduate|alumnus|alumna|doctoral (?:student|candidate)|PhD (?:student|candidate)) (?:at|of)\s+/iu;
const membership = /^(?:(?:currently|formerly|previously) )?(?:(?:is|was) (?:a member|part) of|(?:plays|played) for)\s+/iu;
const properName = /^(?:(?:the|The) )?\p{Lu}[\p{L}\p{M}\p{N}&’'-]*(?:\s+(?:(?:of|and|the|for|&)\s+)*\p{Lu}[\p{L}\p{M}\p{N}&’'-]*){0,9}/u;
const institution = /\b(?:university|institute|polytechnic|school|college|academy|conservatoire)\b/iu;
const occasion = /\b(?:event|conference|festival|showcase|hackathon|meetup|fair|camp|tournament|workshop|competition|concert|open day|summer school)\b/iu;
const uncertain = /\b(?:not|never|might|maybe|possibly|rumour|allegedly|apparently|supposedly|pretend|fictional|hypothetical|unconfirmed|incorrect|false|volunteer(?:ed|ing)?)\b/iu;
const interview = /^Speaking in (?:an? )?(?:exclusive )?interview with [\p{L}\p{N} '&.-]{2,75},\s+/iu;
const firstPerson = new Map([['am', 'is'], ['was', 'was'], ['work', 'works'], ['worked', 'worked'], ['study', 'studies'],
  ['studied', 'studied'], ['graduated', 'graduated'], ['play', 'plays'], ['played', 'played']]);

// Require the named subject to be the grammatical subject of an explicit
// relationship. A speaker's venue and a colleague's affiliation are separate.
export function namedAffiliation(passage, name) {
  const text = visibleText(passage).normalize('NFC').replace(/\s+/gu, ' ').trim();
  const introduction = interview.exec(text);
  const line = introduction ? text.slice(introduction[0].length) : text;
  const subject = name?.normalize('NFC').replace(/\s+/gu, ' ').trim();
  if (!subject || line.slice(0, subject.length).toLowerCase() !== subject.toLowerCase()) return null;
  const remaining = line.slice(subject.length);
  if (!/^[ ,|]/u.test(remaining)) return null;
  const card = /^(?:\s*,\s*|\s+[|\u2013\u2014]\s+)/u.exec(remaining);
  if (introduction && !card) return null;
  const predicate = (card ? remaining.slice(card[0].length) : remaining.trimStart()).trim();
  if (uncertain.test(predicate) || predicate.includes('?')) return null;
  const titled = /^(?:(?:currently|formerly|previously) )?(?:(?:is|was) (?:an?|the) |(?:works|worked|serves|served) as (?:an? |the )?)/iu.exec(predicate);
  const role = titled ? predicate.slice(titled[0].length) : card ? predicate : '';
  for (const [category, relationship, title] of [['employer', employment, employmentTitle], ['school', education, educationTitle], ['membership', membership]]) {
    const clause = relationship.exec(predicate);
    const titlePhrase = clause ? null : title?.exec(role);
    if (!clause && !titlePhrase) continue;
    const verb = clause?.[0] ?? (titled?.[0] || '') + titlePhrase[0];
    const target = predicate.slice(verb.length);
    const organisation = properName.exec(target)?.[0];
    if (!organisation || occasion.test(organisation) || /['’]s$/iu.test(organisation)) continue;
    const remainder = target.slice(organisation.length).trimStart();
    if (/^(?:open day|event|festival|workshop|fundraiser)\b/iu.test(remainder)) continue;
    if (category === 'school' && !institution.test(organisation) && !/^[A-Z]{2,10}$/u.test(organisation)) continue;
    const past = Boolean(introduction) || /\b(?:formerly|previously|worked|used to|was|studied|graduated|graduate|alumn\w+|played)\b/iu.test(verb);
    const roleTitle = titlePhrase?.[0].trim().replace(/\s+(?:at|for|of)$/iu, '');
    return { category, organisation, past, ...(roleTitle && { title: roleTitle }) };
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
