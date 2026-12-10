import assert from 'node:assert/strict';
import test from 'node:test';
import { prepareHandoff } from './handoff.mjs';
import { createGuidedDiscovery } from './guided.mjs';
import { selectFindings, collectCandidates, rankCandidates } from './evidence-ranking.mjs';
import { fictionalSource, createSearchSession } from './workflow.mjs';
import { scopedReviewCredits } from './review-passage.mjs';

const name = 'Mira Vale';
const project = 'Lantern Loop';
const event = 'Harbour Showcase';
const demo = () => createSearchSession({ name, mode: 'fictional' });
const tick = () => new Promise(resolve => setImmediate(resolve));

async function start(session) {
  session.start();
  await tick();
  return session.snapshot();
}
async function reply(session, text) {
  const id = session.snapshot().prompt.id;
  assert.ok(session.answer(id, text));
  assert.equal(session.answer(id, text), false);
  await tick();
  return session.snapshot();
}
const finding = (passage, url) => ({ category: 'project', claim: passage, sources: [{ url, source: new URL(url).hostname, passage }] });
const publicUrl = n => 'https://festival.example/credit-' + n;
const localPage = (byline, claim) => '# ' + byline + '\n' + claim + '\n' + byline + ' is based in Singapore.';
const localEvidence = url => [{ url, matchedName: name, state: 'supported', singleSubject: true, passage: name + ' is based in Singapore.' }];

test('a binary encounter disambiguates fictional namesakes and links each reveal to its original', async () => {
  const play = demo();
  const { prompt } = await start(play);
  assert.equal(prompt.number, 1);
  assert.match(prompt.question, /^Mira,/u);
  assert.ok(!prompt.question.includes('Vale'));
  assert.match(prompt.question, /Lantern Loop/u);
  assert.ok(prompt.question.endsWith('?'));
  for (const invalid of ['', 'Not sure', 'yes and no', 'My phone number is 12345678']) {
    assert.equal(play.answer(prompt.id, invalid), false);
    assert.deepEqual(play.snapshot().prompt, prompt);
  }
  const result = await reply(play, 'YES');
  assert.equal(result.status, 'complete');
  assert.equal(result.prompt, null);
  assert.equal(new Set(result.findings.map(r => r.id)).size, 3);
  for (const reveal of result.findings) {
    assert.equal(reveal.attribution, 'direct');
    assert.match(reveal.line, /^Mira,/u);
    assert.ok(!reveal.line.includes('Vale'));
    assert.match(reveal.claim, /Lantern Loop/u);
    assert.ok(fictionalSource('lantern-programme').passage.includes(reveal.sources[0].passage));
  }
  assert.equal(fictionalSource('__proto__'), null);
  const audit = play.reviewEvidence();
  const identity = audit.findings.filter(row => row.identityQuestionNumber);
  assert.equal(audit.findings.length, 4);
  assert.equal(identity.length, 1);
  assert.equal(identity[0].line, '');
  assert.ok(!result.findings.some(row => row.id === identity[0].id));
  assert.equal(audit.filteredOut.length, 1);
  assert.deepEqual(audit.questions, [{ question: prompt.question, answer: 'yes' }]);
});

test('personal review selects an independent hobby before the speech limit and keeps all evidence', async () => {
  const play = createSearchSession({ name, mode: 'fictional', reviewFocus: 'personal' });
  await start(play);
  const result = await reply(play, 'yes');
  assert.equal(result.findings.length, 3);
  assert.equal(result.findings[0].category, 'interest');
  assert.ok(result.findings.slice(1).every(row => row.revealBasis === 'public-fallback'));
  assert.match(result.findings[0].line, /chess set/u);
  const audit = play.reviewEvidence();
  assert.equal(audit.findings.length, 4);
  assert.equal(audit.filteredOut.length, 1);
  assert.ok(audit.findings.some(row => !row.personalReview.eligible));
  assert.throws(() => createSearchSession({ name, mode: 'fictional', reviewFocus: 'invalid' }), /review focus/u);
});

test('no rejects the credited profile and keeps the remaining namesake provisional', async () => {
  const play = demo();
  await start(play);
  const state = await reply(play, 'no');
  assert.equal(state.status, 'complete');
  assert.deepEqual(state.findings.map(r => r.sources[0].url), ['fixture:atlas-programme']);
  assert.equal(state.findings[0].attribution, 'provisional');
  assert.ok(play.reviewEvidence().filteredOut.every(row => row.claim.includes('Lantern Loop')));
});

test('partial provider coverage without questions still returns eligible originals', async () => {
  const play = createSearchSession({ name, consent: true, reviewFocus: 'all', createDiscovery: () => ({
    start: async () => ({ status: 'incomplete', reason: 'original-unavailable', regionEvidence: localEvidence(publicUrl(1)), matchesForReview: [
      { url: publicUrl(1), passage: name + ' performed at the Harbour Showcase.' },
    ] }),
  }) });
  const state = await start(play);
  assert.equal(state.status, 'incomplete');
  assert.equal(state.reason, 'original-unavailable');
  assert.deepEqual(state.findings.map(row => [row.sources[0].url, row.attribution]), [[publicUrl(1), 'provisional']]);
});

test('a dismissed candidate stays suppressed and a fresh playthrough has independent prompts', async () => {
  const play = demo();
  const other = demo();
  const first = await start(play);
  await start(other);
  assert.equal(other.answer(first.prompt.id, project), false);
  const { findings } = await reply(play, 'yes');
  assert.equal(play.dismiss('missing'), false);
  assert.equal(play.dismiss(findings[0].id), true);
  assert.deepEqual(play.snapshot().findings, []);
  assert.equal(play.dismiss(findings[0].id), false);
  play.start();
  assert.equal(play.snapshot().dismissed, true);
  assert.equal((await reply(other, 'yes')).findings.length, 3);
});

test('an interrupted run cannot publish late results or restart', async () => {
  const pending = Promise.withResolvers();
  let starts = 0, interrupts = 0;
  const play = createSearchSession({ name, consent: true, createDiscovery: () => ({
    start() { starts++; return pending.promise; }, snapshot: () => ({}), interrupt() { interrupts++; },
  }) });
  play.start();
  play.start();
  play.end();
  play.end();
  pending.resolve({ status: 'complete', findings: [finding(name + ' built Lantern Loop.', publicUrl(1))] });
  await tick();
  play.start();
  assert.deepEqual([starts, interrupts, play.snapshot().status], [1, 1, 'ended']);
  assert.deepEqual(play.snapshot().findings, []);
});

test('a forced incomplete reason finishes before discovery starts', async () => {
  let called = false;
  const play = createSearchSession({
    name, consent: true, forceIncomplete: 'reveal-coverage-timeout',
    createDiscovery() { called = true; return { start: async () => ({ status: 'complete', findings: [] }) }; },
  });
  const state = await start(play);
  assert.equal(called, false);
  assert.equal(state.status, 'incomplete');
  assert.equal(state.reason, 'reveal-coverage-timeout');
  assert.deepEqual(state.findings, []);
  assert.equal(JSON.stringify(state).includes('Search timed out'), false);
});

test('transport failure produces an incomplete run without exposing exception details', async () => {
  const play = createSearchSession({ name, consent: true, createDiscovery: () => ({
    start: async () => { throw Error('secret diagnostic'); }, snapshot: () => ({}),
  }) });
  const state = await start(play);
  assert.equal(state.status, 'incomplete');
  assert.deepEqual(state.findings, []);
  assert.ok(!JSON.stringify(state).includes('secret'));
});

test('only original, named, safe passages can become evidence, never preview candidates or private categories', () => {
  const valid = finding(name + ' built Lantern Loop for the Harbour Showcase.', publicUrl(1));
  const arm = { findings: [
    valid, valid,
    { ...valid, category: 'public_contact' },
    finding('Mira built the Lantern Loop project.', publicUrl(2)),
    finding(name + ' shared a private password for Lantern Loop.', publicUrl(3)),
    finding(name + ' presented Lantern Loop.', publicUrl(4) + '?token=example'),
    finding(name + ' presented Lantern Loop.', publicUrl(4) + '?tel=87650000'),
    finding(name + ' presented Lantern Loop.', publicUrl(4) + '?q=a%40example.com'),
    finding(name + ' presented Lantern Loop.', publicUrl(4) + '/%2B6587650000'),
  ], candidates: [{ url: publicUrl(5), passage: name + ' invented an entirely different project.' }] };
  const findings = selectFindings(rankCandidates(collectCandidates(arm, name, 'live'), name, [project]), name);
  assert.deepEqual(findings.map(r => r.sources), [valid.sources]);
});

test('separate namesakes on one programme need a second clue and cannot donate each other’s facts', () => {
  const entries = [
    finding(name + ' built Lantern Loop for the Harbour Showcase.', publicUrl(1)),
    finding(name + ' built Paper Atlas for the Harbour Showcase.', publicUrl(1)),
  ];
  const groups = collectCandidates({ findings: entries }, name, 'live');
  const before = rankCandidates(groups, name, [event]);
  assert.equal(selectFindings(before, name)[0].attribution, 'provisional');
  const after = selectFindings(rankCandidates(groups, name, [event, 'Paper Atlas']), name);
  assert.deepEqual(after.map(r => r.claim), [entries[1].claim]);
});

test('a shared named member link can connect originals, deduplicate them, and cap their findings', () => {
  const member = '[' + name + '](https://www.linkedin.com/in/mira-example)';
  const sources = Array.from({ length: 5 }, (_, n) => finding(member + ' built exhibit ' + n + ' for Lantern Loop at the Harbour Showcase.', publicUrl(n)));
  const duplicate = finding(sources[0].claim, publicUrl(9));
  const other = finding(name + ' presented Paper Atlas at the Harbour Showcase.', publicUrl(8));
  const groups = collectCandidates({ findings: [sources[0], duplicate, ...sources.slice(1), other] }, name, 'live');
  const findings = selectFindings(rankCandidates(groups, name, [event, project]), name);
  assert.equal(findings.length, 3);
  assert.equal(findings[0].sources.length, 2);
  assert.ok(findings.every(r => r.claim.includes(project) && r.attribution === 'direct'));
});

test('a single live candidate goes straight from the named original to a sourced finding', async () => {
  const source = publicUrl(1);
  const claim = name + ' built Lantern Loop for the Harbour Showcase.';
  let reads = 0;
  const play = createSearchSession({ name, consent: true, reviewFocus: 'all', createDiscovery: (identity, options) =>
    createGuidedDiscovery(identity, { ...options,
      search: async () => [{ url: source, title: name + ' exhibition programme' }],
      read: async () => { reads++; return localPage(name, claim); },
      ask: async (_instruction, data) => {
        assert.ok(!data.publicTopics);
        if (data.pages) return { selections: [{ page: 0, excerpt: 0, category: 'project' }] };
        if (data.findings) return { supportedIds: data.findings.map(f => f.id) };
        return { clue: project };
      },
    }),
  });
  play.start();
  const state = await play.waitForInput();
  assert.equal(state.status, 'complete');
  assert.equal(state.prompt, null);
  assert.equal(reads, 1);
  assert.equal(state.findings[0].attribution, 'provisional');
  assert.deepEqual(state.findings[0].sources, [{ url: source, source: 'festival.example', passage: claim }]);
});

test('a matching search preview without a named original yields no question or reveal', async () => {
  const play = createSearchSession({ name, consent: true, createDiscovery: (identity, options) =>
    createGuidedDiscovery(identity, { ...options,
      search: async () => [{ url: publicUrl(1), title: name + ' exhibition programme' }],
      read: async () => 'Another exhibitor built a lamp.',
      ask: async () => assert.fail('No model call is justified by the original.'),
    }),
  });
  play.start();
  const state = await play.waitForInput();
  assert.deepEqual([state.status, state.prompt, state.reason, state.findings],
    ['complete', null, 'no-supported-findings', []]);
});

test('a legacy two-field search binds its name to every question and sourced reveal', async () => {
  const givenName = 'Mira Jo-Anne', familyName = 'de O’Vale';
  const expected = givenName + ' ' + familyName, reverse = familyName + ' ' + givenName;
  const sources = new Map(['Lantern Loop', 'Paper Atlas', 'Reed House'].map((activity, i) =>
    [publicUrl(i + 1), expected + ' works at ' + activity + '.']));
  sources.set(publicUrl(4), reverse + ' presented Glass Theatre at the Harbour Showcase.');
  const queries = [];
  const play = createSearchSession({ givenName, familyName, consent: true, reviewFocus: 'all',
    createDiscovery: (identity, options) => createGuidedDiscovery(identity, { ...options,
      search: async query => {
        queries.push(query);
        return [...sources.keys()].map(url => ({ url, title: expected + ' exhibition programme' }));
      },
      read: async url => localPage(url === publicUrl(4) ? reverse : expected, sources.get(url)),
      ask: async (_instruction, data) => {
        if (data.options) return { option: 0, wording: 1 };
        if (data.pages) return { selections: [{ page: 0, excerpt: 0, category: 'employer' }] };
        return { supportedIds: data.findings.map(row => row.id) };
      },
    }),
  });
  play.start();
  const first = await play.waitForInput();
  assert.equal(first.name, expected);
  assert.ok(first.prompt.question.startsWith(givenName + ','));
  assert.ok(!first.prompt.question.includes(familyName));
  assert.match(first.prompt.question, /Lantern Loop/u);
  assert.ok(play.answer(first.prompt.id, 'no'));
  const second = await play.waitForInput();
  assert.equal(queries.length, 5);
  assert.equal(second.prompt.number, 2);
  assert.ok(second.prompt.question.startsWith(givenName + ','));
  assert.ok(!second.prompt.question.includes(familyName));
  assert.match(second.prompt.question, /Paper Atlas/u);
  assert.ok(play.answer(second.prompt.id, 'yes'));
  const result = await play.waitForInput();
  assert.equal(result.status, 'complete');
  assert.equal(queries.length, 6);
  assert.ok(queries.every(query => query.includes('"' + expected + '"') && !query.includes(reverse)));
  assert.deepEqual(result.findings, []);
  assert.equal(result.reason, 'no-independent-reveals');
  const audit = play.reviewEvidence();
  assert.deepEqual(audit.questions.map(q => q.answer), ['no', 'yes']);
  assert.equal(audit.filteredOut.length, 2);
  assert.equal(audit.findings.length, 1);
  for (const row of [...audit.findings, ...audit.filteredOut]) {
    if (row.identityQuestionNumber) assert.equal(row.line, '');
    else assert.ok(row.line.startsWith(givenName + ','));
    assert.ok(!row.line.includes(familyName));
    assert.ok(row.sources.every(source => source.passage.includes(expected) && source.url !== publicUrl(4)));
  }
});

test('a permutation and a shortened query can surface the same full byline without attributing a namesake', async () => {
  const full = 'Vale Mira Kate Jo', short = 'Mira Kate Vale';
  const credit = full + ' built Lantern Loop for the Harbour Showcase.';
  const urls = [publicUrl(1), publicUrl(2)];
  const play = createSearchSession({
    firstName: 'Mira Kate', middleName: 'Jo', lastName: 'Vale', consent: true, reviewFocus: 'all',
    createDiscovery: (identity, options) => createGuidedDiscovery(identity, {
      ...options,
      async search(query) {
        if (query.includes('"' + full + '"')) return [{ url: urls[0], title: full }];
        if (query.includes('"' + short + '"')) return [{ url: urls[0], title: full }, { url: urls[1], title: short }];
        return [];
      },
      read: async url => url === urls[0] ? localPage(full, credit) : short + ' presented Paper Atlas at Harbour Arts.',
      ask: async (_, data) => data.pages ? { selections: [{ page: 0, excerpt: 0, category: 'project' }] } :
        { supportedIds: (data.findings ?? []).map(finding => finding.id) },
    }),
  });
  play.start();
  const state = await play.waitForInput();
  assert.equal(state.status, 'complete');
  assert.equal(state.name, 'Mira Kate Jo Vale');
  assert.equal(state.findings.length, 1);
  assert.ok(state.findings[0].line.startsWith('Mira Kate,'));
  assert.ok(!state.findings[0].line.includes('Vale'));
  const [source] = state.findings[0].sources;
  assert.equal(source.passage, credit);
  assert.equal(source.matchedName, full);
  const handoff = prepareHandoff(state, { [state.findings[0].id]: 'mine' });
  assert.equal(handoff.scoreInputs[0].claim, credit);
  assert.deepEqual(handoff.scoreInputs[0].sources, state.findings[0].sources);
  const { bylineSearches } = play.reviewEvidence();
  assert.deepEqual(new Set(bylineSearches.filter(search => !search.leadOnly).map(search => search.name)), new Set([
    'Mira Kate Jo Vale', 'Vale Mira Kate Jo', 'Jo Mira Kate Vale', 'Mira Kate Vale Jo', 'Jo Vale Mira Kate', 'Vale Jo Mira Kate',
  ]));
  assert.ok(bylineSearches.some(search => search.name === short && search.leadOnly && search.returned === 2));
  for (const name of [full, short]) {
    assert.ok(bylineSearches.some(search => search.name === name && search.citedUrls.includes(urls[0])));
  }
  assert.ok(bylineSearches.every(search => !search.citedUrls.includes(urls[1])));
});

test('a live self-search requires explicit consent and a valid exact-phrase name', () => {
  assert.throws(() => createSearchSession({ mode: 'live', name }), /Consent/u);
  for (const badName of ['""', 'someone" else', 'line\nbreak', 'a'.repeat(121)]) {
    assert.throws(() => createSearchSession({ mode: 'live', name: badName, consent: true }), /name/u);
  }
});

test('the live workflow publishes generated speech alongside its untouched claim and hop audit', async () => {
  const claim = 'Mira Vale attended the Harbour Robotics Showcase.';
  const url = publicUrl(1);
  const log = [];
  const ask = async (_, data) => {
    log.push(data.task);
    return data.task === 'write-reveals' ? { lines: [{ id: 0, line: 'the programme lists an attendee at the Harbour Robotics Showcase.' }] } : { supported: [0] };
  };
  const followUpEvidence = [{ status: 'not-linked' }];
  const play = createSearchSession({ name, consent: true, ask, reviewFocus: 'all', createDiscovery: () => ({
    start: async () => ({ status: 'complete', regionEvidence: localEvidence(url), matchesForReview: [{ url, passage: claim }], followUpEvidence }),
  }) });
  play.start();
  const state = await play.waitForInput();
  const [row] = state.findings;
  assert.deepEqual(log, ['write-reveals', 'verify-reveals']);
  assert.equal(row.dialogueStatus, 'generated');
  assert.equal(row.line, 'Mira, the programme lists an attendee at the Harbour Robotics Showcase.');
  assert.equal(row.sources[0].passage, claim);
  assert.deepEqual(play.reviewEvidence().findings, state.findings);
  assert.deepEqual(play.reviewEvidence().followUpEvidence, followUpEvidence);
});

test('a Singapore-based player with no personal reveal gets three distinct self-stated LinkedIn facts in the normal live workflow', async () => {
  const url = 'https://sg.linkedin.com/in/mira-vale';
  const original = '# Mira Vale | LinkedIn\nLocation: Singapore\nAbout\nI created a prototype for the Lantern project. I presented the Beacon prototype. I published the final report.\nRecommendations\nI founded a transit company.';
  const queries = [];
  const session = createSearchSession({ firstName: 'Mira', lastName: 'Vale', consent: true,
    ask: async () => ({}),
    createDiscovery: (identity, options) => createGuidedDiscovery(identity, { ...options,
      search: async query => { queries.push(query); return /linkedin/iu.test(query) ? [{ url, title: name }] : []; },
      read: async () => original,
    }),
  });
  try {
    session.start();
    const result = await session.waitForInput();
    const audit = session.reviewEvidence();
    assert.ok(queries.some(query => /linkedin/iu.test(query)));
    assert.equal(audit.region.status, 'supported');
    assert.equal(audit.revealPathway, 'linkedin-fallback');
    assert.equal(result.findings.length, 3);
    for (const finding of result.findings) {
      assert.equal(finding.revealBasis, audit.revealPathway);
      assert.equal(finding.sources[0].url, url);
      assert.match(finding.line, /^Mira, the LinkedIn author wrote, “I /u);
      assert.equal(finding.dialogueStatus, 'source-fallback');
      assert.doesNotMatch(finding.claim, /founded|transit company/iu);
    }
  } finally { session.end(); }
});

test('grounded LinkedIn lines fill slots left by an unvoiceable personal remark while preserving that finding in the audit', async () => {
  const url = 'https://sg.linkedin.com/in/mira-vale';
  const original = '# Mira Vale | LinkedIn\nLocation: Singapore\nAbout\nI enjoy chess as a hobby under the name Mira Vale. I developed paper sensors. I published the prototype report. I presented Lantern Loop.';
  const session = createSearchSession({ firstName: 'Mira', lastName: 'Vale', consent: true, ask: async () => ({}),
    createDiscovery: (identity, options) => createGuidedDiscovery(identity, { ...options,
      search: async () => [{ url, title: name }], read: async () => original,
    }),
  });
  try {
    session.start();
    const result = await session.waitForInput();
    const audit = session.reviewEvidence();
    const personal = audit.findings.find(row => row.personalReview.eligible);
    assert.equal(personal.dialogueStatus, 'withheld');
    assert.equal(audit.revealPathway, 'linkedin-fallback');
    assert.equal(result.findings.length, 3);
    assert.ok(result.findings.every(row => row.line && row.id !== personal.id));
  } finally { session.end(); }
});

test('ending a live session cancels pending dialogue and prevents reopening a completed audit', async () => {
  const credit = 'Mira Vale attended the Harbour Robotics Showcase.';
  const started = Promise.withResolvers(), pending = Promise.withResolvers();
  const play = createSearchSession({ name, consent: true, reviewFocus: 'all', ask: async (_, __, { signal }) => {
    started.resolve(signal); return pending.promise;
  }, createDiscovery: () => ({ start: async () => ({ status: 'complete', regionEvidence: localEvidence(publicUrl(1)),
    matchesForReview: [{ url: publicUrl(1), passage: credit }] }) }) });
  play.start();
  const signal = await started.promise;
  const waiting = play.waitForInput();
  play.end();
  assert.equal(signal.aborted, true);
  assert.equal((await waiting).status, 'ended');
  pending.resolve({ lines: [] });
  await tick();
  assert.equal(play.snapshot().status, 'ended');
  assert.throws(() => play.reviewEvidence(), /Finish the search/u);
});

test('a ranked public mention, work card, and education card can fill three sourced encounters', async () => {
  const url = publicUrl(1);
  const mentions = [
    'Mira Vale, Software Engineer at Harbour Labs.',
    'Mira Vale | Graduate of Cedar Institute.',
    'Harbour Programme credits Mira Vale as a volunteer for the Robotics Showcase.',
  ];
  const result = passages => ({
    status: 'complete', regionEvidence: localEvidence(url),
    matchesForReview: passages.map(passage => ({ url, passage })),
  });
  const session = createSearchSession({ name, consent: true, extendRevealCoverage: true, ask: async () => ({}),
    createDiscovery: (_, { needsRevealCoverage }) => ({
      async start() {
        assert.equal(needsRevealCoverage(result(mentions.slice(0, 1))), true);
        assert.equal(needsRevealCoverage(result(mentions)), false);
        return result(mentions);
      },
    }),
  });
  try {
    session.start();
    const state = await session.waitForInput();
    assert.equal(state.status, 'complete');
    assert.equal(state.findings.length, 3);
    assert.deepEqual(new Set(state.findings.map(row => row.category)), new Set(['employer', 'school', 'public-mention']));
    assert.equal(new Set(state.findings.map(row => row.line)).size, 3);
    assert.deepEqual(new Set(state.findings.map(row => row.sources[0].passage)), new Set(mentions));
  } finally { session.end(); }
});

test('paraphrased work credits trigger more coverage and count only once in a partial campus run', async () => {
  const url = publicUrl(1);
  const original = {
    status: 'complete', regionEvidence: localEvidence(url),
    matchesForReview: ['Mira Vale worked at Harbour Labs.', 'Mira Vale previously worked at Harbour Labs.', 'Mira Vale studied at Cedar Institute.']
      .map(passage => ({ url, passage })),
  };
  const session = createSearchSession({ name, consent: true, extendRevealCoverage: true, ask: async () => ({}),
    createDiscovery: (_, { needsRevealCoverage }) => ({
      async start() {
        assert.equal(needsRevealCoverage(original), true);
        return original;
      },
    }),
  });
  try {
    session.start();
    const state = await session.waitForInput();
    assert.equal(state.status, 'incomplete');
    assert.equal(state.reason, 'insufficient-sourced-reveals');
    assert.equal(state.findings.length, 2);
    assert.equal(session.reviewEvidence().findings.length, 3);
  } finally { session.end(); }
});

test('a confirmed school can leave a distinct sourced degree for the campus encounter', async () => {
  const url = 'https://festival.example/speakers/mira-vale';
  const interview = [
    '# Mira Vale',
    "Mira holds a Bachelor's Degree in Graphic Design from North Harbour University. She has worked as a Product Designer at companies like Cedar Labs and Harbour Arts.",
    '',
    'Mira Vale studied at North Harbour University.',
  ].join('\n');
  const matchesForReview = scopedReviewCredits(interview, { name, profileUrl: '' }, true, url)
    .map(credit => ({ ...credit, url }));
  const proposition = { kind: 'profile', relation: 'study', text: 'North Harbour University', past: true };
  for (const answer of ['yes', 'no']) {
    const original = {
      status: 'complete', matchesForReview,
      decisions: [{ proposition, answer, question: 'Mira, you ever studied at North Harbour University before ah?' }],
    };
    const session = createSearchSession({ name, consent: true, extendRevealCoverage: true, ask: async () => ({}),
      createDiscovery: (_, { needsRevealCoverage }) => ({
        async start() {
          assert.equal(needsRevealCoverage(original), answer === 'no');
          return original;
        },
      }),
    });
    try {
      session.start();
      const state = await session.waitForInput();
      if (answer === 'yes') {
        assert.equal(state.status, 'complete');
        assert.equal(state.findings.length, 3);
        const qualification = state.findings.find(row => row.category === 'school');
        assert.match(qualification.line, /Bachelor's Degree in Graphic Design/u);
        assert.doesNotMatch(qualification.line, /North Harbour University/u);
        assert.match(qualification.sources[0].passage, /North Harbour University/u);
        assert.equal(qualification.sources[0].url, url);
        assert.equal(qualification.attribution, 'provisional');
        const affiliation = session.reviewEvidence().findings.find(row => row.claim === 'Mira Vale studied at North Harbour University.');
        assert.equal(affiliation.identityQuestionNumber, 1);
        assert.equal(affiliation.line, '');
      } else {
        assert.equal(state.status, 'incomplete');
        assert.equal(state.findings.length, 0);
      }
    } finally { session.end(); }
  }
});

test('a single biography can support two jobs and distinct work done in one of them', async () => {
  const url = 'https://festival.example/speakers/mira-vale';
  const action = 'led and managed the rollout of digital services';
  const bio = [
    '# Mira Vale',
    'Mira is a Product Designer at Cedar Labs.',
    'Prior to that, she was the Director of the Harbour Research Board, where she ' + action + '.',
  ].join('\n\n');
  const matchesForReview = scopedReviewCredits(bio, { name, profileUrl: '' }, true, url)
    .map(credit => ({ ...credit, url }));
  const original = { status: 'complete', matchesForReview };
  const session = createSearchSession({ name, consent: true, extendRevealCoverage: true, ask: async () => ({}),
    createDiscovery: (_, { needsRevealCoverage }) => ({
      async start() {
        assert.equal(needsRevealCoverage(original), false);
        return original;
      },
    }),
  });
  try {
    session.start();
    const state = await session.waitForInput();
    assert.equal(state.status, 'complete');
    assert.deepEqual(state.findings.map(row => row.category).sort(), ['contribution', 'employer', 'employer']);
    const contribution = state.findings.find(row => row.category === 'contribution');
    assert.ok(contribution.line.includes(action));
    assert.ok(contribution.sources[0].passage.includes('where she ' + action));
    assert.equal(contribution.sources[0].url, url);
    assert.equal(contribution.attribution, 'provisional');
  } finally { session.end(); }
});

test('structured university and event records can deliver three sourced facts without model dialogue', async () => {
  const originals = [
    {
      url: 'https://education.example.edu/students/projects/lantern-loop',
      text: ['Lantern Loop | Harbour Graduate School of Education', '# Lantern Loop', 'Project by Mira Vale',
        '## LDT Student(s)', name, 'Class: 2025', 'Areas of interest: Design and Storytelling'].join('\n\n'),
      categories: ['interest', 'project', 'school'],
      line: /class of 2025/u,
    },
    {
      url: 'https://association.example/events/harbour-technology-forum',
      text: ['## Harbour Technology Forum', 'SPEAKERS',
        'Mira Vale Director, Research, Cedar Labs As a Technology leader, Ms Mira Vale leads digital research. She manages several teams. Prior to Cedar Labs, she was Deputy Director of Innovation in Harbour Arts.'].join('\n\n'),
      categories: ['employer', 'employer', 'talk'],
      line: /listed as a speaker/u,
    },
  ];
  for (const { url, text, categories, line } of originals) {
    const matchesForReview = scopedReviewCredits(text, { name, profileUrl: '' }, true, url)
      .map(credit => ({ ...credit, url }));
    const original = { status: 'complete', matchesForReview };
    const session = createSearchSession({ name, consent: true, extendRevealCoverage: true, ask: async () => ({}),
      createDiscovery: (_, { needsRevealCoverage }) => ({
        async start() {
          assert.equal(needsRevealCoverage(original), false);
          return original;
        },
      }),
    });
    try {
      session.start();
      const state = await session.waitForInput();
      assert.equal(state.status, 'complete');
      assert.deepEqual(state.findings.map(row => row.category).sort(), categories);
      assert.ok(state.findings.some(row => line.test(row.line)));
      assert.ok(state.findings.every(row => row.line && row.attribution === 'provisional' &&
        row.sources[0].url === url && row.sources[0].cardClaim === row.claim));
    } finally { session.end(); }
  }
});

test('a negative past-study answer suppresses the matching academic project candidate', async () => {
  const url = 'https://education.example.edu/students/projects/lantern-loop';
  const text = ['Lantern Loop | Harbour Graduate School of Education', '# Lantern Loop', 'Project by Mira Vale',
    '## LDT Student(s)', name, 'Class: 2025', 'Areas of interest: Design and Storytelling'].join('\n\n');
  const matchesForReview = scopedReviewCredits(text, { name, profileUrl: '' }, true, url)
    .map(credit => ({ ...credit, url }));
  const proposition = { kind: 'profile', relation: 'study', text: 'Harbour Graduate School of Education', past: true };
  const original = { status: 'complete', matchesForReview,
    decisions: [{ proposition, question: 'Mira, you ever studied at Harbour Graduate School of Education before ah?', answer: 'no' }] };
  const session = createSearchSession({ name, consent: true, extendRevealCoverage: true, ask: async () => ({}),
    createDiscovery: () => ({ async start() { return original; } }),
  });
  try {
    session.start();
    const state = await session.waitForInput();
    assert.equal(state.status, 'incomplete');
    assert.equal(state.findings.length, 0);
    assert.equal(session.reviewEvidence().filteredOut.length, 3);
  } finally { session.end(); }
});
