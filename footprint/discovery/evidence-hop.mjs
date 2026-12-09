import { athleteBioCredit, athleticsCredit } from './athletics-credit.mjs';
import { namedPropositions, supportsProposition } from './binary-review.mjs';
import { confirmedCandidateSources, isConfirmedSource } from './confirmed-sources.mjs';
import { publicClueTitle } from './context-credit.mjs';
import { rankIdentityCandidates } from './evidence-ranking.mjs';
import { matchedFullName, visibleText } from './full-name.mjs';
import { publicMemberUrl, scopedReviewCredits } from './review-passage.mjs';
import { originalRole } from './role-candidates.mjs';
import { publishedWorkCredit } from './work-credit.mjs';
import { assessCandidateRegion } from './singapore-evidence.mjs';

export { isConfirmedSource } from './confirmed-sources.mjs';

const excluded = /\b(?:family|child|partner|mother|father|daughter|son|medical|diagnosis|religion|home|birthday|address|private|embarrass\w*)\b/iu;
const sportOrHobby = /^(?:plays?|played|practises?|practised|competes? in|competed in|enjoys?|performed|sang) (?:competitive |the )?(badminton|chess|football|table tennis|tennis|archery|cycling|swimming|running|athletics|guitar|piano|violin|choir)\b/iu;

function activityClue(row, source, byline) {
  if (source.selfDisclosure || excluded.test(row.passage)) return null;
  const athlete = athleticsCredit(source.passage, byline, source.url);
  if (athlete) return { clue: athlete.sources[0].passage.split('\n').at(-1).match(/^\d{2,5}(?:m|km)/iu)[0], topic: 'athletics race results' };
  const athleteBio = athleteBioCredit(source.passage, byline, source.url);
  if (athleteBio) return { clue: athleteBio.claim.slice((byline + ' is listed as a ').length, -1), topic: 'athletics race competition results' };
  const headline = publishedWorkCredit(source, byline);
  const signedAction = headline?.passage.split(' | ')[0].match(/^(?:I|we|our team) (?:recently )?(.+)$/iu)?.[1];
  const passageForQuestion = signedAction ? { passage: byline + ' ' + signedAction } : row;
  const proposition = namedPropositions(passageForQuestion, byline).find(p => p.kind === 'label' && ['project', 'event', 'present'].includes(p.relation));
  if (proposition) return { clue: proposition.text, topic: 'original publication or event' };
  const passage = visibleText(row.passage);
  if (passage.slice(0, byline.length).toLowerCase() !== byline.toLowerCase()) return null;
  const hobby = sportOrHobby.exec(passage.slice(byline.length).trimStart())?.[1];
  return hobby ? { clue: hobby, topic: 'public programme, performance or competition results' } : null;
}

// Only the first pass can supply a pivot. A shared hobby is a retrieval clue;
// admitting a new original requires a separate, source-level identity link.
export function planEvidenceHop(result, name, nameVariants, decisions = []) {
  const ranked = rankIdentityCandidates(result, name, 'live', undefined, undefined, nameVariants);
  const confirmed = confirmedCandidateSources(ranked, result.confirmedSourceUrls);
  const viable = ranked.filter(group => (!confirmed.size || confirmed.has(group)) &&
    (result.requiredCountry !== 'SG' || assessCandidateRegion(group, result).status !== 'excluded') && decisions.every(d =>
    supportsProposition([group], d.proposition, name) === (d.answer === 'yes')));
  if (viable.length !== 1 || (decisions.length && !decisions.some(d => d.answer === 'yes') && !confirmed.size)) return null;
  const group = viable[0], choices = [];
  for (const row of group.rows) for (const source of row.sources) {
    const byline = row.matchedName ?? source.matchedName ?? name;
    const positive = decisions.find(d => d.answer === 'yes' && d.proposition.kind === 'label' &&
      ['project', 'event', 'present', 'work', 'study', 'represented', 'found'].includes(d.proposition.relation) &&
      supportsProposition([{ rows: [row] }], d.proposition, name));
    const activity = positive ? { clue: positive.proposition.text, topic: 'original publication or event' } : activityClue(row, source, byline);
    if (!activity || excluded.test(activity.clue) || !publicClueTitle(activity.clue, byline)) continue;
    const playerSource = isConfirmedSource(source.url, confirmed.get(group));
    const basis = playerSource ? 'player-confirmed source' : positive ? 'answered identity question' :
      group.profile ? 'linked public profile' : 'named original; provisional lead';
    choices.push({ priority: playerSource ? 0 : positive ? 1 : 2, activity, row, source, byline, basis });
  }
  const selected = choices.sort((a, b) => a.priority - b.priority)[0];
  if (!selected) return null;
  const { activity: { clue, topic }, source, byline, basis } = selected;
  const record = { clue, matchedName: byline, sourceUrl: source.url, supportingPassage: source.passage, basis };
  return { record, query: `"${byline}" "${clue}" ${topic}`, group };
}

export function independentlyLinked(source, hop, nameVariants, confirmedSourceUrls) {
  const anchors = hop.group.rows.flatMap(row => row.sources);
  const byline = nameVariants.find(name => (!source.matchedName || source.matchedName.toLowerCase() === name.toLowerCase()) &&
    matchedFullName(source.passage, name));
  if (!byline) return false;
  const links = new Set([...(source.profileLinks ?? []), ...scopedReviewCredits(source.passage, { name: byline, profileUrl: '' })
    .flatMap(credit => credit.profileLinks ?? []), source.url].map(publicMemberUrl).filter(Boolean));
  if (links.size > 1 || (hop.group.profile && links.size && !links.has(hop.group.profile))) return false;
  if ((isConfirmedSource(source.url, confirmedSourceUrls) && anchors.some(anchor => isConfirmedSource(source.url, [anchor.url]))) ||
      (hop.group.profile && links.has(hop.group.profile))) return true;
  const role = originalRole(source, byline);
  return Boolean(role && anchors.some(anchor =>
    (anchor.matchedName ?? hop.record.matchedName).toLowerCase() === byline.toLowerCase() &&
    originalRole(anchor, byline) === role));
}
