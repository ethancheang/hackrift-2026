import assert from 'node:assert/strict';
import test from 'node:test';
import { createGuidedDiscovery } from './guided.mjs';
import { selectFindings, collectCandidates, followUpQuestion, rankCandidates } from './evidence-ranking.mjs';
import { fictionalSource, createSearchSession } from './workflow.mjs';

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

test('two open encounters disambiguate fictional namesakes and link each reveal to its original', async () => {
  const play = demo();
  assert.equal((await start(play)).prompt.number, 1);
  const second = await reply(play, 'I went to Harbour Showcase.');
  assert.equal(second.prompt.number, 2);
  assert.doesNotMatch(second.prompt.question, /Lantern|Atlas/u);
  assert.deepEqual(second.findings, []);
  const { findings, status, prompt } = await reply(play, 'It was called Lantern Loop.');
  assert.equal(status, 'complete');
  assert.equal(prompt, null);
  assert.equal(new Set(findings.map(r => r.id)).size, 3);
  for (const reveal of findings) {
    assert.equal(reveal.attribution, 'direct');
    assert.match(reveal.line, /Mira Vale/u);
    assert.match(reveal.claim, /Lantern Loop/u);
    assert.equal(reveal.sources[0].url, 'fixture:lantern-programme');
    assert.ok(fictionalSource('lantern-programme').passage.includes(reveal.sources[0].passage));
  }
  assert.equal(fictionalSource('__proto__'), null);
});

test('a distinctive first clue needs one encounter and takes the corresponding profile', async () => {
  const play = demo();
  await start(play);
  const state = await reply(play, 'Paper Atlas');
  assert.equal(state.status, 'complete');
  assert.deepEqual(state.findings.map(r => r.sources[0].url), ['fixture:atlas-programme']);
  assert.equal(state.findings[0].attribution, 'direct');
});

test('an unresolved namesake tie continues with an explicitly provisional, single-profile source', async () => {
  const play = demo();
  await start(play);
  await reply(play, event);
  const state = await reply(play, '');
  assert.equal(state.status, 'complete');
  assert.ok(state.findings.length);
  for (const reveal of state.findings) {
    assert.equal(reveal.attribution, 'provisional');
    assert.match(reveal.line, /source that mentions Mira Vale/u);
    assert.doesNotMatch(reveal.line, /\byou(?:r)?\b/iu);
  }
  assert.equal(new Set(state.findings.flatMap(r => r.sources.map(s => s.url))).size, 1);
});

test('skip or a private clue yields no invented revelation', async () => {
  for (const text of ['', 'My phone number is 12345678']) {
    const play = demo();
    await start(play);
    const state = await reply(play, text);
    assert.equal(state.status, 'complete');
    assert.deepEqual(state.findings, []);
    assert.ok(!JSON.stringify(state).includes('12345678'));
  }
});

test('skipping a live-style prompt with collected originals withholds all namesake material', async () => {
  const done = Promise.withResolvers();
  const play = createSearchSession({ name, consent: true, createDiscovery: (_identity, { onQuestion }) => ({
    start() {
      onQuestion({ kind: 'identity', promptId: 'first' });
      return done.promise;
    },
    answer(_id, choice) {
      assert.equal(choice, 'skip');
      done.resolve({ status: 'complete', matchesForReview: [
        { url: publicUrl(1), passage: name + ' performed at the Harbour Showcase.' },
      ] });
      return true;
    },
  }) });
  await start(play);
  assert.deepEqual((await reply(play, '')).findings, []);
});

test('a dismissed candidate stays suppressed and a fresh playthrough has independent prompts', async () => {
  const play = demo();
  const other = demo();
  const first = await start(play);
  await start(other);
  assert.equal(other.answer(first.prompt.id, project), false);
  const { findings } = await reply(play, project);
  assert.equal(play.dismiss('missing'), false);
  assert.equal(play.dismiss(findings[0].id), true);
  assert.deepEqual(play.snapshot().findings, []);
  assert.equal(play.dismiss(findings[0].id), false);
  play.start();
  assert.equal(play.snapshot().dismissed, true);
  assert.equal((await reply(other, project)).findings.length, 3);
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
  assert.ok(followUpQuestion(before, name, event, 'event'));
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

test('the live workflow adapts the real guided provider, ranker, and grounding callbacks', async () => {
  const source = publicUrl(1);
  const claim = name + ' built Lantern Loop for the Harbour Showcase.';
  let reads = 0;
  const play = createSearchSession({ name, consent: true, createDiscovery: (identity, options) =>
    createGuidedDiscovery(identity, { ...options,
      search: async () => [{ url: source, title: name + ' exhibition programme' }],
      read: async () => { reads++; return claim; },
      ask: async (_instruction, data) => {
        if (data.publicTopics) return { topic: 'event', question: 'What public event did you attend recently?' };
        if (data.pages) return { selections: [{ page: 0, excerpt: 0, category: 'project' }] };
        if (data.findings) return { supportedIds: data.findings.map(f => f.id) };
        return { clue: project };
      },
    }),
  });
  const first = await start(play);
  assert.equal(first.prompt.number, 1);
  assert.equal(first.prompt.origin, 'model');
  assert.match(first.prompt.question, /public event/u);
  assert.equal(reads, 0);
  const state = await reply(play, event);
  assert.equal(state.status, 'complete');
  assert.equal(reads, 1);
  assert.equal(state.findings[0].attribution, 'direct');
  assert.equal(state.findings[0].category, 'project');
  assert.deepEqual(state.findings[0].sources, [{ url: source, source: 'festival.example', passage: claim }]);
});

test('a second live question uses model wording without disclosing possible answers', async () => {
  let calls = 0;
  const ask = async (_instruction, input) => {
    calls++;
    assert.equal(input.turn, 2);
    assert.doesNotMatch(JSON.stringify(input), /Harbour|Lantern|Atlas|Mira/u);
    return { question: 'Which project did you work on there?' };
  };
  const done = Promise.withResolvers();
  const search = createSearchSession({ name, mode: 'live', consent: true, ask,
    createDiscovery: (_identity, { onQuestion }) => ({
      start() {
        onQuestion({ kind: 'identity', promptId: 'first', origin: 'model', question: 'Which event did you attend?' }, { topic: 'event' });
        return done.promise;
      },
      answer() {
        done.resolve({ status: 'complete', findings: [
          finding(name + ' built Lantern Loop for the Harbour Showcase.', publicUrl(1)),
          finding(name + ' built Paper Atlas for the Harbour Showcase.', publicUrl(2)),
        ] });
        return true;
      },
    }),
  });
  search.start();
  const first = await search.waitForInput();
  assert.equal(search.answer(first.prompt.id, event), true);
  const second = await search.waitForInput();
  assert.equal(first.sessionId, second.sessionId);
  assert.match(second.prompt.question, /Which project did you work on there/u);
  assert.equal(second.prompt.origin, 'model');
  assert.equal(search.answer(second.prompt.id, 'Paper Atlas'), true);
  const final = await search.waitForInput();
  assert.equal(final.findings.length, 1);
  assert.equal(final.findings[0].attribution, 'direct');
  assert.equal(calls, 1);
});

test('a live self-search requires explicit consent and a valid exact-phrase name', () => {
  assert.throws(() => createSearchSession({ mode: 'live', name }), /Consent/u);
  for (const badName of ['""', 'someone" else', 'line\nbreak', 'a'.repeat(121)]) {
    assert.throws(() => createSearchSession({ mode: 'live', name: badName, consent: true }), /name/u);
  }
});
