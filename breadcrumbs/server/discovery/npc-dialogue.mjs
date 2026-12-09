import { discoveryFirstName } from './full-name.mjs';
import { originalRole } from './role-candidates.mjs';
import { isAffiliationCategory, namedAffiliation } from './affiliation.mjs';
import { biographyAffiliations } from './review-passage.mjs';

const words = value => value.normalize('NFKC').toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
const spokenPunctuation = text => text.replace(/\s*\u2014\s*/gu, ', ');

export function tidyNpcLine(line) {
  return line.replace(/(\b(?:at|with|for) )([^.!?,;]+?) \1\2(?=(?: (?:leh|ah|right))?[.!?]?$)/iu, '$1$2');
}

// Do not shorten a named project or employer to remove the player's surname.
// A different credit can be spoken; the untouched original remains in the citation.
export function npcVoice({ firstName, displayName, nameVariants = [] }) {
  const address = firstName ?? discoveryFirstName({ name: displayName });
  const allowed = new Set(words(address));
  const names = [displayName, ...nameVariants].filter(Boolean).map(words);
  const otherNames = new Set(names.flat().filter(word => !allowed.has(word)));
  return { address, canSay(text) {
    if (!text) return false;
    const utterance = words(text);
    if (utterance.some(word => otherNames.has(word))) return false;
    const phrase = ' ' + utterance.join(' ') + ' ';
    return !names.some(parts => parts.length > allowed.size && phrase.includes(' ' + parts.join(' ') + ' '));
  } };
}

const questions = {
  work: ['worked with', 'the organisation'], project: ['worked on', 'the project'],
  study: ['studied at', 'the institution'], event: ['took part in', 'the event'],
  present: ['presented', 'the work'], found: ['helped start', 'the organisation'], represented: ['represented', 'the organisation'],
};

export function questionLine(proposition, voice) {
  const { address, canSay } = voice;
  if (proposition.kind === 'label' && Object.hasOwn(questions, proposition.relation)) {
    const [verb, generic] = questions[proposition.relation];
    const target = canSay(proposition.text) ? spokenPunctuation(proposition.text) : generic + ' in that source';
    return `${address}, you ${verb} ${target} ah?`;
  }
  return canSay(proposition.predicate) ? `${address}, you ${spokenPunctuation(proposition.predicate)} ah?` :
    `${address}, is the public credit in that source yours ah?`;
}

const secondPerson = new Map(Object.entries({
  is: 'are', was: 'were', has: 'have', leads: 'lead', works: 'work', lists: 'list',
  serves: 'serve', teaches: 'teach', writes: 'write', researches: 'research', describes: 'describe',
  studies: 'study', coordinates: 'coordinate', plays: 'play', directs: 'direct',
}));
const categories = { project: 'project credit', employer: 'role', school: 'education record', talk: 'speaking credit',
  publication: 'publication credit', creative: 'creative credit', contribution: 'contribution', community: 'community credit' };

function signedPostLine(title, address, direct) {
  const sentence = title.replace(/[.!\u2026]+$/u, '').trimEnd();
  const visit = /^(?:I )?had the chance to attend ([^.!?\u2026]{1,100})$/iu.exec(sentence);
  const recap = /^(?:I |we )?just wrapped up ([^.!?\u2026,]{1,100})(?=,|$)/iu.exec(sentence);
  const topic = visit ? 'going to ' + visit[1].replace(/\s+recently$/iu, '') : recap?.[1];
  const writer = direct ? 'you' : 'someone with your name';
  return topic ? `${address}, ${writer} posted about ${topic} leh.` :
    `${address}, I saw ${direct ? 'your post' : 'a post with your name'}. It starts, “${title}”`;
}

export function athleticsFindingLine(events, { address }, direct) {
  const last = events.at(-1);
  const rest = events.slice(0, -1);
  const list = rest.length ? rest.join(', ') + (rest.length > 1 ? ', and ' : ' and ') + last : last;
  return direct ? "Eh " + address + ", you've got the " + list + " on your athletics profile ah?" :
    'Eh ' + address + ', I saw a World Athletics profile with your name. Got the ' + list + ' listed there leh.';
}

export function athleticsPerformanceLine({ season, event, mark }, { address }, direct) {
  return direct ? 'Eh ' + address + ', your ' + season + ' season best for the ' + event + ' was ' + mark + ' seconds ah?' :
    'Eh ' + address + ', someone with your name clocked ' + mark + ' seconds for the ' + event + '. ' + season + ' season best on World Athletics leh.';
}

export function affiliationFindingLine(proof, voice, direct) {
  if (!isAffiliationCategory(proof?.category) || !voice.canSay(proof.organisation)) return '';
  const education = proof.category === 'school';
  if (education && proof.past && voice.canSay(proof.title) && /\b(?:degree|bachelor|master|doctorate|PhD|diploma)\b/iu.test(proof.title)) {
    const graduation = 'graduated from ' + proof.organisation + ' with a ' + proof.title;
    return direct ? voice.address + ', you ' + graduation + ' ah?' :
      voice.address + ', I read about someone with your name who ' + graduation + ' leh.';
  }
  const [secondPerson, thirdPerson, past] = education ? ['study', 'studies', 'studied'] : ['work', 'works', 'worked'];
  const action = proof.past ? past : direct ? secondPerson : thirdPerson;
  const title = !education && voice.canSay(proof.title) ? ' as ' + proof.title : '';
  const credit = action + ' at ' + proof.organisation + title;
  if (direct) return voice.address + ', you ' + credit + ' ah?';
  return voice.address + ', I read about someone with your name who ' + credit + ' leh.';
}

export function sourcedDegreeDetail(source, name) {
  if (!source.biographyClaim) return null;
  const proof = biographyAffiliations(source.passage, name, source.url).find(fact =>
    fact.claim === source.biographyClaim && fact.category === 'school' && fact.past && fact.title);
  if (!proof) return null;
  const containsInstitution = (' ' + words(proof.title).join(' ') + ' ').includes(' ' + words(proof.organisation).join(' ') + ' ');
  return containsInstitution ? null : { claim: name + ' earned a ' + proof.title + '.', title: proof.title };
}

export function degreeFindingLine(degree, voice, direct) {
  if (!voice.canSay(degree.title)) return '';
  const subject = direct ? 'you' : 'I read about someone with your name who';
  return voice.address + ', ' + subject + ' earned a ' + degree.title + (direct ? ' ah?' : ' leh.');
}

export function findingLine(row, byline, voice, direct) {
  const { address, canSay } = voice;
  const statement = row.passage.trim().replace(/[.!]+$/u, '');
  const at = statement.toLowerCase().indexOf(byline.toLowerCase());
  const tail = at < 0 ? '' : statement.slice(at + byline.length);
  if (at === 0 && /^(?:\s|, (?:said\b|also (?:called|known as) ))/iu.test(tail)) {
    // Skip a parenthetical alias as a unit; the name on the citation stays intact.
    const predicate = tail.replace(/^, also (?:called|known as) [^,]{1,70},\s*|^, (?=said\b)/iu, '').trimStart();
    const head = /^((?:(?:previously|formerly|recently|currently|also) )?)([a-z]+)\b/iu.exec(predicate);
    const verb = head?.[2].toLowerCase();
    if (verb && head[2] === verb && canSay(predicate) && !/[\r\n]/u.test(predicate) &&
      (secondPerson.has(verb) || /[a-z]{2,}ed$/u.test(verb) || /^co-(?:founded|designed|authored|led)\b/iu.test(predicate) ||
      ['built', 'wrote', 'spoke', 'took', 'won', 'gave', 'led', 'ran', 'said', 'made', 'spent'].includes(verb))) {
      const spoken = spokenPunctuation(head[1] + (secondPerson.get(verb) ?? verb) + predicate.slice(head[0].length))
        .replace(/\b(in|during) (?:his|her|their) ((?:spare|free) time)\b/giu, '$1 your $2');
      return direct ? `${address}, you ${spoken} leh.` :
        `${address}, I read about someone with your name who ${spokenPunctuation(predicate)} leh.`;
    }
  }
  if (at === 0 && canSay(tail)) {
    const member = /^\s*\|\s*([\p{Lu}][\p{L}\p{M}\d&'’ .-]{2,70}) Member$/u.exec(tail);
    if (member) return direct ? `${address}, this source lists you as a member of ${member[1]} leh.` :
      `${address}, this source lists a member of ${member[1]}.`;
    const title = /^\s*[-:|]\s*((?:co-founder|founder|chair|director|speaker|organiser|president)\s*\|\s*[^|\r\n]{2,70})$/iu.exec(tail);
    if (title && !title[1].includes('\u2014')) {
      return `${address}, ${direct ? 'this is your listing leh' : 'look at this listing'}. It reads “${title[1]}”.`;
    }
  }
  // A publisher can credit the subject mid-sentence. Keep the full issuer and
  // relationship, and replace only the grammatical object with "you".
  const issuer = at > 0 && /^([\p{L}\p{N} ’'&.-]{1,75}) (lists?|listed|credits?|credited|names?|named) $/iu.exec(statement.slice(0, at));
  if (issuer && !/\b(?:not|never|might|may|would|could)\b/iu.test(issuer[1]) &&
      /^\s+(?:as|in|on|for|among|with)\s+\S/iu.test(tail) && canSay(issuer[1] + tail)) {
    const subject = issuer[1].replace(/^The /u, 'the ');
    const credit = spokenPunctuation(subject + ' ' + issuer[2] + ' you' + tail);
    return direct ? `${address}, ${credit} leh.` :
      `${address}, ${spokenPunctuation(subject + ' ' + issuer[2] + ' someone' + tail)}.`;
  }
  if (at === 0 && row.category === 'employer' && canSay(tail)) {
    const role = originalRole({ url: row.sources[0].url, passage: statement }, byline)?.split('|')[0];
    const [descriptor, next] = tail.trim().replace(/^[,:|]\s*/u, '').split(/\s*\|\s*/u);
    const employer = descriptor.includes(',') ? descriptor.split(',').at(-1).trim() : next;
    // A trailing site title after a bar cannot replace an employer explicitly named before it.
    const credit = /\s(?:at|with|for)\s+\S/iu.test(descriptor) ? descriptor : employer && role + ' at ' + employer;
    if (role && credit) {
      return direct ? `${address}, this source lists you as ${credit} leh.` :
        `${address}, the listing gives the role as ${credit}.`;
    }
  }
  const affiliation = affiliationFindingLine(namedAffiliation(statement, byline), voice, direct);
  if (affiliation) return affiliation;
  const header = row.passage.trim();
  const endByline = ' | ' + byline;
  if (header.toLowerCase().endsWith(endByline.toLowerCase())) {
    const title = header.slice(0, -endByline.length);
    if (title.length <= 280 && /^(?:I |We |Our team |Just wrapped up |Had the chance to )/iu.test(title) &&
        !/[\r\n\u2014]/u.test(title) && canSay(title)) {
      return signedPostLine(title, address, direct);
    }
  }
  const label = categories[row.category] ?? 'public credit';
  return direct ? `${address}, the source links this ${label} to you leh.` :
    `${address}, this page includes a ${label}.`;
}
