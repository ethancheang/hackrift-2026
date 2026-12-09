import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { collectPublicWork, markIssued, updateReview } from './roster-review.mjs';
import { originalCreditsEmployer } from './role-candidates.mjs';

const person = { name: 'Mira Vale' };
const first = 'https://festival.example/projects/one';
const second = 'https://studio.example/projects/two';
const credit = (url, title) => {
  const claim = person.name + ' presented ' + title + ' at Harbour Arts.';
  return { reviewedOriginal: true, category: 'project', claim, sources: [{ url, passage: claim }] };
};

test('the new roster collection uses hobby and social channels in both orders without self-disclosure queries', async () => {
  const queries = [];
  const evidence = await collectPublicWork({ firstName: 'Mira', lastName: 'Vale', hint: 'Example Employer' }, {
    reviewFocus: 'personal', search: async query => { queries.push(query); return []; },
  });
  assert.deepEqual(evidence.bylineSearches.map(row => row.query), queries);
  assert.equal(evidence.reviewFocus, 'personal');
  for (const name of ['Mira Vale', 'Vale Mira']) {
    assert.ok(queries.includes('"' + name + '" Instagram Singapore'));
    assert.ok(queries.includes('"' + name + '" Facebook Singapore'));
    assert.ok(queries.some(query => query.includes('"' + name + '" LinkedIn')));
  }
  assert.ok(queries.every(query => query.endsWith('Singapore') && !/birthday|family|email|employer/iu.test(query)));
});

test('reviewer-supplied Instagram examples are checked even with zero search hits, and cannot supply a missing credit', async t => {
  const firstPost = 'https://www.instagram.com/p/Example_A';
  const secondPost = 'https://www.instagram.com/p/Example_B';
  const person = { firstName: 'Mira', lastName: 'Vale', referenceSourceUrls: [firstPost, secondPost] };
  const reads = [];
  const evidence = await collectPublicWork(person, { reviewFocus: 'personal', search: async () => [],
    read: async url => {
      reads.push(url);
      if (url === firstPost) throw new Error('Original unavailable');
      return 'A different author wrote about an exhibition.';
    }, ask: async () => assert.fail('No named original supports a model call'),
  });
  assert.deepEqual(reads, [firstPost, secondPost]);
  assert.deepEqual(evidence.referenceReads, [
    { searchedAs: 'Mira Vale', url: firstPost, status: 'unavailable' },
    { searchedAs: 'Mira Vale', url: secondPost, status: 'name-mismatch' },
  ]);
  assert.deepEqual(evidence.findings, []);
  assert.deepEqual(evidence.matchesForReview, []);
  const folder = await mkdtemp(join(tmpdir(), 'roster-instagram-examples-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  await writeFile(join(folder, 'subject-1.json'), JSON.stringify({ person, evidence, decisions: [] }));
  const { report } = await updateReview(folder, [person]);
  assert.match(await readFile(report, 'utf8'), /Reviewer-supplied originals[\s\S]+Example_A[\s\S]+unavailable[\s\S]+Example_B[\s\S]+name-mismatch/u);
});

test('roster searches fetch public work with the exact supplied name and report a failed reference', async () => {
  const queries = [];
  const evidence = await collectPublicWork({ ...person, hint: 'Harbour Arts', profileUrl: first }, {
    async search(query) { queries.push(query); return []; },
    async read(url) { assert.equal(url, first); throw new Error('unavailable'); },
    async ask() { assert.fail('An empty search has no credits to check'); },
  });
  assert.equal(queries.length, 4);
  assert.ok(queries.every(q => q.startsWith('"Mira Vale" ')));
  assert.ok(queries.some(q => q.includes('Harbour Arts')));
  assert.equal(evidence.status, 'incomplete');
  assert.equal(evidence.seedStatus, 'original unavailable');
  assert.equal(evidence.pageReads, 1);
});

test('the Singapore roster reports two self-stated fallback facts and keeps a recognised source without country evidence in the exclusions', async t => {
  const folder = await mkdtemp(join(tmpdir(), 'singapore-roster-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const url = 'https://www.linkedin.com/in/mira-vale';
  const entry = { firstName: 'Mira', lastName: 'Vale', confirmedSourceUrls: [url] };
  const original = '# Mira Vale | LinkedIn\nSingapore\nAbout\nI built the Beacon console. I developed paper sensors.';
  const ask = async () => ({ selections: [], supportedIds: [] });
  const evidence = await collectPublicWork(entry, { reviewFocus: 'personal', ask,
    search: async () => [{ url, title: 'Mira Vale | LinkedIn' }], read: async () => original });
  const path = join(folder, 'subject-1.json');
  const record = { person: { ...entry, name: 'Mira Vale' }, evidence, decisions: [] };
  await writeFile(path, JSON.stringify(record));
  const first = await updateReview(folder, [entry], undefined, undefined, undefined, ask);
  const report = await readFile(first.report, 'utf8');
  assert.match(report, /Singapore base · supported/);
  assert.match(report, /NPC uses self-stated LinkedIn facts/);
  assert.match(report, /Privacy exposure/);
  evidence.regionEvidence = [];
  await writeFile(path, JSON.stringify(record));
  const second = await updateReview(folder, [entry], undefined, undefined, undefined, ask);
  assert.match(await readFile(second.report, 'utf8'), /Singapore base · unverified/);
  assert.equal(second.stats.retained, 0);
  assert.ok(second.stats.filtered >= 2);
});

test('roster fields search both name directions and replay a historical family-first interview', async t => {
  const entry = { group: 'Speakers', firstName: 'Kai Ming', lastName: 'Lee' };
  const queries = [];
  const evidence = await collectPublicWork(entry, { async search(query) { queries.push(query); return []; } });
  assert.equal(queries.length, 4);
  assert.deepEqual(new Set(queries.map(query => query.split('"')[1])), new Set(['Kai Ming Lee', 'Lee Kai Ming']));

  const folder = await mkdtemp(join(tmpdir(), 'roster-name-fields-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const oldEntry = { ...entry, name: 'Lee Kai Ming', nameOrder: 'family-first' };
  const passage = 'Lee Kai Ming presented Paper Atlas at Harbour Arts.';
  const existing = { person: oldEntry, evidence: { ...evidence, nameVariants: ['Lee Kai Ming', 'Kai Ming Lee'],
    matchesForReview: [{ url: first, passage }] }, decisions: [] };
  await writeFile(join(folder, 'subject-1.json'), JSON.stringify(existing));
  const { report, pending } = await updateReview(folder, [entry]);
  assert.deepEqual(pending, []);
  const markdown = await readFile(report, 'utf8');
  assert.match(markdown, /### 1\. Lee Kai Ming/u);
  assert.match(markdown, /\| Kai Ming, .*Paper Atlas.* · Lee Kai Ming \|/u);
  await updateReview(folder, [oldEntry]);
  await assert.rejects(updateReview(folder, [{ ...entry, firstName: 'Kai Bin' }]), /search inputs changed/u);
});

test('a saved literal-only review can resume from its original given/family manifest', async t => {
  const entry = { givenName: 'Kai Ming', familyName: 'Lee', nameOrder: 'family-first' };
  const folder = await mkdtemp(join(tmpdir(), 'legacy-roster-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const evidence = { status: 'complete', requests: 1, pageReads: 0, findings: [], matchesForReview: [] };
  await writeFile(join(folder, 'subject-1.json'), JSON.stringify({ person: { name: 'Lee Kai Ming' }, evidence, decisions: [] }));
  const { report } = await updateReview(folder, [entry]);
  assert.match(await readFile(report, 'utf8'), /### 1\. Lee Kai Ming/u);
  await assert.rejects(updateReview(folder, [{ ...entry, givenName: 'Lin' }]), /search inputs changed/u);
});

test('an approved literal byline accompanies the complete permutations and shorter query leads', async t => {
  const person = { firstName: 'Mira (May)', middleName: 'Jade', lastName: 'Vale', searchName: 'May Vale' };
  const queries = [];
  const evidence = await collectPublicWork(person, { async search(query) { queries.push(query); return []; } });
  assert.equal(queries.length, 9);
  assert.equal(evidence.bylineSearches.length, 9);
  assert.equal(evidence.nameVariants.length, 7);
  assert.deepEqual(evidence.bylineSearches.filter(row => row.leadOnly).map(row => row.name), ['Mira (May) Vale', 'Vale Mira (May)']);
  assert.equal(evidence.bylineSearches.filter(row => row.name === 'May Vale').length, 1);

  const folder = await mkdtemp(join(tmpdir(), 'roster-permutations-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const byline = 'Jade Vale Mira (May)';
  const claim = byline + ' presented Paper Atlas at Harbour Arts.';
  const aliasClaim = 'May Vale presented Lantern Loop at Harbour Arts.';
  evidence.matchesForReview = [{ url: first, passage: claim }, { url: second, passage: aliasClaim }];
  const ledger = evidence.bylineSearches.find(row => row.name === byline);
  Object.assign(ledger, { urls: [first], returned: 1 });
  await writeFile(join(folder, 'subject-1.json'), JSON.stringify({ person, evidence, decisions: [] }));
  const { report, pending } = await updateReview(folder, [person], undefined, undefined, undefined, async () => ({ option: 0 }));
  assert.equal(pending.length, 1);
  assert.match(await readFile(report, 'utf8'), /1 hit · 1 cited/u);
  const { report: final } = await updateReview(folder, [person], 0, 1, 'no', async () => ({ option: 0 }));
  const md = await readFile(final, 'utf8');
  assert.ok(md.includes(first) && md.includes(second));
  assert.match(md, / · Jade Vale Mira \(May\) \|/u);
  const spoken = md.split('\n').map(line => line.split(' | ')[1]).filter(cell => cell?.startsWith('Mira (May),'));
  assert.equal(spoken.length, 2);
  assert.ok(spoken.every(line => !/\b(?:Jade|Vale)\b/u.test(line)));
});

test('the local review resumes an issued question after new evidence and reports both sides of the answer', async t => {
  const folder = await mkdtemp(join(tmpdir(), 'roster-review-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const checkpoint = join(folder, 'subject-1.json');
  const supplement = join(folder, 'supplement-1.json');
  const evidence = { status: 'complete', requests: 4, pageReads: 1, findings: [credit(first, 'Lantern Loop')], matchesForReview: [] };
  await writeFile(checkpoint, JSON.stringify({ person, evidence, decisions: [] }));
  const additions = { findings: [credit(second, 'Paper Atlas')], requests: 1, pageReads: 1 };
  await writeFile(supplement, JSON.stringify(additions));
  let calls = 0;
  const model = async () => { calls++; return { option: 0 }; };
  const run = (selected, number, answer) => updateReview(folder, [person], selected, number, answer, model);
  const { pending, report } = await run();
  assert.equal(pending.length, 1);
  assert.match(pending[0], /Q1\. Mira, .+\?/u);
  const legacy = JSON.parse(await readFile(checkpoint, 'utf8'));
  legacy.pending.question = legacy.pending.question.replace('Mira,', 'Mira Vale,');
  await writeFile(checkpoint, JSON.stringify(legacy));
  const issued = await markIssued(folder, 0, 1);
  assert.equal(issued, pending[0].split('Q1. ')[1]);
  const initial = await readFile(report, 'utf8');
  assert.match(initial, /Awaiting your answer/u);
  assert.match(initial, /Provisional findings/u);
  assert.ok(initial.includes(first) && initial.includes(second));
  assert.match(initial, /5 web searches and 2 original page requests/u);
  assert.equal(calls, 1);
  additions.findings[0].sources.push({ url: 'https://arts.example/credits', passage: additions.findings[0].claim });
  await writeFile(supplement, JSON.stringify(additions));
  assert.deepEqual((await run()).pending, pending);
  assert.equal(calls, 1);
  await assert.rejects(run(0, 1, 'not sure'), /yes or no/u);
  assert.deepEqual((await run(0, 1, 'NO')).pending, []);
  const final = await readFile(report, 'utf8');
  assert.ok(final.includes(issued + ' | no |'));
  assert.ok(final.includes(first));
  assert.ok(final.includes(second));
  assert.match(final, /Filtered-out findings/u);
  assert.match(final, /reviewer denied/u);
  await assert.rejects(run(0, 1, 'yes'), /already been answered/u);
  const historical = JSON.parse(await readFile(checkpoint, 'utf8'));
  historical.decisions[0].question = legacy.pending.question;
  await writeFile(checkpoint, JSON.stringify(historical));
  await run();
  const historicalReport = await readFile(report, 'utf8');
  assert.ok(historicalReport.includes(issued + ' | ' + legacy.pending.question + ' | no |'));
  assert.deepEqual(JSON.parse(await readFile(checkpoint, 'utf8')).decisions, historical.decisions);
});

test('a supplied employer requires a named original before asking or presenting a profile', async t => {
  const folder = await mkdtemp(join(tmpdir(), 'roster-employer-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const evidence = { status: 'complete', requests: 4, pageReads: 2,
    findings: [credit(first, 'Lantern Loop'), credit(second, 'Paper Atlas')], matchesForReview: [] };
  await writeFile(join(folder, 'subject-1.json'), JSON.stringify({ person, evidence, decisions: [] }));
  const known = { ...person, confirmedOrganisation: 'Harbour Arts' };
  const run = () => updateReview(folder, [known], undefined, undefined, undefined, () => assert.fail('No namesake question expected'));
  let { pending, report } = await run();
  assert.deepEqual(pending, []);
  let [leading, filtered] = (await readFile(report, 'utf8')).split('**Filtered-out findings**');
  assert.match(leading, /target profile is unverified/u);
  assert.match(leading, /\| No eligible finding \|/u);
  assert.ok(filtered.includes(first) && filtered.includes(second));
  assert.match(filtered, /originals do not link/u);
  const role = 'Mira Vale works for Harbour Arts.';
  const roleUrl = 'https://employer.example/our-team';
  await writeFile(join(folder, 'supplement-1.json'), JSON.stringify({ findings: [{ reviewedOriginal: true, category: 'employer',
    claim: role, sources: [{ url: roleUrl, passage: role }] }] }));
  ({ pending, report } = await run());
  assert.deepEqual(pending, []);
  [leading, filtered] = (await readFile(report, 'utf8')).split('**Filtered-out findings**');
  assert.ok(leading.includes(roleUrl));
  assert.ok(filtered.includes(first) && filtered.includes(second));
  for (const passage of ['Mira Vale spoke at Harbour Arts.', 'Dara Vale works for Harbour Arts and interviewed Mira Vale.',
    'Mira Vale works for Harbour Arts Productions.', 'Mira Vale may work for Harbour Arts.']) {
    assert.equal(originalCreditsEmployer({ url: first, passage }, person.name, known.confirmedOrganisation), false);
  }
});

test('the About section binds a first-person role exclusively to the approved named member', () => {
  const url = 'https://www.linkedin.com/in/mira-test';
  const profile = '# Mira Vale\n\nProgramme Manager\n\n## About\nI build public installations. ';
  const statement = 'As a Programme Manager at Harbour Arts Singapore, I organise exhibitions.';
  const credited = (tail, approved = url) => originalCreditsEmployer({ url, passage: profile + tail }, person.name, 'Harbour Arts', approved);
  assert.equal(credited(statement), true);
  assert.equal(credited(statement, 'https://www.linkedin.com/in/other-test'), false);
  for (const other of ['If I joined, I would be a Programme Manager at Harbour Arts Singapore.',
    'My colleague said, “' + statement + '”', 'I visited a conference at Harbour Arts Singapore.',
    'As a Programme Manager at Harbour Arts Singapore, my colleague organises exhibitions.']) {
    assert.equal(credited(other), false);
  }
});

test('a project byline identifies its author while a venue mention stays in the audit', async t => {
  const folder = await mkdtemp(join(tmpdir(), 'roster-project-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const artist = credit(first, 'Lantern Loop');
  artist.sources[0].passage = '# Lantern Loop\n\nProject by Mira Vale\n\nProject year 2025';
  const evidence = { status: 'complete', requests: 4, pageReads: 2, findings: [artist, credit(second, 'Paper Atlas')], matchesForReview: [] };
  await writeFile(join(folder, 'subject-1.json'), JSON.stringify({ person, evidence, decisions: [] }));
  const { report, pending } = await updateReview(folder, [{ ...person, confirmedProject: 'Lantern Loop' }]);
  const [leading, filtered] = (await readFile(report, 'utf8')).split('**Filtered-out findings**');
  assert.deepEqual(pending, []);
  assert.ok(leading.includes(first) && filtered.includes(second));
  assert.match(leading, /as the project/u);
});

test('an approved alternate spelling preserves other exact-spelling sources with their exclusion reason', async t => {
  const folder = await mkdtemp(join(tmpdir(), 'roster-spellings-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const known = { ...person, searchName: 'Vale Mira', confirmedOrganisation: 'Harbour Arts' };
  const role = 'Vale Mira is a founding software engineer at Harbour Arts.';
  const evidence = { status: 'complete', requests: 4, pageReads: 1, matchesForReview: [],
    findings: [{ reviewedOriginal: true, category: 'employer', claim: role, sources: [{ url: first, passage: role }] }] };
  await writeFile(join(folder, 'subject-1.json'), JSON.stringify({ person: known, evidence, decisions: [] }));
  await writeFile(join(folder, 'supplement-1.json'), JSON.stringify({ excludedFindings: [credit(second, 'Solar Canopy')] }));
  const { report, pending } = await updateReview(folder, [known]);
  const [leading, filtered] = (await readFile(report, 'utf8')).split('**Filtered-out findings**');
  assert.deepEqual(pending, []);
  assert.ok(leading.includes(first) && filtered.includes(second));
  assert.match(filtered, /earlier search for “Mira Vale”/u);
});

test('revisiting the original spelling retains historical exclusions and counts repeated originals once', async t => {
  const folder = await mkdtemp(join(tmpdir(), 'roster-repeat-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const known = { firstName: 'Mira', lastName: 'Vale', confirmedOrganisation: 'Harbour Arts' };
  const one = credit(first, 'Solar Canopy'), two = credit(second, 'Paper Atlas');
  const evidence = { status: 'complete', requests: 4, pageReads: 1, nameVariants: ['Mira Vale', 'Vale Mira'],
    matchesForReview: [], findings: [one] };
  await writeFile(join(folder, 'subject-1.json'), JSON.stringify({ person: known, evidence, decisions: [] }));
  await writeFile(join(folder, 'supplement-1.json'), JSON.stringify({ excludedFindings: [one, two] }));
  const { report } = await updateReview(folder, [known]);
  const filtered = (await readFile(report, 'utf8')).split('**Filtered-out findings**')[1];
  assert.equal(filtered.split(first).length, 2);
  assert.equal(filtered.split(second).length, 2);
});

test('a single citation can support separate automatic, reviewed, and jointly extracted facts', async t => {
  const folder = await mkdtemp(join(tmpdir(), 'roster-provenance-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const [automatic, reviewed, both] = ['Lantern Loop', 'Paper Atlas', 'Solar Canopy'].map(title => credit(first, title));
  both.claim = 'Mira Vale is credited with presenting Solar Canopy.';
  const evidence = { status: 'complete', requests: 3, pageReads: 1, findings: [],
    matchesForReview: [automatic.sources[0], both.sources[0]], bylineSearches: [
      { name: person.name, leadOnly: false, status: 'complete', returned: 2, urls: [first] },
      { name: person.name, leadOnly: false, status: 'complete', returned: 1, urls: [first] },
      { name: person.name, leadOnly: false, status: 'failed', returned: null, urls: [] },
    ] };
  await writeFile(join(folder, 'subject-1.json'), JSON.stringify({ person, evidence, decisions: [] }));
  await writeFile(join(folder, 'supplement-1.json'), JSON.stringify({ findings: [reviewed, both] }));
  const run = (selected, number, response) => updateReview(folder, [person], selected, number, response, async () => ({ option: 0 }));
  let page = await run();
  for (let i = 1; page.pending.length && i <= 2; i++) page = await run(0, i, 'yes');
  assert.deepEqual(page.pending, []);
  const markdown = await readFile(page.report, 'utf8');
  const rows = markdown.split('<details>')[0].split('\n').filter(line => line.includes('](<' + first + '>)'));
  assert.ok(rows.some(line => line.includes('Lantern Loop') && line.endsWith(' automatic extraction |')));
  assert.ok(rows.some(line => line.includes('Paper Atlas') && line.endsWith(' reviewed extract |')));
  assert.ok(rows.some(line => line.includes('Solar Canopy') && line.endsWith(' automatic extraction and reviewed extract |')));
  assert.equal(rows.filter(line => line.includes('Solar Canopy')).length, 1);
  assert.equal(rows.filter(line => line.includes('queries')).length, 1);
  assert.ok(rows.some(line => line.includes('3 queries · 3 hits (failed) · 1 cited')));
});

test('a confirmed original adds only its own credit, and accepted dialogue is cached per eligible finding', async t => {
  const folder = await mkdtemp(join(tmpdir(), 'roster-confirmed-page-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const other = 'https://studio.example/projects/another';
  const evidence = { status: 'complete', requests: 4, pageReads: 3, matchesForReview: [],
    findings: [credit(first, 'Lantern Loop'), credit(second, 'Paper Atlas'), credit(other, 'Solar Canopy')] };
  await writeFile(join(folder, 'subject-1.json'), JSON.stringify({ person, evidence, decisions: [] }));
  const ask = async () => ({ option: 0 });
  let page = await updateReview(folder, [person], undefined, undefined, undefined, ask);
  for (let i = 1; page.pending.length && i <= 2; i++) page = await updateReview(folder, [person], 0, i, 'yes', ask);
  const [leading, excluded] = (await readFile(page.report, 'utf8')).split('**Filtered-out findings**');
  assert.ok(leading.includes(first) && excluded.includes(second) && excluded.includes(other));
  const roster = [{ ...person, confirmedSourceUrls: [second + '?utm_source=fixture'] }];
  const calls = [];
  const engine = { model: 'offline', revision: 1, async generate(rows, options) {
    calls.push(rows.map(row => row.id));
    assert.ok(rows.filter(row => options.confirmedIds.includes(row.id)).every(row => row.sources.every(source => source.url === second)));
    return rows.map(row => ({ ...row, line: 'Mira, the public programme has this credit.', dialogueStatus: 'generated', dialogueModel: 'offline' }));
  } };
  const regenerate = () => updateReview(folder, roster, undefined, undefined, undefined, ask, engine);
  page = await regenerate();
  const [kept, filtered] = (await readFile(page.report, 'utf8')).split('**Filtered-out findings**');
  assert.ok(kept.includes(second) && kept.includes('Reviewer-confirmed source'));
  assert.ok(kept.includes('Generated by offline') && filtered.includes(other) && !filtered.includes(second));
  assert.ok(!filtered.includes('Generated by offline'));
  assert.match(kept, /Identity clue from Q1/u);
  assert.equal(calls[0].length, 1);
  await regenerate();
  assert.equal(calls.length, 1);
  engine.revision++;
  await regenerate();
  assert.equal(calls.length, 2);

  // Retry the independent reveal while keeping the answered credit silent.
  engine.revision++;
  const generated = engine.generate;
  const retryIds = [];
  engine.generate = async (rows, options) => {
    const checked = await generated(rows, options);
    if (retryIds.length) { assert.deepEqual(rows.map(row => row.id), retryIds); return checked; }
    retryIds.push(checked[0].id);
    checked[0] = { ...rows[0], line: '', dialogueStatus: 'withheld', dialogueReason: 'model-unavailable' };
    return checked;
  };
  const withOutage = await regenerate();
  assert.match(await readFile(withOutage.report, 'utf8'), /Withheld · model unavailable/u);
  assert.equal(withOutage.stats.withheld, 2);
  const recovered = await regenerate();
  assert.equal(recovered.stats.generated, 1);
  assert.equal(calls.length, 4);
});
