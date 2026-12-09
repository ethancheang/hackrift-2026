import { clueWords, distinctiveClueWords, publicClue } from './context-credit.mjs';
import { containsFullName, visibleText } from './full-name.mjs';

// These are descriptions of the passage, not identity confidence scores.
const reasons = new Map([
  ['same-clause', 'Full name and public clue in the same clause'],
  ['nearby-terms', 'Distinctive clue words in the clause naming the person'],
  ['elsewhere', 'Public clue elsewhere in this passage'],
  ['name-only', 'Full name only'],
  ['no-clue', 'Original order, no usable clue'],
]);
const tiers = [...reasons.keys()];
const clauseBreak = /[\n;|,!?]|\.(?=\s|$)|\b(?:whereas|while|although|but|interviewed|introduced|according to|thanked)\b/iu;
// A second subject doing its own work starts a separate credit. Coordinated
// verbs such as "designed and presented" still describe the first subject.
const secondSubject = /\b(?:and|or|yet|watched|saw)\s+(?=(?:(?:\p{Lu}[\p{L}\p{M}’'-]*\s+){1,4}|(?:he|she|they)\s+)(?:[\p{L}]+(?:ed|s)|built|made|led|wrote|ran|sang|spoke|won|present|perform|build|create)\b)/gu;
const negativeCredit = /\b(?:not|never|unrelated|neither|without|didn['’]t|wasn['’]t|isn['’]t)\b/iu;

function passageTier(passage, name, clue, terms) {
  let tier = 'name-only';
  for (const clause of visibleText(passage).replace(secondSubject, '\n').split(clauseBreak)) {
    if (negativeCredit.test(clause)) continue;
    const words = clueWords(clause);
    const fullClue = (' ' + words + ' ').includes(' ' + clue + ' ');
    if (containsFullName(clause, name)) {
      if (fullClue) return 'same-clause';
      const wordSet = new Set(words.split(' '));
      if (terms.length >= 2 && terms.every(term => wordSet.has(term))) tier = 'nearby-terms';
    } else if (fullClue && tier === 'name-only') {
      tier = 'elsewhere';
    }
  }
  return tier;
}

// The caller can retain the evidence tier per source so an offline replay
// preserves the order without storing the volunteer's answer.
export function rankSources(matches, name, answer, recordedTiers = {}) {
  const clue = publicClue(answer, name);
  const terms = clue ? distinctiveClueWords(clue, name) : [];
  const ranked = [];
  for (const match of matches) {
    if (!containsFullName(match.passage, name)) continue;
    let tier = 'no-clue';
    if (clue) tier = passageTier(match.passage, name, clue, terms);
    else if (recordedTiers && Object.hasOwn(recordedTiers, match.id) && reasons.has(recordedTiers[match.id])) {
      tier = recordedTiers[match.id];
    }
    ranked.push({ ...match, rankTier: tier, rankReason: reasons.get(tier) });
  }
  // Native stable sorting retains discovery order for equally supported pages.
  ranked.sort((left, right) => tiers.indexOf(left.rankTier) - tiers.indexOf(right.rankTier));
  return ranked.map((match, index) => ({ ...match, rank: index + 1 }));
}
