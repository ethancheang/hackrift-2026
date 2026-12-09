// Match an action and its object. A common URL, person, or event alone says
// nothing about whether a second finding adds a different fact.
const normalise = value => (value ?? '').normalize('NFKC').toLowerCase()
  .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim();
const actions = {
  event: /\b(?:attend(?:ed|ing|s)?|participat(?:e|es|ed|ing) in|(?:took|taking) part in|went to|go(?:ing)? to|was at|were at|joined|wrapped up|(?:participants?|attendees?|attendance) (?:at|of|in))\s+/giu,
  project: /\b(?:built|created|designed|developed|launched|work(?:ed|ing|s)? on)\s+/giu,
  present: /\b(?:present(?:ed|ing|s)?|demonstrat(?:e|ed|ing)|showcas(?:e|ed|ing)|exhibit(?:ed|ing)?|gave a (?:talk|presentation) (?:on|about))\s+/giu,
  work: /\b(?:work(?:ed|ing|s)? (?:for|at|with)|intern(?:ed|ing)? (?:at|with)|employed by)\s+/giu,
  study: /\b(?:(?:studi(?:ed|es)|studying|study|enrolled) at|graduated from)\s+/giu,
  member: /\b(?:(?:a member|part) of|play(?:ed|s)? for)\s+/giu,
  found: /\b(?:co[- ]?founded|founded|helped start|started|set up)\s+/giu,
  represented: /\b(?:represented|representing|spoke for)\s+/giu,
  win: /\b(?:won|winning|took home|winner (?:at|of))\s+/giu,
};
const namedObject = /^[“"']?(?:the\s+|an?\s+)?([\p{Lu}\p{N}][\p{L}\p{M}\p{N}’'&.-]*(?:\s+(?:(?:and|of|the|&)\s+)?[\p{Lu}\p{N}][\p{L}\p{M}\p{N}’'&.-]*)*)/u;

function includesPhrase(text, phrase) {
  return Boolean(phrase) && (' ' + text + ' ').includes(' ' + phrase + ' ');
}

const afterTitle = /^(?:as|at|during|from|in|on|with|where|for|and|alongside|last|this|back|by|before|after|recently|today|yesterday|leh|sia|ah|lah|\d{4})\b/u;

function matchesAction(text, relation, target) {
  const verbs = actions[relation];
  if (!verbs) return false;
  const targets = [target, ...target.split(/\s+(?:and|&)\s+/iu)].map(normalise).filter(Boolean);
  for (const match of text.matchAll(verbs)) {
    const object = text.slice(match.index + match[0].length).replace(/^(?:the|an?)\s+/u, '');
    if (targets.some(title => object === title || object.startsWith(title + ' ') &&
        afterTitle.test(object.slice(title.length + 1)))) return true;
  }
  return relation === 'event' && targets.some(title => ['attendee', 'participant', 'attendance'].some(noun =>
    includesPhrase(text, title + ' ' + noun)));
}

function repeatsProposition(text, p) {
  if (p.kind === 'label' || p.kind === 'profile') return matchesAction(text, p.relation, p.text);
  const predicate = p.predicate || p.text;
  const original = normalise(predicate);
  if (includesPhrase(text, original)) return true;
  // The signed headline and its reviewed paraphrase can use different verbs
  // or put the byline at opposite ends. Compare their activities directly.
  for (const [relation, verbs] of Object.entries(actions)) {
    for (const match of predicate.matchAll(verbs)) {
      const object = namedObject.exec(predicate.slice(match.index + match[0].length))?.[1];
      if (object && matchesAction(text, relation, object)) return true;
    }
  }
  return false;
}

export function answeredQuestionNumber(claim, decisions = []) {
  const text = normalise(claim);
  // A byline or site suffix often follows a vertical bar in an original title.
  const headline = normalise(claim?.split(/[|•]|\s·\s/u)[0]);
  const index = decisions.findIndex(({ proposition, answer }) =>
    proposition && ['yes', 'no'].includes(answer) &&
    (repeatsProposition(text, proposition) || headline !== text && repeatsProposition(headline, proposition)));
  return index < 0 ? null : index + 1;
}

export function markAnsweredFindings(rows, decisions = []) {
  return rows.map(row => {
    const number = row.identityQuestionNumber ?? answeredQuestionNumber(row.claim, decisions);
    if (!number) return row;
    const { dialogueModel, ...evidence } = row;
    return { ...evidence, identityQuestionNumber: number, line: '', dialogueStatus: 'withheld', dialogueReason: 'identity-question' };
  });
}
