import { rankSources } from './ranking.mjs';
import { affiliationCategory, isAffiliationCategory } from './affiliation.mjs';
import { fictionalSource } from './fictional-discovery.mjs';
import { clueWords, distinctiveClueWords, publicClue } from './context-credit.mjs';
import { claimId, isPublicFindingCategory, normaliseClaim } from './discover.mjs';
import { findingNamesSubject, visibleText } from './full-name.mjs';
import { urlKey } from './provider.mjs';
import { publicSourceUrl } from './public-source.mjs';
import { publisher } from './retrieval.mjs';
import { publicMemberUrl, scopedReviewCredit } from './review-passage.mjs';

// A clue elsewhere in a passage can describe someone else.
const strengths = { 'same-clause': 3, 'nearby-terms': 2 };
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
    if (isAffiliationCategory(category) && category !== relationship) return;
    if (!verified && !relationship && !publicActivity.test(passage)) return;
    // Review-only originals already contain a safe, plain-text excerpt. Their
    // member links were extracted from that exact credit during original-page retrieval.
    const links = credit.profileLinks ?? (!verified && passage === source.passage && Array.isArray(source.profileLinks)
      ? source.profileLinks : []);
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
    if (!isPublicFindingCategory(finding?.category) || !findingNamesSubject(finding, name)) continue;
    for (const source of finding.sources) add(source, finding.category);
  }
  for (const source of arm.matchesForReview ?? []) add(source, null);
  return [...groups.values()].map(({ profile, rows }) => ({ profile, rows: [...rows.values()] }));
}

// A second publisher adds support only when it credits the same linked member
// in different words. Additional copies of one credit add no weight.
function corroborated(group) {
  if (!group.profile || group.rows.length < 2) return false;
  const publications = group.rows.map(row => new Set(row.sources.map(source => publisher(source.url))));
  // If a single publisher carries every credit, reprints cannot elevate it.
  return publications.reduce((shared, others) => shared.intersection(others)).size === 0;
}

function withoutReprints(groups) {
  const credits = groups.map(group => new Set(group.rows.map(row => normaliseClaim(row.passage))));
  return groups.filter((group, i) => {
    if (group.profile) return true;
    return !credits.some((other, j) => {
      if (i === j || !credits[i].isSubsetOf(other)) return false;
      return groups[j].profile || other.size > credits[i].size || j < i;
    });
  });
}

// Player clues take priority. With equal clue support, prefer corroboration,
// an explicitly named member, and grounded credits, then the search order.
export function rankCandidates(groups, name, answers) {
  const clues = [...new Set(answers.map(answer => publicClue(answer, name)).filter(Boolean))];
  const ranked = groups.flatMap(group => separateCredits(group, name)).map(group => {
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
    return { ...group, rows, exact: best.exact, score: best.score, corroborated: corroborated(group) };
  }).sort((a, b) => b.exact - a.exact || b.score - a.score ||
    Number(b.corroborated) - Number(a.corroborated) || Number(Boolean(b.profile)) - Number(Boolean(a.profile)) ||
    Number(b.rows[0].verified) - Number(a.rows[0].verified));
  return withoutReprints(ranked);
}

function distinctiveLabels(group, name, firstClue, forGrouping = false) {
  const known = new Set([...clueWords(name).split(' '), ...clueWords(firstClue).split(' ')]);
  const labels = new Set();
  for (const { passage } of group.rows) {
    const text = visibleText(passage);
    for (const match of text.matchAll(/(?<![\p{L}\p{N}])\p{Lu}[\p{L}\p{M}\d'’\-]*(?:\s+\p{Lu}[\p{L}\p{M}\d'’\-]*)*/gu)) {
      const label = match[0];
      if (forGrouping && (/\b(?:at|during|in|near)\s+(?:the\s+)?$/iu.test(text.slice(0, match.index)) ||
        /\b(?:showcase|festival|conference|tournament|campus|stadium|hall|theatre|auditorium|venue)\b/iu.test(label))) continue;
      const words = clueWords(label).split(' ').filter(word => word.length > 2 && !known.has(word));
      if (words.length) labels.add(words.join(' '));
    }
  }
  return labels;
}

// Two exhibitors on one programme can have identical names. Keep credits
// together when all remaining named labels match, or a credit explicitly links
// to the same member. A shared venue alone cannot connect different projects.
function separateCredits(group, name) {
  if (group.profile || group.rows.length === 1) return [group];
  const partitions = [];
  for (const row of group.rows) {
    const labels = distinctiveLabels({ rows: [row] }, name, '', true);
    const same = labels.size && partitions.find(part => part.labels.size === labels.size && labels.isSubsetOf(part.labels));
    if (same) {
      same.rows.push(row);
    } else {
      partitions.push({ labels, rows: [row] });
    }
  }
  return partitions.map(({ rows }) => ({ profile: null, rows }));
}

export function shouldClarifyResult(result, name, mode = 'live') {
  const groups = rankCandidates(collectCandidates(result, name, mode), name, []);
  return groups.length > 1;
}

export function followUpQuestion(ranked, name, firstClue, topic) {
  const [first, next] = ranked;
  if (!next || first.exact > next.exact || (first.exact && first.score > next.score)) return null;
  const firstLabels = distinctiveLabels(first, name, firstClue);
  const competitors = ranked.slice(1).filter(candidate => candidate.exact === first.exact);
  const differs = competitors.some(group => {
    const other = distinctiveLabels(group, name, firstClue);
    return [...firstLabels].some(label => !other.has(label)) && [...other].some(label => !firstLabels.has(label));
  });
  if (!differs) {
    const known = new Set(clueWords(firstClue).split(' '));
    const activities = group => new Set(group.rows.flatMap(row =>
      distinctiveClueWords(clueWords(row.passage), name)).filter(word => !known.has(word)));
    const leading = activities(first);
    const differentActivities = competitors.some(group => {
      const other = activities(group);
      return !leading.isSubsetOf(other) && !other.isSubsetOf(leading);
    });
    return differentActivities ? 'What activity or role were you involved in there?' : null;
  }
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
  return relevant.slice(0, 3).map((row, index) => {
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
