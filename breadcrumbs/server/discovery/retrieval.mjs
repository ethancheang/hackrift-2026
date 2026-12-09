import { urlKey } from './provider.mjs';
import { linkedInActivityId, profileKey } from './profile.mjs';
import { isPeopleDirectory, publicSourceUrl } from './public-source.mjs';
import { containsFullName } from './full-name.mjs';
import { exaAccountFailure } from './exa.mjs';
import { personalSearchQueries } from './personal-search.mjs';

export const openingPageLimit = (reviewFocus) => reviewFocus === 'personal' ? 20 : 12;
const coveragePageLimit = 8;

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

function originalReadKey(url) {
  const key = urlKey(url);
  if (!key) return null;
  const member = profileKey(key);
  if (member) return 'https://linkedin.com' + member;
  const activity = linkedInActivityId(key);
  return activity ? 'https://linkedin.com/feed/update/urn:li:activity:' + activity : key;
}

function initialQueries({ name, profileUrl }) {
  const who = `"${name}"`;
  const baseline = [who, 'profile', profileUrl].filter(Boolean).join(' ');
  return [
    { label: 'Profiles', query: baseline, objective: 'Find original profiles, biographies, or portfolios naming the person.' },
    { label: 'Media', query: `${who} media`, objective: 'Find original interviews, recordings, or transcripts naming the person.' },
    { label: 'Community', query: `${who} community`, objective: 'Find original public programmes, reports, or club records naming the person.' },
    { label: 'Blogs', query: `${who} blog`, objective: 'Find original signed writing by the named author.' },
  ];
}

export const independentQuery = name => `"${name}" interview`;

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
  const opening = personal && !initialSearches ? personalSearchQueries(identity.name, namePlan) :
    !namePlan ? [...(initialSearches ?? topics)] : Array.from({ length: Math.max(topics.length, names.length) }, (_, i) => {
    const topic = topics[i % topics.length];
    const searchedName = names[i % names.length];
    const primary = '"' + identity.name + '"', chosen = '"' + searchedName + '"';
    const query = topic.query.includes(primary) ? topic.query.replace(primary, () => chosen) : chosen + ' ' + topic.query;
    return { ...topic, query, searchedName, leadOnly: namePlan.leads.includes(searchedName) };
  });

  if (singapore && (!personal || initialSearches)) {
    const profiles = (namePlan?.full ?? [identity.name]).slice(0, 2).map(searchedName => ({
      label: 'LinkedIn', searchedName, leadOnly: false,
      query: '"' + searchedName + '" LinkedIn',
      objective: 'Find the named member’s profile and signed posts.',
      includeDomains: ['linkedin.com'],
    }));
    opening.unshift(...profiles);
  }

  async function run(spec, signal) {
    const started = now();
    const trace = { started, label: spec.label, query: spec.displayQuery ?? spec.query, status: 'pending', returned: null, elapsedMs: 0 };
    if (spec.searchedName) Object.assign(trace, { searchedName: spec.searchedName, leadOnly: spec.leadOnly });
    if (spec.includeDomains) trace.includeDomains = [...spec.includeDomains];
    searches.push(trace);
    try {
      const numResults = personal ? spec.includeDomains ? 5 : 10 : 8;
      const options = { signal, objective: spec.objective, numResults,
        ...(spec.includeDomains && { includeDomains: spec.includeDomains }),
        onRelaxedQuery: () => { trace.relaxedResultsDiscarded = true; } };
      const hits = await search(spec.query, options);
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
    return retrievePlan(plan, { signal, openingPass: !followUpQuery, limit: followUpQuery ? 4 : openingPageLimit(reviewFocus) });
  }

  function retrieveRevealCoverage({ signal, clue }) {
    const affiliation = clue ? ' "' + clue + '"' : '';
    const plan = (namePlan?.full ?? [identity.name]).slice(0, 2).flatMap(searchedName => [{
      label: 'Work and education',
      query: '"' + searchedName + '" employer role education degree biography' + affiliation,
      searchedName,
      leadOnly: false,
      objective: 'Find original employer or school profiles, named roles, degrees, and career or education biographies.',
    }, {
      label: 'Public credits',
      query: '"' + searchedName + '" author speaker contributor project public profile',
      searchedName,
      leadOnly: false,
      objective: 'Find original programmes, publications, and team pages that explicitly credit the named person.',
    }]);
    return retrievePlan(plan, { signal, limit: coveragePageLimit });
  }

  async function retrievePlan(plan, { signal, openingPass, limit }) {
    const groups = [];
    for (let index = 0; index < plan.length; index += 4) {
      signal.throwIfAborted();
      groups.push(...await Promise.all(plan.slice(index, index + 4).map(spec => run(spec, signal))));
    }
    signal.throwIfAborted();
    const roundKeys = new Set(selectedKeys);
    function eligible({ hit, candidate }) {
      const key = personal ? originalReadKey(hit.url) : urlKey(hit.url);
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
    if (openingPass) {
      const seeds = [...confirmedSourceUrls.map(url => ({ url, origin: 'confirmed' })),
        ...referenceSourceUrls.map(url => ({ url, origin: 'reference' }))];
      for (const { url, origin } of seeds) {
        if (personal && isPeopleDirectory(url)) continue;
        const key = personal ? originalReadKey(url) : urlKey(url);
        if (roundKeys.has(key)) continue;
        const candidate = { url, origin, status: 'pending', query: origin === 'confirmed' ? 'Player-confirmed original' : 'Reviewer reference' };
        candidates.push(candidate);
        roundKeys.add(key);
        const host = publisher(url);
        publisherCounts.set(host, (publisherCounts.get(host) ?? 0) + 1);
        selection.push({ key, host, hit: { url }, candidate });
      }
    }
    // Give each spelling one slot across its channels, favouring named previews.
    if (namePlan && openingPass) {
      const bySpelling = new Map();
      for (const [i, group] of groups.entries()) {
        const spelling = plan[i].searchedName;
        if (!spelling || !group.length) continue;
        if (!bySpelling.has(spelling)) bySpelling.set(spelling, []);
        for (const item of group) bySpelling.get(spelling).push({ item, group, named: namedPreview(item.hit, spelling) });
      }
      for (const choices of bySpelling.values()) {
        if (selection.length >= limit) break;
        choices.sort((a, b) => Number(b.named) - Number(a.named));
        for (const { item, group } of choices) {
          group.splice(group.indexOf(item), 1);
          const [choice] = eligible(item);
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
  return { searches, candidates, retrieve, retrieveRevealCoverage, recordStatus };
}
