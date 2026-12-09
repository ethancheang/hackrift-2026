export const clueWords = text => text.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim();
const readable = text => text.replace(/\[([^\]]+)\]\(https?:\/\/[^\s)]+\)/gi, '$1');
const generic = new Set(('a an the is my our was i me at in from of for and yes no skip none unsure unknown ' +
  'student volunteer school college university club project society association community singapore engineering music arts ' +
  'team company work worked member part involved associated with took helped joined built made created event organisation activity public').split(' '));
const answerPrefix = /^(?:i (?:worked on|helped with|took part in|participated in|volunteered (?:at|with|for)|was (?:a member|part) of|am (?:a member|part) of|play(?:ed)? for|joined|built|created)|my (?:project|club|team|organisation|activity) (?:is|was)(?: called)?)\s+(?:the\s+)?/iu;
const spokenTitlePrefix = /^(?:i (?:recently )?(?:attended|went to)(?: the)?|it (?:was|is) called)(?:\s+|$)/iu;
const privateClue = /@|https?:|www\.|(?:[\p{L}\d-]+\.)+[\p{L}]{2,}\b|\d(?:[ ()+.\-]*\d){6}|\b(?:password|passcode|address|postcode|email|phone|medical|diagnosis|sexual|religion)\b|\b\d+\s+.{0,90}\b(?:street|road|avenue|lane|drive|crescent|close|block|unit)\b/iu;
const negativeAnswer = /\b(?:no|not|never|none|neither|unrelated|unsure|uncertain|don['’]t|didn['’]t|wasn['’]t|can['’]t)\b/iu;
const nonAnswer = /^(?:(?:to be honest|honestly|sorry)[ ,]+)?(?:perhaps|maybe|probably|possibly|i (?:think|guess|suppose) so|i (?:forget|forgot)|i cannot (?:remember|recall|say|tell|name|think of)(?: (?:it|one|any|anything|the name|right now))?)$/iu;
const personalDate = /\b(?:born|birth(?:day|date|year)?|dob|aged?|years? old)\b|^(?:\d{1,2}(?:st|nd|rd|th)?[\s.\-]+)?(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)[\s.\-]+(?:\d{1,2}(?:st|nd|rd|th)?[,\s.\-]+)?\d{4}\.?$/iu;

export function distinctiveClueWords(clue, name) {
  const nameWords = new Set(clueWords(name).split(' '));
  return [...new Set(clue.split(' ').filter(word => (word.length >= 3 || /\p{Script=Han}/u.test(word)) &&
    /\p{L}/u.test(word) && !generic.has(word) && !nameWords.has(word)))];
}

export function publicClueTitle(answer, name) {
  if (typeof answer !== 'string' || typeof name !== 'string' || answer.length > 120 ||
      !/^[\p{L}\p{M}\p{N} ,.()'’&+\-]+$/u.test(answer) || privateClue.test(answer) ||
      negativeAnswer.test(answer)) return '';
  const phrase = answer.trim().replace(/ +/gu, ' ').replace(/[.,]+$/u, '').replace(spokenTitlePrefix, '');
  const nameReply = phrase.replace(/^(?:my (?:full )?name is|i am|i['’]m)\s+/iu, '');
  if (nonAnswer.test(phrase) || clueWords(nameReply) === clueWords(name)) return '';
  const title = phrase.replace(answerPrefix, '');
  const clue = title === phrase ? title : title.replace(/\s+project$/iu, '');
  return !personalDate.test(clue) && distinctiveClueWords(clueWords(clue), name).length ? clue : '';
}

export function publicClue(answer, name) {
  return clueWords(publicClueTitle(answer, name));
}

function containsPhrase(text, phrase) {
  return (' ' + clueWords(readable(text)) + ' ').includes(' ' + phrase + ' ');
}

// The clue must identify the named person in this credit or in its immediate
// source heading. A snippet or an affiliation seen in another speaker's entry
// is never evidence for this one.
export function corroboratedCredits(text, identity, clue, candidates) {
  if (!clue) return [];
  const name = clueWords(identity.name);
  const result = [];
  for (const credit of candidates) {
    let original = credit.original;
    if (!containsPhrase(original, name)) continue;
    const clauses = readable(original).split(/;|\b(?:whereas|while|although|but|interviewed|introduced|according to)\b/i);
    const direct = clauses.some(clause => containsPhrase(clause, name) && containsPhrase(clause, clue));
    if (!direct) {
      const at = text.indexOf(original);
      if (at < 0 || text.indexOf(original, at + 1) !== -1) continue;
      const previous = text.slice(0, at).match(/(?:^|\n)([^\r\n]{1,160})(\r?\n[ \t]*(?:\r?\n[ \t]*)?)$/);
      if (!previous || clueWords(readable(previous[1])) !== clue) continue;
      original = previous[1] + previous[2] + original;
    }
    result.push({ ...credit, original,
      attribution: 'The original links the named subject to the public clue in your answer within the same credit or its heading. Review this match.' });
  }
  return result;
}
