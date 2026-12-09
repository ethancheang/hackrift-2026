import { createHash, randomUUID } from 'node:crypto';
import { readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { createGuidedDiscovery } from './guided.mjs';
import { fetchExaPage } from './exa.mjs';
import { askGemma } from './adaption.mjs';
import { markAnsweredFindings } from './answered-credit.mjs';
import { extractSingaporeEvidence } from './singapore-evidence.mjs';
import { linkedInStatements } from './linkedin-fallback.mjs';
import { prioritisePersonalFindings } from './personal-review.mjs';
import { selectNpcFindings } from './linkedin-fallback.mjs';
import { isPeopleDirectory, publicSourceUrl } from './public-source.mjs';
import { scopedReviewCredits } from './review-passage.mjs';
import { binaryAnswer, nextIdentityQuestion, npcQuestion, reviewPublicEvidence, supportsProposition } from './binary-review.mjs';
import { originalSliceKey, rosterCandidateGroups } from './roster-evidence.mjs';
import { rankIdentityCandidates } from './evidence-ranking.mjs';
import { originalCreditsEmployer } from './role-candidates.mjs';
import { discoveryFirstName, discoveryName, discoveryNameVariants, matchedFullName, visibleText } from './full-name.mjs';
import { urlKey } from './provider.mjs';
import { normaliseClaim } from './discover.mjs';
import { loadDiscoverySettings } from './settings.mjs';
import { confirmedCandidateGroups, isConfirmedSource, validateConfirmedSourceUrls } from './confirmed-sources.mjs';

const validName = value => typeof value === 'string' && value.length <= 120 &&
  /\p{L}/u.test(value) && !/[\x00-\x1f\x7f"]/u.test(value);

function rosterPerson({ nameOrder: retiredOrder, ...entry }, saved) {
  // The old given/family format could save only a literal name in its checkpoint.
  if (saved && retiredOrder === 'family-first' && entry.givenName !== undefined &&
      entry.firstName === undefined && entry.lastName === undefined && entry.middleName === undefined && !saved.evidence.nameVariants) {
    const { givenName, familyName, name, ...details } = entry;
    const literal = discoveryName({ name: [familyName, givenName].filter(Boolean).join(' ') });
    if (saved.person.name === literal && (name === undefined || discoveryName({ name }) === literal)) {
      return { ...details, name: literal };
    }
  }
  // Older manifests also recorded a redundant display name alongside the parts.
  if (retiredOrder !== undefined && entry.name !== undefined &&
      (entry.firstName !== undefined || entry.givenName !== undefined)) {
    const { name, ...parts } = entry;
    const spellings = parts.firstName === undefined ? { firstName: parts.givenName, lastName: parts.familyName } : parts;
    if (discoveryNameVariants(spellings).includes(discoveryName({ name }))) entry = parts;
  }
  return { ...entry, name: discoveryName(entry) };
}

function rosterBylines(person) {
  const { firstName, middleName, lastName } = person;
  const primary = firstName === undefined ? { name: person.searchName || person.name } : { firstName, middleName, lastName };
  const variants = discoveryNameVariants(primary);
  const alias = person.searchName && !variants.some(form => form.toLowerCase() === person.searchName.toLowerCase())
    ? person.searchName : null;
  return { primary, variants: alias ? [...variants, alias] : variants, alias };
}

// Reviewer answers describe public work and never enter player scoring.
export async function collectPublicWork(entry, providers = {}) {
  const person = rosterPerson(entry);
  const { primary, variants, alias } = rosterBylines(person);
  const personal = providers.reviewFocus === 'personal';
  const requiredCountry = personal ? 'SG' : providers.requiredCountry;
  if (person.searchName && !validName(person.searchName)) throw new Error('Supply a full public byline.');
  const topics = [
    'staff biography employer alumni profile',
    'conference speaker panel event programme',
    'project contributor showcase competition',
    'publication professional achievement' + (person.hint ? ' ' + person.hint : ''),
  ];
  async function collectByline(input, terms) {
    const name = discoveryName(input);
    const initialSearches = personal ? undefined : terms.map(topic => ({
      label: topic,
      query: '"' + name + '" ' + topic,
      objective: 'Find original public work and professional credits. Prefer explicit full names, organisations, and attributed activities.',
    }));
    const discovery = createGuidedDiscovery({ ...input, profileUrl: '', referenceSourceUrls: person.referenceSourceUrls }, {
      ...providers, identityMode: 'name-only', initialSearches, requiredCountry, selfSearch: false, shouldClarify: () => false,
    });
    const result = await discovery.start();
    const searches = result.searches.filter(search => search.searchedName || input.name === alias).map(search => ({
      name: search.searchedName || name, query: search.query, leadOnly: Boolean(search.leadOnly), status: search.status, returned: search.returned,
      ...(search.relaxedResultsDiscarded && { relaxedResultsDiscarded: true }),
      urls: [...new Set(result.candidates.filter(c => c.query === search.query && publicSourceUrl(c.url)).map(c => c.url))],
    }));
    return { name, result, searches };
  }
  const runs = [await collectByline(primary, topics)];
  if (alias) runs.push(await collectByline({ name: alias }, [topics[0]]));
  const results = runs.map(run => run.result);
  const { status, reason, note } = results.find(result => result.status !== 'complete') || results[0];
  const findings = results.flatMap(result => result.findings).filter(item => item.category !== 'public_contact' &&
    (personal || !['anecdote', 'interest'].includes(item.category)));
  const matchesForReview = results.flatMap(result => result.matchesForReview);
  const evidence = { status, reason, note, ...(personal && { reviewFocus: 'personal' }), requests: results.reduce((n, r) => n + r.requests, 0),
    pageReads: results.reduce((n, r) => n + r.pageReads, 0), findings, matchesForReview };
  if (requiredCountry === 'SG') Object.assign(evidence, { requiredCountry, regionEvidence: results.flatMap(result => result.regionEvidence ?? []) });
  const socialLinks = results.flatMap(result => result.socialLinks ?? []);
  if (socialLinks.length) evidence.socialLinks = socialLinks;
  if (person.referenceSourceUrls?.length) evidence.referenceReads = runs.flatMap(({ name, result }) =>
    result.candidates.filter(candidate => candidate.origin === 'reference')
      .map(({ url, status }) => ({ searchedAs: name, url, status })));
  if (person.firstName !== undefined) {
    evidence.nameVariants = variants;
    evidence.bylineSearches = runs.flatMap(run => run.searches);
  }
  if (person.profileUrl) {
    if (!publicSourceUrl(person.profileUrl)) throw new Error('Supply a public HTTPS roster reference.');
    if (personal && isPeopleDirectory(person.profileUrl)) {
      evidence.seedStatus = 'directory excluded';
      return evidence;
    }
    evidence.pageReads++;
    try {
      const original = await (providers.read ?? fetchExaPage)(person.profileUrl);
      if (requiredCountry === 'SG') evidence.regionEvidence.push(...extractSingaporeEvidence(original, variants, person.profileUrl));
      if (personal) {
        const known = new Set(findings.map(finding => finding.id));
        for (const byline of variants) for (const statement of linkedInStatements(original, byline, person.profileUrl)) {
          if (!known.has(statement.id)) { known.add(statement.id); findings.push(statement); }
        }
      }
      const credits = variants.flatMap(byline => scopedReviewCredits(original, { name: byline, profileUrl: person.profileUrl })
        .map(credit => ({ url: person.profileUrl, ...credit,
          ...(person.firstName !== undefined && { matchedName: matchedFullName(credit.passage, byline) }) })));
      matchesForReview.push(...credits);
      evidence.seedStatus = credits.length ? 'retrieved with exact-name passages' : 'retrieved without an eligible exact-name passage';
    } catch {
      evidence.status = 'incomplete';
      evidence.seedStatus = 'original unavailable';
    }
  }
  return evidence;
}

async function readOptional(path) {
  try { return await readFile(path, 'utf8'); }
  catch (error) { if (error.code !== 'ENOENT') throw error; return null; }
}

async function readSaved(path) {
  const raw = await readOptional(path);
  return raw === null ? null : JSON.parse(raw);
}

async function save(path, content) {
  const temp = path + '.' + randomUUID() + '.tmp';
  await writeFile(temp, content, { mode: 0o600 });
  await rename(temp, path);
}

const checkpoint = (folder, index) => join(folder, 'subject-' + (index + 1) + '.json');
function searchIdentity(person) {
  const { confirmedOrganisation, confirmedProject, confirmedSourceUrls, firstName, middleName, lastName, givenName, familyName, ...inputs } = rosterPerson(person);
  return inputs;
}

function compatibleCheckpoint(saved, person) {
  if (!isDeepStrictEqual(searchIdentity(saved.person), searchIdentity(person))) return false;
  return !saved.evidence.nameVariants || isDeepStrictEqual(new Set(saved.evidence.nameVariants), new Set(rosterBylines(person).variants));
}

function rosterDialogue({ name, ...parts }, displayName, nameVariants) {
  // A historical heading may put the family name first, even with structured inputs.
  const firstName = discoveryFirstName(parts, name ?? displayName);
  return { firstName, displayName, nameVariants };
}

function reviewQuestion(prompt, name, options) {
  return npcQuestion(prompt.proposition, { ...options, nameVariants: options.nameVariants ?? [name] });
}

export async function markIssued(folder, index, number, entry) {
  const path = checkpoint(folder, index);
  const saved = await readSaved(path);
  if (!saved?.pending || number !== saved.decisions.length + 1) throw new Error('No matching question is awaiting an answer.');
  const person = saved.person;
  const options = rosterDialogue(entry ?? person, person.name, saved.evidence.nameVariants);
  const question = reviewQuestion(saved.pending, person.searchName || person.name, options);
  if (saved.issued) return question;
  saved.pending.question = question;
  saved.issued = true;
  await save(path, JSON.stringify(saved, null, 2) + '\n');
  return question;
}

async function collect(folder, roster, subset) {
  async function collectOne(index) {
    const path = checkpoint(folder, index);
    const saved = await readSaved(path);
    const person = rosterPerson(roster[index], saved);
    if (saved) {
      if (!compatibleCheckpoint(saved, person)) throw new Error('The search inputs changed. Start a new review folder.');
      return;
    }
    const evidence = await collectPublicWork(person, { reviewFocus: 'personal' });
    await save(path, JSON.stringify({ person, evidence, decisions: [] }, null, 2) + '\n');
    console.log('Subject %d finished with %s coverage (%d searches and %d original page requests).', index + 1, evidence.status, evidence.requests, evidence.pageReads);
  }
  const queue = [...subset];
  async function worker() {
    while (queue.length) await collectOne(queue.shift());
  }
  await Promise.all([worker(), worker()]);
}

const printable = value => String(value).replace(/\s+/gu, ' ').trim()
  .replace(/[\\`*_\[\]<>~|]/gu, char => '\\' + char);

function extractionLabels(evidence, supplement, person, name) {
  const keys = (claim, sources) => sources.map(source => JSON.stringify([normaliseClaim(claim), source.url]));
  const reviewed = new Set([...evidence.findings, ...(supplement.excludedFindings || [])].filter(f => f.reviewedOriginal)
    .flatMap(f => keys(f.claim, f.sources)));
  if (!reviewed.size) return () => 'automatic extraction';
  const automaticGroups = rosterCandidateGroups({
    findings: evidence.findings.filter(f => !f.reviewedOriginal), matchesForReview: evidence.matchesForReview,
  }, name, evidence.nameVariants, evidence.nameVariants && rosterBylines(person).alias);
  const autoRows = automaticGroups.flatMap(group => group.rows);
  const automatic = new Set(autoRows.flatMap(row => keys(row.passage, row.sources)));
  const excerpts = new Set(autoRows.flatMap(row => row.sources.filter(s => row.passage === s.passage).map(originalSliceKey)));
  return row => {
    const citations = keys(row.claim, row.sources);
    if (!citations.some(key => reviewed.has(key))) return 'automatic extraction';
    const alsoAutomatic = citations.some(key => automatic.has(key)) || row.sources.some(source => excerpts.has(originalSliceKey(source)));
    return alsoAutomatic ? 'automatic extraction and reviewed extract' : 'reviewed extract';
  };
}

function markdownTable(headings, rows) {
  return [headings, headings.map(() => '---'), ...rows].map(cells => '| ' + cells.join(' | ') + ' |');
}

function sourceLinks(row) {
  return row.sources.filter(source => publicSourceUrl(source.url)).map(source => {
    const url = source.url.replace(/[<>|]/gu, encodeURIComponent);
    const byline = source.matchedName || row.matchedName;
    return '[' + printable(source.source || new URL(url).hostname) + '](<' + url + '>) · ' + (byline ? printable(byline) : 'byline not recorded');
  }).join('<br>');
}

function findingTable(rows, label, filtered = false) {
  const showExposure = !filtered && rows.some(row => row.exposureReview);
  const headings = filtered ? ['Sourced finding', 'Original source and byline', 'Exclusion reason', 'Extraction'] :
    ['Sourced finding', 'NPC dialogue', 'Original source and byline', 'Match and dialogue status', 'Extraction', ...(showExposure ? ['Privacy exposure'] : [])];
  const cells = rows.map(row => {
    const claim = printable(row.claim), sources = sourceLinks(row), origin = printable(label(row));
    if (filtered) return [claim, sources, printable(row.reason), origin];
    const status = row.dialogueStatus || 'source-fallback';
    const reasons = { 'invalid-wording': 'wording check failed', 'unsupported-wording': 'original did not support the draft',
      'model-unavailable': 'model unavailable', 'verification-unavailable': 'verification unavailable',
      'sourced-degree': 'degree stated in the original biography',
      'programme-listing': 'listing stated in the original programme',
      'no-eligible-original': 'no eligible original for dialogue' };
    const rendering = row.identityQuestionNumber ? 'Identity clue from Q' + row.identityQuestionNumber :
      status === 'generated' ? 'Generated by ' + printable(row.dialogueModel) :
      (status === 'withheld' ? 'Withheld' : 'Source-only') + (row.dialogueReason ? ' · ' + printable(reasons[row.dialogueReason] || row.dialogueReason) : '');
    const identity = row.confirmedSource ? 'Reviewer-confirmed source' : row.attribution === 'direct' ? 'Confirmed credit' : 'Provisional';
    const exposure = row.exposureReview;
    return [claim, row.line && status !== 'withheld' ? printable(row.line) : 'No NPC dialogue', sources, identity + '<br>' + rendering, origin,
      ...(showExposure ? [exposure ? printable(exposure.level + ' · ' + exposure.reason) : ''] : [])];
  });
  if (!cells.length) cells.push([filtered ? 'None' : 'No eligible finding', ...headings.slice(1).map(() => '')]);
  return markdownTable(headings, cells);
}

function originalExcerpts(rows) {
  const notes = new Map();
  for (const row of rows) for (const source of row.sources) {
    if (source.passage === row.claim || !publicSourceUrl(source.url)) continue;
    const key = JSON.stringify([source.url, source.passage]);
    notes.set(key, '- ' + sourceLinks({ sources: [source], matchedName: row.matchedName }) + ' · “' + printable(source.passage) + '”');
  }
  return notes.size ? ['<details><summary>Original passages behind the sourced claims</summary>', '', ...notes.values(), '', '</details>', ''] : [];
}

function confirmReviewedSources(review, confirmedUrls, groups) {
  if (!confirmedUrls?.length) return review;
  const confirmed = confirmedCandidateGroups(groups, validateConfirmedSourceUrls(confirmedUrls));
  const accepted = source => isConfirmedSource(source.url, confirmedUrls) && [...confirmed].some(group =>
    group.rows.some(row => row.sources.some(original => original.url === source.url && original.passage === source.passage)));
  const confirm = row => {
    const sources = row.sources.filter(accepted);
    return sources.length ? { ...row, confirmedSource: true } : row;
  };
  const findings = review.findings.map(confirm), filteredOut = [];
  for (const row of review.filteredOut) {
    if (review.region) { filteredOut.push(row); continue; }
    const sources = row.sources.filter(accepted);
    if (!sources.length) { filteredOut.push(row); continue; }
    const { reason, ...finding } = row;
    findings.push({ ...finding, sources, confirmedSource: true });
  }
  return { ...review, findings, filteredOut };
}

async function generatedFindings(folder, index, rows, options, engine) {
  if (!engine || !rows.length) return rows;
  const path = join(folder, 'npc-dialogue-' + (index + 1) + '.json');
  const cache = (await readSaved(path)) || {};
  const { generate, model, revision } = engine;
  const confirmedIds = rows.filter(row => row.confirmedSource).map(row => row.id);
  const { firstName, displayName, nameVariants, decisions } = options;
  const keys = rows.map(row => createHash('sha256').update(JSON.stringify({
    model, revision, firstName, displayName, nameVariants, id: row.id, claim: row.claim, sources: row.sources,
    line: row.line, attribution: row.attribution, confirmedSource: Boolean(row.confirmedSource),
    answeredCredits: decisions.map(d => [d.proposition, d.answer]),
  })).digest('hex'));
  const missing = rows.flatMap((row, i) => {
    if (row.identityQuestionNumber || row.dialogueReason === 'outside-npc-selection') return [];
    const saved = cache[keys[i]];
    return !saved || ['model-unavailable', 'verification-unavailable'].includes(saved.dialogueReason) ? [{ row, key: keys[i] }] : [];
  });
  if (missing.length) {
    const result = await generate(missing.map(item => item.row), { firstName, displayName, nameVariants, confirmedIds, decisions });
    if (result.length !== missing.length || result.some((item, i) => item.id !== missing[i].row.id)) {
      throw new Error('The dialogue generator returned mismatched finding IDs.');
    }
    for (let i = 0; i < result.length; i++) {
      const { line, dialogueStatus, dialogueReason, dialogueModel } = result[i];
      if (!['generated', 'source-fallback', 'withheld'].includes(dialogueStatus) ||
          (dialogueStatus === 'generated' && (!line || dialogueModel !== model))) {
        throw new Error('The dialogue generator returned an invalid status or model.');
      }
      cache[missing[i].key] = { line, dialogueStatus, dialogueReason, dialogueModel };
    }
    await save(path, JSON.stringify(cache, null, 2) + '\n');
  }
  return rows.map((row, i) => row.identityQuestionNumber || row.dialogueReason === 'outside-npc-selection' ? row : { ...row, ...cache[keys[i]] });
}

function searchLines(searches, findings) {
  const cited = new Map(findings.flatMap(row => row.sources.map(s => [urlKey(s.url), s.url])));
  const summary = new Map();
  for (const { name, leadOnly, status, returned, urls = [] } of searches) {
    const key = JSON.stringify([name, leadOnly]);
    if (!summary.has(key)) summary.set(key, { name, leadOnly, queries: 0, hits: 0, counts: 0, issues: new Set(), urls: new Set() });
    const row = summary.get(key);
    row.queries++;
    if (Number.isInteger(returned)) { row.hits += returned; row.counts++; }
    if (status !== 'complete') row.issues.add(status);
    for (const url of urls) {
      const original = cited.get(urlKey(url));
      if (original) row.urls.add(original);
    }
  }
  return Array.from(summary.values(), row => {
    const references = [...row.urls].map(url => '[' + printable(new URL(url).hostname) + '](<' + url.replace(/[<>]/gu, encodeURIComponent) + '>)');
    return '- ' + printable(row.name) + ' · ' + (row.leadOnly ? 'shortened lead' : 'full byline') +
      ' · ' + row.queries + (row.queries === 1 ? ' query' : ' queries') +
      ' · ' + (row.counts ? row.hits + (row.hits === 1 ? ' hit' : ' hits') : 'hit count unavailable') +
      (row.issues.size ? ' (' + [...row.issues].map(printable).join(', ') + ')' : '') +
      ' · ' + references.length + ' cited' + (references.length ? ' (' + references.join(', ') + ')' : '');
  });
}

function creditedEmployer(group, name, employer, approvedProfile) {
  return group.rows.some(row => row.sources.some(source => originalCreditsEmployer(source, source.matchedName || name, employer, row.verified ? approvedProfile : undefined)));
}

function creditedProject(group, name, project) {
  const fold = text => text.normalize('NFKC').trim().toLowerCase();
  return group.rows.some(row => row.sources.some(source => {
    const lines = visibleText(source.passage).split(/\r?\n/u).map(fold).filter(Boolean);
    return lines.some((line, i) => line === '# ' + fold(project) && lines[i + 1] === 'project by ' + fold(source.matchedName || name));
  }));
}

function unlinkedFindings(groups, name, options, reason) {
  const review = reviewPublicEvidence({}, name, [], { ...options, groups });
  return [...review.findings, ...review.filteredOut].map(item => ({ ...item, reason }));
}

function reviewContext(evidence, supplement, person, name, dialogue) {
  const nameVariants = evidence.nameVariants;
  let groups = rosterCandidateGroups(evidence, name, nameVariants, nameVariants && rosterBylines(person).alias);
  const unlinked = [];
  const employer = person.confirmedOrganisation;
  const target = employer || person.confirmedProject;
  const targetType = employer ? 'employer' : 'project';
  if (target) {
    const ranked = rankIdentityCandidates(evidence, name, 'live', groups, undefined, nameVariants);
    groups = ranked.filter(group => employer ? creditedEmployer(group, name, target, person.profileUrl) : creditedProject(group, name, target));
    unlinked.push(...unlinkedFindings(ranked.filter(g => !groups.includes(g)), name, dialogue,
      'The originals do not link this candidate to the specified ' + targetType + ', ' + target + '.'));
    if (employer && supplement.excludedFindings?.length) {
      const earlier = rosterCandidateGroups({ findings: supplement.excludedFindings }, person.name, nameVariants && [person.name]);
      if (earlier.some(group => creditedEmployer(group, person.name, employer))) {
        throw new Error('An earlier spelling has a sourced employer match. Review its evidence before excluding it.');
      }
      const current = ranked.flatMap(group => group.rows);
      for (const archived of unlinkedFindings(earlier, person.name, { ...dialogue, nameVariants: [person.name] },
        'The earlier search for “' + person.name + '” found this original, which does not link that spelling to ' + employer + '.')) {
        const sources = archived.sources.filter(source => !current.some(row => row.sources.some(other =>
          urlKey(other.url) === urlKey(source.url) && (normaliseClaim(other.passage) === normaliseClaim(source.passage) ||
            normaliseClaim(row.passage) === normaliseClaim(archived.claim)))));
        if (sources.length) unlinked.push({ ...archived, sources });
      }
    }
  }
  return { groups, target, targetType, unlinked };
}

async function resumeInterview(path, saved, evidence, name, options, reply, ask) {
  const { groups } = options;
  const { decisions } = saved;
  const revision = createHash('sha256').update(JSON.stringify(groups)).digest('hex');
  let changed = saved.questionRevision !== revision;
  if (changed) {
    const grounded = prompt => supportsProposition(groups, prompt.proposition, name);
    if (decisions.some(prompt => !grounded(prompt)) || (saved.issued || reply) && saved.pending && !grounded(saved.pending)) {
      throw new Error('A previously issued question has lost its supporting source. Start a fresh review in a new folder.');
    }
    if (!saved.issued && !reply) delete saved.pending;
    saved.questionRevision = revision;
  }
  if (reply) {
    if (!saved.pending || reply.number !== decisions.length + 1) throw new Error('The question has already been answered or does not exist.');
    if (!saved.issued) saved.pending.question = reviewQuestion(saved.pending, name, options);
    decisions.push({ ...saved.pending, answer: binaryAnswer(reply.response) });
    delete saved.pending;
    delete saved.issued;
  }
  if (!Object.hasOwn(saved, 'pending')) {
    saved.pending = await nextIdentityQuestion(evidence, name, decisions, { ...options, ask });
    changed = true;
  }
  if (changed) await save(path, JSON.stringify(saved, null, 2) + '\n');
}

export async function updateReview(folder, roster, selected, number, response, ask = askGemma, dialogueEngine) {
  if (selected !== undefined && (!roster[selected] || ![1, 2].includes(number) || !binaryAnswer(response))) {
    throw new Error('Supply one person number, the current question number, and yes or no.');
  }
  const header = ['# Sourced findings', '',
    'Reviewer answers distinguish candidate profiles. Each NPC line links to an original page with a named public credit. Directory listings, search snippets, and unrelated mentions are excluded. Coverage depends on which pages Exa returned and could retrieve.', '',
    'The questions table preserves the recorded answers. Where the wording has changed, it shows the original question alongside the current NPC wording. Only retained findings can receive generated dialogue.', '',
    'An *automatic extraction* came from the search pipeline. A *reviewed extract* came from a reviewer-selected passage. Both labels appear when both methods supplied cited evidence for the same attributed claim. Raw hit totals include results repeated across queries.', ''];
  const sections = [], jobs = [], pending = [];
  const stats = { retained: 0, filtered: 0, generated: 0, sourceOnly: 0, withheld: 0 };
  let lastGroup;
  for (const [i, entry] of roster.entries()) {
    const output = [];
    sections.push(output);
    const path = checkpoint(folder, i);
    const saved = await readSaved(path);
    const requested = rosterPerson(entry, saved);
    if (saved && !compatibleCheckpoint(saved, requested)) throw new Error('The search inputs changed. Start a new review folder.');
    // Keep the original roster heading when replaying a saved interview.
    const person = saved?.person.name ? { ...requested, name: saved.person.name } : requested;
    const group = person.group || 'People';
    if (group !== lastGroup) output.push('## ' + printable(group), '');
    lastGroup = group;
    output.push('### ' + (i + 1) + '. ' + printable(person.name), '');
    if (!saved) {
      if (i === selected) throw new Error('Collect the sources before answering.');
      output.push('Search pending.', '');
      continue;
    }
    const supplement = await readSaved(join(folder, 'supplement-' + (i + 1) + '.json')) || {};
    const original = saved.evidence;
    const evidence = { ...original, findings: [...original.findings, ...(supplement.findings || [])],
      matchesForReview: [...original.matchesForReview, ...(supplement.matchesForReview || [])],
      requests: original.requests + (supplement.requests || 0), pageReads: original.pageReads + (supplement.pageReads || 0) };
    if (original.requiredCountry === 'SG' && person.confirmedSourceUrls?.length) {
      evidence.confirmedSourceUrls = validateConfirmedSourceUrls(person.confirmedSourceUrls);
    }
    const { decisions } = saved;
    const name = original.nameVariants?.[0] ?? discoveryName(rosterBylines(person).primary);
    const label = extractionLabels(evidence, supplement, person, name);
    const dialogue = rosterDialogue(entry, person.name, evidence.nameVariants);
    const { groups, target, targetType, unlinked } = reviewContext(evidence, supplement, person, name, dialogue);
    const options = { ...dialogue, groups, decisions };
    await resumeInterview(path, saved, evidence, name, options, i === selected ? { number, response } : null, ask);
    const review = confirmReviewedSources(reviewPublicEvidence(evidence, name, decisions, options), person.confirmedSourceUrls,
      person.confirmedSourceUrls?.length ? rankIdentityCandidates(evidence, name, 'live', groups, undefined, dialogue.nameVariants) : []);
    let retainedEvidence = markAnsweredFindings(review.findings, decisions);
    if (review.region) {
      output.push('Country evidence · ' + review.region.status + '.', '');
      for (const source of review.region.sources) output.push('- ' + printable(source.passage) + ' · [Original](<' + source.url + '>)');
      if (review.region.sources.length) output.push('');
    }
    if (evidence.reviewFocus === 'personal') {
      const ordered = prioritisePersonalFindings(retainedEvidence, name);
      const selection = selectNpcFindings(ordered, name);
      const selected = new Map(selection.findings.map(row => [row.id, row]));
      retainedEvidence = ordered.map(row => selected.get(row.id) ?? (row.identityQuestionNumber ? row :
        { ...row, line: '', dialogueStatus: 'withheld', dialogueReason: 'outside-npc-selection' }));
      if (selection.pathway === 'linkedin-fallback') output.push('The NPC uses self-stated LinkedIn facts for this profile.', '');
    }
    if (name !== person.name) output.push('The exact name searched was **' + printable(name) + '**.', '');
    if (evidence.bylineSearches?.length) {
      output.push('**Exact-phrase searches and raw Exa hits**', '',
        ...searchLines(evidence.bylineSearches, [...review.findings, ...review.filteredOut, ...unlinked]), '');
    }
    if (target) output.push('The reviewer supplied **' + printable(target) + '** as the ' + targetType + '. ' +
      (groups.length ? 'A named original supports this affiliation.' : 'The target profile is unverified. No retrieved original connects the exact searched name to that ' + targetType + '.'), '');
    const counts = evidence.requests + ' web searches and ' + evidence.pageReads + ' original page requests.';
    output.push('Search coverage was ' + evidence.status + '. ' + counts +
      (evidence.note ? ' ' + printable(evidence.note) : ''), '');
    if (person.profileUrl && evidence.seedStatus !== 'directory excluded') output.push('Supplied [roster reference](<' + person.profileUrl + '>), ' +
      printable(evidence.seedStatus || 'provided as context only') + '.', '');
    if (evidence.referenceReads?.length) output.push('**Reviewer-supplied originals**', '',
      ...markdownTable(['Original', 'Name checked', 'Source check'], evidence.referenceReads.map(({ url, searchedAs, status }) =>
        ['[Original](<' + url + '>)', printable(searchedAs), printable(status)])), '');
    output.push('**Questions and reviewer answers**', '');
    const changedQuestion = review.questions.some(({ question }, index) => decisions[index].question !== question);
    const questionRows = review.questions.map(({ question, answer }, index) => ['Q' + (index + 1), printable(question),
      ...(changedQuestion ? [printable(decisions[index].question)] : []), printable(answer)]);
    const headers = ['No.', 'NPC question', ...(changedQuestion ? ['Originally asked'] : []), 'Recorded answer'];
    if (saved.pending) {
      const number = 'Q' + (decisions.length + 1), question = printable(reviewQuestion(saved.pending, name, dialogue));
      questionRows.push([number, question, ...(changedQuestion ? [''] : []), 'Awaiting your answer.']);
      output.push(...markdownTable(headers, questionRows), '', '**Provisional findings for the leading profile**', '',
        ...findingTable(retainedEvidence, label), '', '**Currently filtered findings**', '',
        ...findingTable([...review.filteredOut, ...unlinked], label, true), '');
      pending.push((i + 1) + '. ' + number + '. ' + question);
      continue;
    }
    if (questionRows.length) output.push(...markdownTable(headers, questionRows));
    else {
      const explanation = target && !groups.length ? 'No question was asked about the unlinked profiles.' :
        review.filteredOut.length ? 'No eligible question distinguished the remaining profiles.' :
        review.findings.length ? 'No question was needed from the available evidence.' :
          'No question was asked because the originals did not establish an eligible public credit.';
      output.push(explanation);
    }
    jobs.push(async () => {
      const retained = await generatedFindings(folder, i, retainedEvidence, options, dialogueEngine);
      stats.retained += retained.length;
      stats.filtered += review.filteredOut.length + unlinked.length;
      for (const row of retained) {
        if (row.dialogueStatus === 'generated') stats.generated++;
        else if (row.dialogueStatus === 'withheld') stats.withheld++;
        else stats.sourceOnly++;
      }
      output.push('', '**Findings for the leading profile**', '', ...findingTable(retained, label),
        '', '**Filtered-out findings**', '', ...findingTable([...review.filteredOut, ...unlinked], label, true), '',
        ...originalExcerpts([...retained, ...review.filteredOut, ...unlinked]));
    });
  }
  async function worker() {
    while (jobs.length) await jobs.shift()();
  }
  await Promise.all([worker(), worker()]);
  const summary = ['Completed reviews contain ' + stats.retained + ' retained and ' + stats.filtered + ' filtered findings.', ''];
  if (dialogueEngine) summary.push('Dialogue model `' + printable(dialogueEngine.model) + '` · ' + stats.generated + ' generated and checked · ' +
    stats.sourceOnly + ' source-only · ' + stats.withheld + ' withheld.', '');
  const output = [...header, ...summary, ...sections.flat()];
  const notes = (await readOptional(join(folder, 'review-notes.md')))?.trim();
  if (notes) output.push('## Review notes', '', notes, '');
  const report = join(folder, 'findings-review.md');
  await save(report, output.join('\n'));
  return { report, pending, stats };
}

async function main() {
  const [action, file, selected, questionNumber, answer] = process.argv.slice(2);
  if (!['collect', 'review', 'issue', 'answer'].includes(action) || !file) {
    throw new Error('Use collect or review <local-roster.json>, issue <local-roster.json> <person-number> <question-number>, or answer <local-roster.json> <person-number> <question-number> yes|no.');
  }
  const entries = JSON.parse(await readFile(file, 'utf8'));
  if (!Array.isArray(entries) || !entries.length) throw new Error('Supply a non-empty roster.');
  const roster = entries.map(entry => rosterPerson(entry));
  if (roster.some(p => (p.searchName !== undefined && !validName(p.searchName)) || (p.hint !== undefined && !validName(p.hint)) ||
    (p.group !== undefined && !validName(p.group)) || (p.profileUrl !== undefined && !publicSourceUrl(p.profileUrl)) ||
    (p.confirmedOrganisation !== undefined && !validName(p.confirmedOrganisation)) ||
    (p.confirmedSourceUrls !== undefined && (!Array.isArray(p.confirmedSourceUrls) || !p.confirmedSourceUrls.every(publicSourceUrl))) ||
    (p.confirmedProject !== undefined && !validName(p.confirmedProject)) || (p.confirmedOrganisation && p.confirmedProject))) {
    throw new Error('Supply an array of names with optional searchName, group, and public work hint.');
  }
  const subset = selected === undefined ? [...roster.keys()] : [Number(selected) - 1];
  if (subset.some(i => !Number.isInteger(i) || !roster[i])) throw new Error('Unknown roster entry.');
  await loadDiscoverySettings();
  const folder = dirname(resolve(file));
  if (action === 'answer' && (selected === undefined || !binaryAnswer(answer) || !['1', '2'].includes(questionNumber))) {
    throw new Error('Supply one person number, the current question number, and yes or no.');
  }
  if (action === 'issue') {
    if (selected === undefined || !['1', '2'].includes(questionNumber)) throw new Error('Supply one person number and the pending question number.');
    console.log(await markIssued(folder, subset[0], Number(questionNumber), entries[subset[0]]));
    return;
  }
  if (action === 'collect') {
    await collect(folder, entries, subset);
    return;
  }
  const { generateNpcReveals, NPC_DIALOGUE_MODEL, NPC_DIALOGUE_REVISION } = await import('./npc-reveals.mjs');
  const engine = { generate: generateNpcReveals, model: NPC_DIALOGUE_MODEL, revision: NPC_DIALOGUE_REVISION };
  const { report, pending } = await updateReview(folder, entries, action === 'answer' ? subset[0] : undefined,
    Number(questionNumber), binaryAnswer(answer), askGemma, engine);
  console.log(report);
  pending.forEach(item => console.log(item));
}

if (import.meta.main) main().catch(error => { console.error(error.message); process.exitCode = 1; });
