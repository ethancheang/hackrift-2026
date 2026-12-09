import { urlKey } from './provider.mjs';
import { profileKey } from './profile.mjs';
import { isPeopleDirectory, publicSourceUrl } from './public-source.mjs';
import { containsFullName } from './full-name.mjs';
import { exaAccountFailure } from './exa.mjs';
import { personalSearchQueries } from './personal-search.mjs';

export function namedPreview(hit, name) {
  return containsFullName(hit.title ?? '', name) || containsFullName(hit.text ?? '', name);
}

function prioritiseNamedPreviews(groups, names) {
  const named = groups.map(() => []);
  const other = groups.map(() => []);
  groups.forEach((group, index) => {
    for (const item of group) {
      const tier = names.some(name => namedPreview(item.hit, name)) ? named : other;
      tier[index].push(item);
    }
  });
  return [named, other];
}

export function publisher(url) {
  const host = new URL(url).hostname.replace(/^www\./, '');
  if (host.endsWith('.linkedin.com')) return 'linkedin.com';
  if (host.endsWith('.devpost.com')) return 'devpost.com';
  return host;
}

function initialQueries({ name, profileUrl }) {
  const who = `"${name}"`;
  const baseline = [who, profileUrl, 'original work, staff or alumni biography, or personal website'].filter(Boolean).join(' ');
  return [
    { label: 'Identity and original work', query: baseline,
      objective: 'Find original personal sites, published work, staff biographies, or university alumni profiles. Prefer the original publisher and explicit named credits for employment or study.' },
    { label: 'Creative work and interviews', query: `${who} performance exhibition interview video transcript podcast`,
      objective: 'Find creative portfolios, recordings, performance programmes, first-person podcast or video interviews, and exhibition credits. Prefer independent publishers and original transcripts.' },
    { label: 'Clubs, events, and community', query: `${who} community festival volunteering club competition event programme newsletter`,
      objective: 'Find public community newsletters, club publications, arts and sporting events, or competition reports naming a participant. Seek publicly accessible originals.' },
    { label: 'Older posts and retrospectives', query: `${who} older blog forum essay archive retrospective "I learned"`,
      objective: 'Find original signed blog posts, public forum entries, and archived essays where the author reflects on an old post, mistake, change of mind, or unexpected experience. Prefer the first-person account.' },
  ];
}

export const independentQuery = name => `"${name}" first-person podcast interview transcript reflection mistake lesson learned`;

// Cycle through query families. A publisher gets another slot only after all
// remaining publishers with fewer selections have had an opportunity.
function selectDiverse(groups, limit, publisherCounts) {
  const selected = [];
  let turn = 0;
  while (selected.length < limit) {
    const remaining = groups.flat();
    if (!remaining.length) break;
    const frequency = item => publisherCounts.get(item.host) ?? 0;
    const lowest = Math.min(...remaining.map(frequency));
    for (let offset = 0; offset < groups.length; offset++) {
      const index = (turn + offset) % groups.length;
      const group = groups[index];
      const match = group.findIndex(item => frequency(item) === lowest);
      if (match < 0) continue;
      const [choice] = group.splice(match, 1);
      selected.push(choice);
      publisherCounts.set(choice.host, lowest + 1);
      turn = (index + 1) % groups.length;
      break;
    }
  }
  for (const item of groups.flat()) {
    Object.assign(item.candidate, { status: 'deferred', reason: 'Outside the original-page budget for this pass.' });
  }
  return selected;
}

export function createRetrieval({ identity, search, now, initialSearches, namePlan, confirmedSourceUrls = [], referenceSourceUrls = [], allowMemberPages = false, reviewFocus = 'all', requiredCountry }) {
  const searches = [], candidates = [], selectedKeys = new Set(), publisherCounts = new Map();
  const names = namePlan ? [...namePlan.full, ...namePlan.leads] : [identity.name];
  const personal = reviewFocus === 'personal';
  const singapore = requiredCountry === 'SG';
  const topics = initialSearches?.length ? initialSearches : initialQueries(identity);
  const opening = personal && !initialSearches ? personalSearchQueries(identity.name, namePlan, allowMemberPages) :
    !namePlan ? [...(initialSearches ?? topics)] : Array.from({ length: Math.max(topics.length, names.length) }, (_, i) => {
    const topic = topics[i % topics.length];
    const searchedName = names[i % names.length];
    const primary = '"' + identity.name + '"', chosen = '"' + searchedName + '"';
    const query = topic.query.includes(primary) ? topic.query.replace(primary, () => chosen) : chosen + ' ' + topic.query;
    return { ...topic, query, searchedName, leadOnly: namePlan.leads.includes(searchedName) };
  });

  if (singapore) {
    const profiles = (namePlan?.full ?? [identity.name]).slice(0, 2).map(searchedName => ({
      label: 'Singapore profile and first-person statements', searchedName, leadOnly: false,
      query: '"' + searchedName + '" LinkedIn profile About public posts',
      objective: 'Find the named person’s public member profile or signed posts, including their current country of residence or base, and their own statements.',
    }));
    opening.unshift(...profiles);
  }

  async function run(spec, signal) {
    const started = now();
    const suffix = singapore ? ' Singapore' : '';
    const trace = { started, label: spec.label, query: (spec.displayQuery ?? spec.query) + suffix, status: 'pending', returned: null, elapsedMs: 0 };
    if (spec.searchedName) Object.assign(trace, { searchedName: spec.searchedName, leadOnly: spec.leadOnly });
    searches.push(trace);
    try {
      const objective = singapore ? spec.objective + ' Look for original sources about the named person, including those with no stated country. Distinguish the person’s own country from event venues.' : spec.objective;
      const options = { signal, objective, numResults: personal ? 5 : 8,
        onRelaxedQuery: () => { trace.relaxedResultsDiscarded = true; } };
      const hits = await search(spec.query + suffix, options);
      signal.throwIfAborted();
      const results = hits.slice(0, options.numResults);
      Object.assign(trace, { status: 'complete', returned: results.length });
      const safe = results.filter(hit => publicSourceUrl(hit.url) && !(personal && isPeopleDirectory(hit.url)));
      trace.excludedUrls = results.length - safe.length;
      return safe.map(hit => {
        const candidate = { url: hit.url, query: trace.query, status: 'pending' };
        candidates.push(candidate);
        return { hit, candidate };
      });
    } catch (error) {
      signal.throwIfAborted();
      trace.status = 'failed';
      trace.reason = exaAccountFailure(error) ?? 'search-failed';
      return [];
    } finally {
      if (!signal.aborted) trace.elapsedMs = Math.max(0, Math.round(now() - started));
    }
  }

  async function retrieve(followUpQuery, { signal }, followUpDisplay = {}) {
    const plan = !followUpQuery ? opening : [{
      label: followUpQuery === independentQuery(identity.name) ? 'Independent follow-up' : 'Evidence-guided follow-up',
      query: followUpQuery, objective: 'Find additional original writing or first-person audio and video transcripts on the topic. Include an author’s own reflections on mistakes, previous posts, or lessons learned when relevant. Prefer independent and archival publications.',
      ...followUpDisplay }];
    const groups = [];
    for (let index = 0; index < plan.length; index += 4) {
      signal.throwIfAborted();
      groups.push(...await Promise.all(plan.slice(index, index + 4).map(spec => run(spec, signal))));
    }
    signal.throwIfAborted();
    const roundKeys = new Set(selectedKeys);
    function eligible({ hit, candidate }) {
      const key = urlKey(hit.url);
      if (!key || (!allowMemberPages && !singapore && profileKey(key))) {
        candidate.status = 'excluded';
        return [];
      }
      if (roundKeys.has(key)) {
        candidate.status = 'duplicate';
        return [];
      }
      roundKeys.add(key);
      return [{ key, host: publisher(key), hit, candidate }];
    }
    const selection = [];
    const limit = followUpQuery ? 4 : 12;
    if (!followUpQuery) {
      const seeds = [...confirmedSourceUrls.map(url => ({ url, origin: 'confirmed' })),
        ...referenceSourceUrls.map(url => ({ url, origin: 'reference' }))];
      for (const { url, origin } of seeds) {
        if (personal && isPeopleDirectory(url)) continue;
        const key = urlKey(url);
        if (roundKeys.has(key)) continue;
        const candidate = { url, origin, status: 'pending', query: origin === 'confirmed' ? 'Player-confirmed original' : 'Reviewer reference' };
        candidates.push(candidate);
        roundKeys.add(key);
        const host = publisher(url);
        publisherCounts.set(host, (publisherCounts.get(host) ?? 0) + 1);
        selection.push({ key, host, hit: { url }, candidate });
      }
    }
    // Read one distinct original per non-empty spelling query before another
    // query consumes the remaining slots. The same URL is read only once.
    if (namePlan && !followUpQuery) {
      for (const [i, group] of groups.entries()) {
        group.sort((a, b) => Number(namedPreview(b.hit, plan[i].searchedName)) - Number(namedPreview(a.hit, plan[i].searchedName)));
        while (group.length && selection.length < limit) {
          const [choice] = eligible(group.shift());
          if (!choice) continue;
          selection.push(choice);
          publisherCounts.set(choice.host, (publisherCounts.get(choice.host) ?? 0) + 1);
          break;
        }
      }
    }
    const tiers = prioritiseNamedPreviews(groups, namePlan?.full ?? [identity.name]);
    for (const tier of tiers) {
      const distinct = tier.map(group => group.flatMap(eligible));
      selection.push(...selectDiverse(distinct, limit - selection.length, publisherCounts));
    }
    for (const choice of selection) selectedKeys.add(choice.key);
    return selection.map(choice => choice.hit);
  }

  function recordStatus(url, status) {
    const entry = candidates.find(c => c.url === url && !['duplicate', 'deferred', 'excluded'].includes(c.status));
    if (entry && entry.status !== 'verified') entry.status = status;
  }
  return { searches, candidates, retrieve, recordStatus };
}
