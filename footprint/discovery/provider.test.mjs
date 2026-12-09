import test from 'node:test';
import assert from 'node:assert/strict';
import { attributedPassages, createFixedProvider } from './provider.mjs';
import { createLiveDiscovery } from './session.mjs';

const identity = { name: 'Demo Speaker', profileUrl: 'https://sg.linkedin.com/in/demo-speaker/' };
const credit = '[Demo Speaker](https://www.linkedin.com/in/demo-speaker) built the River Robot project.';
const start = { sessionId: 'demo', submitted: identity, binding: { ...identity, sessionId: 'demo' }, optIn: true };

const selectEvidence = async (_instruction, data) => data.pages
  ? { selections: [{ page: 0, excerpt: 0, category: 'project' }] }
  : { supportedIds: data.findings.map(f => f.id) };

test('stops before opening an ambiguous original, and checks the named credit after confirmation', async () => {
  const page = 'https://example.org/exhibition';
  const namedCredit = 'Demo Speaker built the River Robot project.';
  for (const answer of ['yes', 'skip', 'no']) {
    const reads = [];
    const provider = createFixedProvider({
      search: async () => [{ url: page, title: 'Demo Speaker at the exhibition', text: namedCredit }],
      read: async url => { reads.push(url); return namedCredit + ' Someone Else authored a book.'; },
      ask: selectEvidence,
    });
    const session = createLiveDiscovery(provider);
    const done = session.start(start);
    await new Promise(resolve => setImmediate(resolve));
    const prompt = session.snapshot().pendingClarification;
    assert.ok(prompt?.question.includes('example.org'));
    assert.equal(prompt.url, page);
    assert.deepEqual(reads, []);
    assert.deepEqual(session.snapshot().findings, []);
    assert.equal(session.answer(prompt.promptId, answer), true);
    const result = await done;
    assert.deepEqual(reads, answer === 'yes' ? [page] : []);
    assert.deepEqual(result.findings.map(f => f.claim), answer === 'yes' ? [namedCredit] : []);
    assert.deepEqual(result.candidates, [{ url: page, status: answer === 'yes' ? 'verified' : 'unresolved' }]);
  }
});

test('a different linked profile or a mismatching original cannot be confirmed as the volunteer', async () => {
  const wrong = credit.replace('/demo-speaker', '/somebody-else');
  let requests = 0;
  const run = createFixedProvider({
    search: async () => [
      { url: 'https://example.org/other', title: identity.name, text: wrong },
      { url: 'https://example.org/mismatch', title: identity.name, text: 'Demo Speaker created an art project.' },
    ],
    read: async () => { requests++; return wrong + ' Other Person created an art project.'; },
    ask: () => { throw new Error('Unexpected inference'); },
  });
  const findings = [];
  await run(identity, { signal: new AbortController().signal, clarify: async () => 'yes', onFinding: f => findings.push(f) });
  assert.equal(requests, 1);
  assert.deepEqual(findings, []);
});

test('confirms a signed first-person project account and keeps other authors out of the evidence', async () => {
  const url = 'https://example.org/project-notes';
  const original = 'By Demo Speaker\n\nI built the River Robot project.\n\nBy Another Speaker\nI built a paper boat project.';
  const ask = async (instruction, data) => {
    if (data.pages) assert.deepEqual(data.pages[0].excerpts, ['I built the River Robot project.']);
    return selectEvidence(instruction, data);
  };
  for (const choice of ['yes', 'skip']) {
    const found = [];
    const provider = createFixedProvider({ search: async () => [{ url }], read: async () => original, ask });
    await provider(identity, { signal: new AbortController().signal, clarify: async () => choice,
      onFinding: finding => found.push(finding) });
    assert.equal(found.length, choice === 'yes' ? 1 : 0);
    if (found.length) assert.equal(found[0].sources[0].passage, 'By Demo Speaker\n\nI built the River Robot project.');
  }
});

test('a combined claim requires both newly retrieved originals and the verified credit linking them', async () => {
  const author = 'https://example.org/programme';
  const project = 'https://example.org/river-robot';
  const authorText = `[Demo Speaker](${identity.profileUrl}) built [River Robot](${project}).`;
  const projectText = 'River Robot won the student showcase award.';
  const claim = 'Demo Speaker built River Robot. ' + projectText;
  const run = async (phases, bodies = {}, rejectCombined = false) => {
    const findings = [], evidence = new Map();
    for (const urls of phases) {
      const provider = createFixedProvider({ evidence, search: async () => urls.map(url => ({ url })),
        read: async url => ({ [author]: authorText, [project]: projectText, ...bodies })[url],
        ask: (instruction, data) => rejectCombined && data.findings?.some(f => f.sources.length === 2)
          ? { supportedIds: [] } : selectEvidence(instruction, data) });
      await provider(identity, { signal: new AbortController().signal, onFinding: finding => findings.push(finding) });
    }
    return findings.filter(f => f.claim === claim);
  };
  for (const phases of [[[author, project]], [[project, author]], [[author], [project]], [[project], [author]]]) {
    const combined = await run(phases);
    assert.equal(combined.length, 1);
    assert.deepEqual(combined[0].sources.map(s => s.url), [author, project]);
    assert.equal(combined[0].sources[1].passage, projectText);
  }
  assert.deepEqual(await run([[author]]), []);
  assert.deepEqual(await run([[project]]), []);
  assert.deepEqual(await run([[author, project]], { [author]: authorText.replace(project, project + '-different') }), []);
  assert.deepEqual(await run([[author, project]], { [project]: 'Someone Else won the student showcase award.' }), []);
  assert.deepEqual(await run([[author, project]], {}, true), []);
});

test('requires an explicit credit to the confirmed profile even on a multi-speaker page', () => {
  assert.deepEqual(attributedPassages(credit + ' Other Person built a kite.', identity),
    ['Demo Speaker built the River Robot project.']);
  for (const wrong of [credit.replace('/demo-speaker', '/namesake'),
    credit.replace('Demo Speaker]', 'Someone Else]'), credit.replace(' built', ' introduced someone who built'),
    'The programme denies that ' + credit,
    credit.replace('River Robot', 'River Robot '.repeat(35))]) {
    assert.deepEqual(attributedPassages(wrong, identity), []);
  }
});

test('runs one fixed search, checks original evidence with the model, and retains it on a later fetch failure', async () => {
  const page = 'https://example.org/exhibition';
  const queries = [], reads = [], inferences = [];
  const search = async query => {
    queries.push(query);
    return [identity.profileUrl, page, page, 'https://example.org/offline'].map(url => ({ url }));
  };
  const read = async url => {
    reads.push(url);
    if (url !== page) throw Error('offline');
    return credit;
  };
  const ask = async (_instruction, data, { signal }) => {
    assert.equal(signal.aborted, false);
    inferences.push(data);
    if (data.pages) return '{"selections":[{"page":0,"excerpt":0,"category":"project"}]}';
    return JSON.stringify({ supportedIds: data.findings.map(f => f.id) });
  };
  const session = createLiveDiscovery(createFixedProvider({ search, read, ask }));
  const result = await session.start(start);
  assert.equal(result.searchState, 'incomplete');
  assert.equal(queries.length, 1);
  assert.ok(queries[0].includes(identity.profileUrl));
  assert.deepEqual(reads, [page, 'https://example.org/offline']);
  assert.equal(inferences.length, 2);
  assert.equal(result.findings.length, 1);
  assert.equal(result.findings[0].origin, 'live');
  assert.equal(result.findings[0].sources[0].url, page);
});
