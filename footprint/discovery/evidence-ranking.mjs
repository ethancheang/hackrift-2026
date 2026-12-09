import { rankSources } from './ranking.mjs';
import { affiliationCategory } from './affiliation.mjs';
import { fictionalSource } from './fictional-discovery.mjs';
import { clueWords } from './context-credit.mjs';
import { claimId, normaliseClaim } from './discover.mjs';
import { findingNamesSubject, visibleText } from './full-name.mjs';
import { urlKey } from './provider.mjs';
import { publicSourceUrl } from './public-source.mjs';
import { publicMemberUrl, scopedReviewCredit } from './review-passage.mjs';

const publicCategories = new Set(['project', 'talk', 'publication', 'contribution', 'creative', 'community', 'interest', 'anecdote', 'employer', 'school']);
const strengths = { 'same-clause': 3, 'nearby-terms': 2, elsewhere: 1, 'name-only': 0, 'no-clue': 0 };
const publicActivity = /\b(?:project|talk|conference|exhibition|showcase|festival|competition|club|publication|author|workshop|volunteer|performance|performer|concert|programme|research|community|tournament|interview|podcast|speaker|organiser|presented|published|demonstrated|built|illustrated|designed|performed)\b/iu;
const personalInformation = /\b(?:evict\w*|addict\w*|bankrupt\w*|custody|divorc\w*|dating|girlfriend|boyfriend|partner at home|dating profile|bereavement|pregnan\w*|hospitali[sz]\w*|therapy|psychiatr\w*|sexual\w*)\b/iu;

function sourceKey(url, mode) {
  if (mode === 'fictional') {
    const slug = /^fixture:([a-z-]+)$/u.exec(url)?.[1];
    return slug && fictionalSource(slug) ? url : null;
  }
  return publicSourceUrl(url) ? urlKey(url) : null;
}

// Group different pages only when their named credits link to the same member.
// A shared publisher or the spelling of a name is insufficient for this join.
export function collectCandidates(arm, name, mode) {
  const groups = new Map();
  function add(source, category) {
    const verified = Boolean(category);
    if (typeof source?.passage !== 'string' || typeof source.url !== 'string') return;
    const page = sourceKey(source.url, mode);
    if (!page) return;
    const credit = scopedReviewCredit(source.passage, { name, profileUrl: '' });
    if (!credit || personalInformation.test(credit.passage)) return;
    const { passage } = credit;
    const relationship = affiliationCategory(passage, name);
    if (['employer', 'school'].includes(category) && category !== relationship) return;
    if (!verified && !relationship && !publicActivity.test(passage)) return;
    // Review-only originals already contain a safe, plain-text excerpt. Their
    // member links were extracted from that exact credit during original-page retrieval.
    const links = credit.profileLinks ?? (!verified && Array.isArray(source.profileLinks) ? source.profileLinks : []);
    const profiles = [...new Set(links.map(publicMemberUrl).filter(Boolean))];
    if (profiles.length > 1) return;
    const profile = profiles[0] ?? null;
    // Different sections of a programme may credit different namesakes.
    const group = profile ?? (mode === 'fictional' ? page : page + new URL(source.url).hash);
    if (!groups.has(group)) groups.set(group, { profile, rows: new Map() });
    const rows = groups.get(group).rows;
    const key = normaliseClaim(passage);
    if (!rows.has(key)) rows.set(key, { passage, category: category ?? relationship ?? 'public-mention', verified, sources: [] });
    const row = rows.get(key);
    row.verified ||= verified;
    if (verified) row.category = category;
    if (!row.sources.some(existing => sourceKey(existing.url, mode) === page)) {
      const publisher = mode === 'fictional' ? fictionalSource(page.slice('fixture:'.length)).title : new URL(page).hostname;
      row.sources.push({ url: source.url, source: publisher, passage });
    }
  }
  for (const finding of arm.findings ?? []) {
    if (!publicCategories.has(finding?.category) || !findingNamesSubject(finding, name)) continue;
    for (const source of finding.sources) add(source, finding.category);
  }
  for (const source of arm.matchesForReview ?? []) add(source, null);
  return [...groups.values()].map(({ profile, rows }) => ({ profile, rows: [...rows.values()] }));
}

// Count each distinct answer at most once per candidate, regardless of how many
// excerpts or mirrors repeat it. Stable ties retain original discovery order.
export function rankCandidates(groups, name, answers) {
  const clues = [...new Set(answers.map(clueWords).filter(Boolean))];
  return groups.flatMap(group => separateCredits(group, name, clues[0] ?? '')).map(group => {
    const rows = group.rows.map(row => {
      const scores = clues.map(clue => {
        const [match] = rankSources([row], name, clue);
        return strengths[match?.rankTier] ?? 0;
      });
      let exact = scores.filter(score => score === 3).length;
      if (exact === 2) {
        const clauses = row.passage.split(/[;|,!?]|\.(?=\s|$)|\b(?:whereas|while|although|but|interviewed|introduced|thanked)\b/iu);
        const together = clauses.some(passage => {
          const words = ' ' + clueWords(passage) + ' ';
          return words.split(' ' + clueWords(name) + ' ').length === 2 && clues.every(clue =>
            rankSources([{ passage }], name, clue)[0]?.rankTier === 'same-clause');
        });
        if (!together) exact = 1;
      }
      return { ...row, scores, exact,
        score: scores.reduce((sum, score) => sum + score, 0) };
    }).sort((a, b) => b.exact - a.exact || b.score - a.score || Number(b.verified) - Number(a.verified));
    // Both clues should co-occur in a single credit before a single page
    // containing several contributors earns credit for matching both of them.
    const best = rows[0];
    return { ...group, rows, exact: best.exact, score: best.score };
  }).sort((a, b) => b.exact - a.exact || b.score - a.score);
}

function distinctiveLabels(group, name, firstClue) {
  const known = new Set([...clueWords(name).split(' '), ...clueWords(firstClue).split(' ')]);
  const labels = new Set();
  for (const { passage } of group.rows) {
    for (const [label] of visibleText(passage).matchAll(/(?<![\p{L}\p{N}])\p{Lu}[\p{L}\p{M}\d'’\-]*(?:\s+\p{Lu}[\p{L}\p{M}\d'’\-]*)*/gu)) {
      const words = clueWords(label).split(' ').filter(word => word.length > 2 && !known.has(word));
      if (words.length) labels.add(words.join(' '));
    }
  }
  return labels;
}

// Two exhibitors on one programme can have identical names. Keep credits
// together only if they retain another common named activity beyond the first
// answer, or if a credit explicitly links to the same member profile.
function separateCredits(group, name, firstClue) {
  if (group.profile || group.rows.length === 1) return [group];
  const partitions = [];
  for (const row of group.rows) {
    const labels = distinctiveLabels({ rows: [row] }, name, firstClue);
    const same = partitions.find(part => [...labels].some(label => part.labels.has(label)));
    if (same) {
      same.labels = new Set([...labels].filter(label => same.labels.has(label)));
      same.rows.push(row);
    } else {
      partitions.push({ labels, rows: [row] });
    }
  }
  return partitions.map(({ rows }) => ({ profile: null, rows }));
}

export function followUpQuestion(ranked, name, firstClue, topic) {
  const [first, next] = ranked;
  if (!next || first.exact > next.exact || first.score > next.score) return null;
  const firstLabels = distinctiveLabels(first, name, firstClue);
  const competitors = ranked.slice(1).filter(candidate => candidate.score === first.score && candidate.exact === first.exact);
  const differs = competitors.some(group => {
    const other = distinctiveLabels(group, name, firstClue);
    return [...firstLabels].some(label => !other.has(label)) && [...other].some(label => !firstLabels.has(label));
  });
  if (!differs) return null;
  return topic === 'event' || topic === 'performance'
    ? 'What was the name of the project or group you were there with?'
    : 'What other project, group, or event would I see alongside your name?';
}

export function selectFindings(ranked, name) {
  const [winner, runnerUp] = ranked;
  if (!winner) return [];
  const unique = !runnerUp || winner.exact > runnerUp.exact;
  // On multi-person pages, only rows matching the strongest set of clues can
  // speak for the candidate. Other credits can belong to a namesake.
  const best = winner.rows[0];
  const relevant = winner.rows.filter(row => row.exact >= best.exact &&
    best.scores.every((score, index) => row.scores[index] >= score));
  const limit = !winner.profile && (!unique || !best.exact) ? 1 : 3;
  return relevant.slice(0, limit).map((row, index) => {
    const direct = row.verified && unique && row.exact > 0 && row.exact === row.scores.length;
    const quote = '“' + row.passage + '”';
    const introductions = ['I spotted your name in the credits. ', 'This bit about your work caught my eye. ', 'Oh, and you got a mention here too. '];
    const line = direct ? introductions[index] + quote :
      'I found a source that mentions ' + name + '. It says, ' + quote;
    const page = urlKey(row.sources[0].url) ?? row.sources[0].url;
    return { id: claimId('finding', page + ' ' + row.passage),
      category: row.category, claim: row.passage, line, sources: row.sources, attribution: direct ? 'direct' : 'provisional' };
  });
}
