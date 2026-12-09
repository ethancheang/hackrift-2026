import { rankSources } from './ranking.mjs';
import { findingLine, npcVoice } from './npc-dialogue.mjs';
import { isAffiliationCategory, namedAffiliation } from './affiliation.mjs';
import { fictionalSource } from './fictional-sources.mjs';
import { clueWords, publicClue } from './context-credit.mjs';
import { claimId, isPublicFindingCategory, normaliseClaim } from './discover.mjs';
import { containsFullName, matchedFullName, visibleText } from './full-name.mjs';
import { urlKey } from './provider.mjs';
import { publicSourceUrl } from './public-source.mjs';
import { mergeRoleCandidates } from './role-candidates.mjs';
import { publisher } from './retrieval.mjs';
import { biographyAffiliations, publicMemberUrl, scopedReviewCredit, structuredCardCredits } from './review-passage.mjs';
import { publishedWorkCredit, unsuitableWorkSource } from './work-credit.mjs';
import { playerMemoryFinding } from './player-memory.mjs';
import { athleteBioCredit, athleticsCredit, athleticsPerformanceCredit } from './athletics-credit.mjs';
import { linkedInStatements } from './linkedin-fallback.mjs';
import { assessCandidateRegion, mergeSingaporeGroups } from './singapore-evidence.mjs';

// A clue elsewhere in a passage can describe someone else.
const strengths = { 'same-clause': 3, 'nearby-terms': 2 };
const publicActivity = /\b(?:project|talk|conference|exhibition|showcase|festival|competition|club|publication|author|workshop|volunteer|performance|performer|concert|programme|research|community|tournament|interview|podcast|speaker|organiser|presented|published|demonstrated|built|illustrated|designed|performed|participated|attended|contributed|co-authored)\b/iu;
const nameFragment = /^[\p{Lu}][\p{L}\p{M}’'-]*(?: [\p{Lu}][\p{L}\p{M}’'.-]*){1,5}$/u;

function unlabelledNames(passage, name) {
  const fragments = passage.trim().split(/,\s+/u);
  return fragments.length >= 2 && fragments.some(fragment => normaliseClaim(fragment) === normaliseClaim(name)) &&
    fragments.every(fragment => nameFragment.test(fragment));
}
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
export function collectCandidates(arm, name, mode, nameVariants) {
  const groups = new Map();
  // Query leads can omit a middle name. Only complete reorderings of the
  // player-supplied name are eligible to become evidence.
  const parts = value => value.normalize('NFC').trim().toLowerCase().split(/\s+/u).sort().join(' ');
  const variants = [name];
  for (const form of nameVariants ?? []) {
    if (typeof form === 'string' && parts(form) === parts(name) &&
        !variants.some(known => known.toLowerCase() === form.toLowerCase())) variants.push(form);
  }
  const enhanced = Boolean(nameVariants);
  function add(source, category, variant, originalClaim) {
    if (typeof source?.passage !== 'string' || typeof source.url !== 'string') return;
    const page = sourceKey(source.url, mode);
    if (!page || (mode === 'live' && unsuitableWorkSource(source))) return;
    if (source.matchedName !== undefined && (typeof source.matchedName !== 'string' ||
        normaliseClaim(source.matchedName) !== normaliseClaim(variant))) return;
    const memory = mode === 'live' && category === 'anecdote' && source.selfDisclosure === true &&
      playerMemoryFinding(source.passage, { name: variant }, source.url);
    if (source.selfDisclosure && (!memory || memory.claim !== originalClaim)) return;
    const athlete = mode === 'live' && category === 'community' &&
      (athleticsCredit(source.passage, variant, source.url) || athleticsPerformanceCredit(source.passage, variant, source.url) ||
        athleteBioCredit(source.passage, variant, source.url));
    if (athlete && athlete.claim !== originalClaim) return;
    const linkedIn = mode === 'live' && source.linkedInSelfStatement === true &&
      linkedInStatements(source.passage, variant, source.url).find(item => item.claim === originalClaim);
    if (source.linkedInSelfStatement && !linkedIn) return;
    const biography = mode === 'live' && source.biographyClaim &&
      biographyAffiliations(source.passage, variant, source.url).find(fact => fact.claim === source.biographyClaim);
    if (source.biographyClaim && !biography) return;
    const card = mode === 'live' && source.cardClaim &&
      structuredCardCredits(source.passage, variant, source.url).find(fact => fact.claim === source.cardClaim);
    if (source.cardClaim && (!card || (originalClaim !== undefined && originalClaim !== card.claim) ||
        (category && category !== card.category))) return;
    const extracted = memory || athlete || linkedIn;
    const evidenceClaim = extracted || biography || card;
    const published = mode === 'live' && !evidenceClaim && publishedWorkCredit(source, variant);
    const credit = evidenceClaim ? { passage: evidenceClaim.claim } : published || scopedReviewCredit(source.passage, { name: variant, profileUrl: '' });
    if (!credit || personalInformation.test(credit.passage) ||
        (!evidenceClaim && !published && unlabelledNames(credit.passage, variant))) return;
    category ??= biography?.category ?? card?.category ?? published?.category;
    const verified = Boolean(category);
    const { passage } = credit;
    const byline = enhanced ? matchedFullName(passage, variant) : null;
    if (enhanced && (!byline || variants.some(other => other !== variant && containsFullName(passage, other)))) return;
    const affiliation = namedAffiliation(passage, variant);
    const relationship = biography?.category ?? card?.category ??
      (isAffiliationCategory(published?.category) ? published.category : affiliation?.category);
    if (isAffiliationCategory(category) && category !== relationship) return;
    if (!verified && !relationship && !publicActivity.test(passage)) return;
    // Review-only originals already contain a safe, plain-text excerpt. Their
    // member links were extracted from that exact credit during original-page retrieval.
    const links = credit.profileLinks ?? (passage === source.passage && Array.isArray(source.profileLinks)
      ? source.profileLinks : []);
    const profiles = [...new Set(links.map(publicMemberUrl).filter(Boolean))];
    if (profiles.length > 1) return;
    const profile = athlete ? publicMemberUrl(source.url) : linkedIn?.sources?.[0].memberUrl ?? biography?.member ?? profiles[0] ?? null;
    // Different sections of a programme may credit different namesakes.
    const location = mode === 'fictional' ? page : page + new URL(source.url).hash;
    const singleSubject = source.singleSubject === true;
    const group = profile ?? (byline || singleSubject ? JSON.stringify([location, byline?.toLowerCase(), singleSubject]) : location);
    if (!groups.has(group)) groups.set(group, { profile, rows: new Map(), ...(singleSubject && { reviewedBiography: true }) });
    const rows = groups.get(group).rows;
    const key = normaliseClaim(passage);
    if (!rows.has(key)) rows.set(key, { passage, category: category ?? (relationship === 'membership' ? 'community' : relationship) ?? 'public-mention', verified, sources: [],
      ...(byline && { matchedName: byline }), ...(byline && profile && { memberUrl: profile }) });
    const row = rows.get(key);
    row.verified ||= verified;
    if (verified) row.category = category;
    if (!row.sources.some(existing => sourceKey(existing.url, mode) === page)) {
      const publisher = mode === 'fictional' ? fictionalSource(page.slice('fixture:'.length)).title : new URL(page).hostname;
      row.sources.push(extracted ? extracted.sources[0] : { url: source.url, source: publisher,
        passage: biography?.passage ?? card?.passage ?? passage, ...(biography && { biographyClaim: biography.claim }),
        ...(card && { cardClaim: card.claim }), ...(byline && { matchedName: byline }) });
    }
  }
  for (const finding of arm.findings ?? []) {
    if (!isPublicFindingCategory(finding?.category) || !Array.isArray(finding.sources) ||
      !variants.some(form => containsFullName(finding.claim, form)) ||
      !finding.sources.every(source => variants.some(form => containsFullName(source?.passage, form)))) continue;
    for (const source of finding.sources) for (const form of variants) add(source, finding.category, form, finding.claim);
  }
  for (const source of arm.matchesForReview ?? []) for (const form of variants) add(source, null, form);
  return [...groups.values()].map(group => ({ ...group, rows: [...group.rows.values()] }));
}

// A second publisher adds support only when it credits the same linked member
// in different words. Additional copies of one credit add no weight.
function corroborated(group) {
  if (!group.profile || group.rows.length < 2) return false;
  const publications = group.rows.map(row => new Set(row.sources.map(source => publisher(source.url))));
  // If a single publisher carries every credit, reprints cannot elevate it.
  return publications.reduce((shared, others) => shared.intersection(others)).size === 0;
}

function consolidateReprints(groups, unlinkedCopies) {
  const credits = groups.map(group => new Set(group.rows.map(row => normaliseClaim(row.passage))));
  const retained = groups.map((group, i) => Boolean(group.profile) || !credits.some((other, j) =>
    i !== j && credits[i].isSubsetOf(other) && (groups[j].profile || other.size > credits[i].size || j < i)));
  for (const [i, group] of groups.entries()) {
    if (retained[i]) continue;
    const owners = groups.filter((_, j) => retained[j] && credits[i].isSubsetOf(credits[j]));
    if (owners.length !== 1) {
      unlinkedCopies.push(...group.rows);
      continue;
    }
    for (const copy of group.rows) {
      const original = owners[0].rows.find(row => normaliseClaim(row.passage) === normaliseClaim(copy.passage));
      for (const source of copy.sources) {
        if (!original.sources.some(other => other.url === source.url && other.passage === source.passage)) {
          original.sources.push(source);
        }
      }
    }
  }
  return groups.filter((_, i) => retained[i]);
}

// Player clues take priority. With equal clue support, prefer corroboration,
// an explicitly named member, and grounded credits, then the search order.
export function rankCandidates(groups, name, answers, unlinkedCopies = []) {
  const clues = [...new Set(answers.map(answer => publicClue(answer, name)).filter(Boolean))];
  const ranked = groups.flatMap(group => separateCredits(group, name)).map(group => {
    const rows = group.rows.map(row => {
      const byline = row.matchedName ?? name;
      const scores = clues.map(clue => {
        const [match] = rankSources([row], byline, clue);
        return strengths[match?.rankTier] ?? 0;
      });
      let exact = scores.filter(score => score === 3).length;
      if (exact === 2) {
        const clauses = row.passage.split(/[;|,!?]|\.(?=\s|$)|\b(?:whereas|while|although|but|interviewed|introduced|thanked)\b/iu);
        const together = clauses.some(passage => {
          const words = ' ' + clueWords(passage) + ' ';
          return words.split(' ' + clueWords(byline) + ' ').length === 2 && clues.every(clue =>
            rankSources([{ passage }], byline, clue)[0]?.rankTier === 'same-clause');
        });
        if (!together) exact = 1;
      }
      return { ...row, sources: [...row.sources], scores, exact,
        score: scores.reduce((sum, score) => sum + score, 0) };
    }).sort((a, b) => b.exact - a.exact || b.score - a.score || Number(b.verified) - Number(a.verified));
    // Both clues should co-occur in a single credit before a single page
    // containing several contributors earns credit for matching both of them.
    const best = rows[0];
    const scopedBiography = Boolean(group.reviewedBiography && rows.filter(row => isAffiliationCategory(row.category) &&
      row.sources.some(source => (source.biographyClaim ?? source.cardClaim) === row.passage)).length >= 2);
    return { ...group, rows, exact: best.exact, score: best.score, corroborated: corroborated(group), scopedBiography };
  }).sort((a, b) => b.exact - a.exact || b.score - a.score ||
    Number(b.corroborated) - Number(a.corroborated) || Number(Boolean(b.profile)) - Number(Boolean(a.profile)) ||
    Number(b.rows[0].verified) - Number(a.rows[0].verified) ||
    Number(b.rows.some(row => row.matchedName?.toLowerCase() === name.toLowerCase())) -
    Number(a.rows.some(row => row.matchedName?.toLowerCase() === name.toLowerCase())) ||
    Number(b.scopedBiography) - Number(a.scopedBiography));
  return consolidateReprints(ranked, unlinkedCopies);
}

function distinctiveLabels(passage, name) {
  const known = new Set(clueWords(name).split(' '));
  const labels = new Set();
  const text = visibleText(passage);
  for (const match of text.matchAll(/(?<![\p{L}\p{N}])\p{Lu}[\p{L}\p{M}\d'’\-]*(?:\s+\p{Lu}[\p{L}\p{M}\d'’\-]*)*/gu)) {
    const label = match[0];
    if (/\b(?:at|during|in|near)\s+(?:the\s+)?$/iu.test(text.slice(0, match.index)) ||
      /\b(?:showcase|festival|conference|tournament|campus|stadium|hall|theatre|auditorium|venue)\b/iu.test(label)) continue;
    const words = clueWords(label).split(' ').filter(word => word.length > 2 && !known.has(word));
    if (words.length) labels.add(words.join(' '));
  }
  return labels;
}

// Two exhibitors on one programme can have identical names. Keep credits
// together when all remaining named labels match, or a credit explicitly links
// to the same member. A shared venue alone cannot connect different projects.
function separateCredits(group, name) {
  if (group.profile || group.reviewedBiography || group.rows.length === 1) return [group];
  const partitions = [];
  for (const row of group.rows) {
    const labels = distinctiveLabels(row.passage, name);
    const same = labels.size && partitions.find(part => part.labels.size === labels.size && labels.isSubsetOf(part.labels));
    if (same) {
      same.rows.push(row);
    } else {
      partitions.push({ labels, rows: [row] });
    }
  }
  return partitions.map(({ rows }) => ({ profile: null, rows }));
}

export function rankIdentityCandidates(result, name, mode, groups, unlinkedCopies, nameVariants) {
  const candidates = groups ?? collectCandidates(result, name, mode, nameVariants);
  if (mode === 'live' && result.requiredCountry === 'SG') {
    // Identical wording can occur on two namesakes’ records. Keep overseas
    // records separate before merging reprints, so one cannot exclude the other.
    const eligible = [], overseas = [];
    for (const candidate of candidates) {
      const region = assessCandidateRegion(candidate, result);
      (region.status === 'excluded' ? overseas : eligible).push(candidate);
    }
    return [eligible, overseas].flatMap(bucket => mergeSingaporeGroups(
      mergeRoleCandidates(rankCandidates(bucket, name, [], unlinkedCopies), name, { allowCrossProfile: bucket === eligible }), result));
  }
  const ranked = rankCandidates(candidates, name, [], unlinkedCopies);
  return mode === 'live' ? mergeSingaporeGroups(mergeRoleCandidates(ranked, name), result) : ranked;
}

export function shouldClarifyResult(result, name, mode = 'live', nameVariants) {
  return rankIdentityCandidates(result, name, mode, undefined, undefined, nameVariants).length > 1;
}

export function permitsDirectAttribution(row, group, name) {
  if (!row.matchedName || row.matchedName.toLowerCase() === name.toLowerCase()) return true;
  return Boolean(row.memberUrl && group.rows.some(other => other.memberUrl === row.memberUrl &&
    other.matchedName?.toLowerCase() === name.toLowerCase()));
}

export function selectFindings(ranked, name, { firstName, displayName = name, nameVariants = [] } = {}) {
  const [winner, runnerUp] = ranked;
  if (!winner) return [];
  const unique = !runnerUp || winner.exact > runnerUp.exact;
  const voice = npcVoice({ firstName, displayName, nameVariants: [name, ...nameVariants,
    ...ranked.flatMap(group => group.rows.map(row => row.matchedName))] });
  // On multi-person pages, only rows matching the strongest set of clues can
  // speak for the candidate. Other credits can belong to a namesake.
  const best = winner.rows[0];
  const relevant = winner.rows.filter(row => row.exact >= best.exact &&
    best.scores.every((score, index) => row.scores[index] >= score));
  return relevant.slice(0, 3).map(row => {
    const direct = row.verified && unique && row.exact > 0 && row.exact === row.scores.length &&
      permitsDirectAttribution(row, winner, name);
    const line = findingLine(row, row.matchedName ?? name, voice, direct);
    const page = urlKey(row.sources[0].url) ?? row.sources[0].url;
    return { id: claimId('finding', page + ' ' + row.passage),
      category: row.category, claim: row.passage, line, sources: row.sources, attribution: direct ? 'direct' : 'provisional',
      ...(row.matchedName && { matchedName: row.matchedName }) };
  });
}
