import assert from 'node:assert/strict';
import test from 'node:test';
import { createGuidedDiscovery } from './guided.mjs';

test('guided discovery keeps searching when the model returns no usable title for a personal anecdote', async () => {
  const queries = [];
  const run = createGuidedDiscovery(identity, {
    search: async query => { queries.push(query); return queries.length === 1 ? [{ url: first }] : []; },
    read: async () => credit('River Robot'),
    ask: async (_instruction, data) => Array.isArray(data) ? '{}' : data.pages
      ? { selections: [{ page: 0, excerpt: 0, category: 'project' }] }
      : { supportedIds: data.findings.map(f => f.id) },
  });
  const guided = await run.start();
  assert.equal(guided.findings.length, 1);
  assert.equal(guided.status, 'complete');
  assert.equal(queries.length, 5);
});

const identity = { name: 'Demo Speaker', profileUrl: 'https://www.linkedin.com/in/demo-speaker' };
const first = 'https://example.org/exhibition';
const second = 'https://example.org/conference';
const credit = work => `[Demo Speaker](${identity.profileUrl}) built the ${work} project.`;

function trial(overrides = {}) {
  const queries = [], reads = [];
  let clock = 0;
  const review = createGuidedDiscovery(identity, {
    now: () => clock,
    search: async query => {
      clock += 7;
      queries.push(query);
      const urls = queries.length === 1 ? [first] : queries.length === 5 ? [first, second] : [];
      return urls.map(url => ({ url }));
    },
    read: async url => {
      clock += 4;
      reads.push(url);
      return credit(url === first ? 'River Robot' : 'Harbour Observatory');
    },
    ask: async (_instruction, data) => {
      clock += 3;
      if (Array.isArray(data)) return '{"clue":"River Robot"}';
      if (data.pages) return '{"selections":[{"page":0,"excerpt":0,"category":"project"}]}';
      return JSON.stringify({ supportedIds: data.findings.map(f => f.id) });
    },
    ...overrides,
  });
  return { review, queries, reads };
}

test('guided search starts once, reuses originals, and preserves timing and source evidence', async () => {
  const { review, queries, reads } = trial();
  const start = review.start();
  assert.equal(review.snapshot().status, 'pending');
  const result = await review.start();
  assert.deepEqual(await start, review.snapshot());
  assert.equal(result.status, 'complete');
  assert.equal(queries.length, 5);
  assert.ok(queries.every(query => query.includes('"' + identity.name + '"')));
  assert.ok(queries[4].includes('"River Robot"'));
  assert.deepEqual(reads, [first, second]);
  assert.deepEqual(result.queries, queries);
  assert.equal(result.requests, 5);
  assert.equal(result.pageReads, 2);
  assert.equal(result.inferenceCalls, 5);
  assert.deepEqual(result.findings.map(f => f.sources[0].url), [first, second]);
  assert.ok(result.firstVerifiedMs > 0 && result.elapsedMs > result.firstVerifiedMs);
  assert.equal(result.duplicates, 1);
});

test('an interrupted follow-up retains earlier evidence and rejects late findings', async () => {
  const requested = Promise.withResolvers(), release = Promise.withResolvers();
  const { review } = trial({
    search: async query => {
      if (!query.includes('"River Robot"')) return [{ url: first }];
      requested.resolve();
      return release.promise;
    },
  });
  const completion = review.start();
  await requested.promise;
  const before = review.snapshot();
  assert.equal(before.status, 'pending');
  assert.equal(before.findings.length, 1);
  const interrupted = review.interrupt();
  assert.equal(interrupted.status, 'incomplete');
  assert.equal(interrupted.reason, 'interrupted');
  assert.deepEqual(await completion, interrupted);
  release.resolve([{ url: second }]);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(review.snapshot(), interrupted);
});

test('an empty completed run makes no model calls and has no first verified time', async () => {
  const { review } = trial({ search: async () => [] });
  const guided = await review.start();
  assert.equal(guided.status, 'complete');
  assert.equal(guided.firstVerifiedMs, null);
  assert.equal(guided.requests, 5);
  assert.equal(guided.inferenceCalls, 0);
  assert.match(guided.note, /independent/);
});

test('an ungrounded title never enters a query and a failed planner preserves earlier evidence', async () => {
  for (const [plannerResult, expected] of [['{"clue":"Unmentioned title"}', 'complete'], ['broken JSON', 'incomplete']]) {
    const { review, queries } = trial({
      ask: async (_instruction, data) => {
        if (Array.isArray(data)) return plannerResult;
        if (data.pages) return '{"selections":[{"page":0,"excerpt":0,"category":"project"}]}';
        return JSON.stringify({ supportedIds: data.findings.map(f => f.id) });
      },
    });
    const guided = await review.start();
    assert.ok(queries.every(query => !query.includes('Unmentioned title')));
    assert.equal(guided.status, expected);
    assert.equal(guided.findings[0].sources[0].url, first);
  }
});

test('a repeated source with a tracking parameter is counted once without another read or verification', async () => {
  let queryCount = 0;
  const { review, reads } = trial({
    search: async () => [{ url: ++queryCount === 1 ? first : first + '?utm_source=follow-up#credit' }],
  });
  const guided = await review.start();
  assert.deepEqual(reads, [first]);
  assert.equal(guided.candidates.filter(c => c.status === 'verified').length, 1);
  assert.equal(guided.duplicates, 4);
  assert.equal(guided.findings.length, 1);
});

test('the shared prompt withholds unresolved matches until the correct trial answers', async () => {
  for (const choice of ['yes', 'skip']) {
    let queryCount = 0;
    const { review, reads } = trial({
      search: async () => ++queryCount === 1 ? [{ url: first, title: 'Demo Speaker at the exhibition' }] : [],
      read: async url => { reads.push(url); return 'Demo Speaker built the River Robot project.'; },
    });
    const completion = review.start();
    await new Promise(resolve => setImmediate(resolve));
    const { pendingClarification, findings } = review.snapshot();
    assert.ok(pendingClarification?.question);
    assert.equal(findings.length, 0);
    assert.deepEqual(reads, []);
    assert.equal(review.answer('stale', choice), false);
    assert.equal(review.answer(pendingClarification.promptId, choice), true);
    assert.equal(review.answer(pendingClarification.promptId, choice), false);
    const guided = await completion;
    const pending = guided.pendingClarification;
    assert.equal(pending, null);
    assert.equal(guided.status, 'complete');
    assert.equal(guided.unresolved, choice === 'skip' ? 1 : 0);
    assert.equal(guided.findings.length, choice === 'yes' ? 1 : 0);
    assert.equal(guided.requests, 5);
  }
});

test('a project credit and its linked follow-up source support a joint claim', async () => {
  const { review } = trial({
    read: async url => url === first
      ? `[Demo Speaker](${identity.profileUrl}) built [River Robot](${second}).`
      : 'River Robot won the student showcase award with Demo Speaker.',
  });
  const guided = await review.start();
  const combined = guided.findings.find(f => f.id.startsWith('combined-'));
  assert.match(combined.claim, /won the student showcase award/);
  assert.deepEqual(combined.sources.map(s => s.url), [first, second]);
  assert.ok(combined.sources.every(s => s.passage));
  assert.equal(guided.pageReads, 2);
});

test('the planner cannot send a URL from original Markdown as its verbatim project clue', async () => {
  const { review, queries } = trial({
    ask: async (_instruction, data) => {
      if (Array.isArray(data)) return JSON.stringify({ clue: identity.profileUrl });
      if (data.pages) return '{"selections":[{"page":0,"excerpt":0,"category":"project"}]}';
      return JSON.stringify({ supportedIds: data.findings.map(f => f.id) });
    },
  });
  const guided = await review.start();
  assert.equal(guided.status, 'complete');
  assert.ok(queries.slice(1).every(query => !query.includes(identity.profileUrl)));
});

test('interruption retains returned URLs and distinguishes unchecked pages from verified sources', async () => {
  const waiting = Promise.withResolvers(), release = Promise.withResolvers();
  const { review } = trial({
    search: async () => [{ url: first }, { url: second }],
    read: async url => {
      if (url === first) return credit('River Robot');
      waiting.resolve();
      return release.promise;
    },
  });
  const completion = review.start();
  await waiting.promise;
  const statusOf = (state, url) => state.candidates.find(c => c.url === url && c.status !== 'duplicate').status;
  assert.equal(statusOf(review.snapshot(), first), 'verified');
  assert.equal(statusOf(review.snapshot(), second), 'pending');
  review.interrupt();
  const interrupted = await completion;
  assert.equal(statusOf(interrupted, first), 'verified');
  assert.equal(statusOf(interrupted, second), 'unassessed');
  release.resolve('');
});

test('broad search shares four distinct source searches and spends its read budget across publishers', async () => {
  const calls = [], opened = [];
  const { review } = trial({
    search: async (query, options) => {
      const index = calls.length;
      calls.push({ query, options });
      return Array.from({ length: 8 }, (_, i) => ({
        url: i === 0 ? first : i < 4 ? `https://common.example/${index}-${i}` : `https://site${index}-${i}.example/item`,
      }));
    },
    read: async url => { opened.push(url); return credit('River Robot'); },
  });
  const guided = await review.start();
  assert.equal(guided.status, 'complete');
  assert.equal(guided.requests, 5);
  assert.equal(guided.pageReads, 16);
  assert.equal(new Set(opened).size, 16);
  assert.ok(calls.every(({ query, options }) => query.includes('"' + identity.name + '"') && options.numResults === 8 && options.objective));
  assert.deepEqual(calls.map(({ query }) => query.includes(identity.profileUrl)), [true, false, false, false, false]);
  assert.match(calls[4].query, /"River Robot"/);
  assert.equal(new Set(calls.slice(0, 4).map(c => c.query)).size, 4);
  assert.ok(calls.slice(0, 4).some(c => /older|archive/i.test(c.query) && /mistake|regret/i.test(c.options.objective)));
  assert.ok(guided.publishersRead >= 12);
  assert.equal(guided.candidates.length, 40);
  assert.ok(guided.candidates.some(c => c.status === 'deferred' && c.reason));
  assert.ok(guided.duplicates >= 3);
  assert.equal(guided.searches.length, 5);
  assert.ok(guided.searches.every(s => s.status === 'complete' && s.returned === 8 && s.elapsedMs >= 0));
});

test('broad search keeps successful evidence and reports any missing search as incomplete', async () => {
  let count = 0;
  const { review } = trial({ search: async () => {
    count++;
    if (count === 2) throw Error('secret diagnostic');
    return [{ url: count === 5 ? second : first }];
  } });
  const guided = await review.start();
  assert.equal(guided.status, 'incomplete');
  assert.deepEqual(guided.findings.map(f => f.sources[0].url), [first, second]);
  assert.equal(guided.searches.filter(s => s.status === 'failed').length, 1);
  assert.ok(!JSON.stringify(guided).includes('secret diagnostic'));
});

test('a broad search with no verified clue uses one independent follow-up without inserting a speculative clue', async () => {
  const calls = [];
  const { review } = trial({ search: async query => {
    calls.push(query);
    return calls.length === 5 ? [{ url: second }] : [];
  } });
  const guided = await review.start();
  assert.equal(guided.findings.length, 1);
  assert.equal(guided.searches.length, 5);
  assert.equal(new Set(calls).size, 5);
  assert.ok(calls[4].includes('"' + identity.name + '"'));
  assert.ok(!calls[4].includes(identity.profileUrl));
  assert.match(calls[4], /first-person|transcript|retrospective/i);
  assert.match(guided.note, /independent/i);
});

test('a sensitive candidate URL never reaches a clarification or the saved activity trace', async () => {
  const privateValue = 'fixtureprivate01234';
  const { review, reads } = trial({ search: async () => [
    { url: 'https://example.org/archive?access_token=' + privateValue },
    { url: 'https://example.org/story?email=' + privateValue + '%40example.org' },
  ] });
  const result = await review.start();
  assert.deepEqual(reads, []);
  assert.ok(!JSON.stringify(result).includes(privateValue));
  assert.ok(result.candidates.every(c => c.status === 'excluded'));
});

test('an unavailable original leaves other broad evidence usable for a guided search', async () => {
  let count = 0;
  const { review } = trial({ search: async () => {
    const i = ++count;
    return i === 1 ? [{ url: first }, { url: 'https://offline.example/post' }] : i === 5 ? [{ url: second }] : [];
  }, read: async url => {
    if (url.includes('offline.example')) throw Error('private upstream text');
    return credit(url === first ? 'River Robot' : 'Harbour Observatory');
  } });
  const guided = await review.start();
  assert.equal(guided.status, 'incomplete');
  assert.deepEqual(guided.findings.map(f => f.sources[0].url), [first, second]);
  assert.equal(guided.requests, 5);
  assert.match(guided.note, /original/i);
  assert.ok(!JSON.stringify(guided).includes('private upstream text'));
});

test('interrupting a broad search retains returned candidates, freezes query timing, and admits no late hits', async () => {
  let time = 10, count = 0;
  const gate = Promise.withResolvers();
  const { review } = trial({ now: () => time, search: async () =>
    ++count === 1 ? [{ url: first }] : gate.promise });
  const completion = review.start();
  await new Promise(resolve => setImmediate(resolve));
  time = 60;
  const interrupted = review.interrupt();
  assert.equal(interrupted.searches.filter(s => s.status === 'interrupted' && s.elapsedMs === 50).length, 3);
  assert.deepEqual(interrupted.candidates.map(c => c.status), ['unassessed']);
  time = 100;
  gate.resolve([{ url: second }]);
  assert.deepEqual(await completion, interrupted);
});

test('each initial search contributes to the final coverage status', async () => {
  for (const failure of [false, true]) {
    let requests = 0;
    const guided = createGuidedDiscovery(identity, { search: async () => {
      if (++requests === 2 && failure) throw Error('offline');
      return [];
    } });
    assert.equal(guided.snapshot().status, 'pending');
    const result = await guided.start();
    assert.equal(requests, 5);
    assert.equal(result.status, failure ? 'incomplete' : 'complete');
  }
});

test('every live name-only query sends the complete quoted name, including the public clue follow-up', async () => {
  const name = 'Amélie Rose O’Dean-Smith';
  const queries = [];
  const trial = createGuidedDiscovery({ name, profileUrl: '' }, {
    identityMode: 'name-only',
    search: async query => { queries.push(query); return []; },
    ask: async () => ({ question: 'Which public activity could help identify your work?' }),
  });
  const completion = trial.start();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(queries.length, 4);
  assert.ok(trial.answer(trial.snapshot().pendingClarification.promptId, 'context', 'Paper Boat Club'));
  const guided = await completion;
  assert.equal(guided.status, 'complete');
  assert.equal(queries.length, 5);
  assert.ok(queries.every(query => query.startsWith('"Amélie Rose O’Dean-Smith" ')));
  assert.ok(queries[4].includes('"Paper Boat Club"'));
});

test('an initial search outage allows one clue-led recovery after a usable answer and records partial coverage', async () => {
  for (const [choice, answer, outcome] of [['context', 'River Robot', 'answered'], ['skip', '', 'skipped'], ['context', 'None', 'inconclusive']]) {
    const queries = [], reads = [];
    const trial = createGuidedDiscovery({ name: identity.name, profileUrl: '' }, {
      identityMode: 'name-only',
      search: async query => {
        queries.push(query);
        if (queries.length <= 4) throw Error('Search temporarily unavailable');
        return [{ url: first, title: 'Demo Speaker published River Robot' }];
      },
      read: async url => { reads.push(url); return 'Demo Speaker built the River Robot project.'; },
      ask: async (_instruction, data) => data.pages ? { selections: [{ page: 0, excerpt: 0, category: 'project' }] }
        : { supportedIds: data.findings.map(finding => finding.id) },
    });
    const done = trial.start();
    await new Promise(resolve => setImmediate(resolve));
    const prompt = trial.snapshot().pendingClarification;
    assert.equal(prompt.mode, 'fallback');
    assert.ok(trial.answer(prompt.promptId, choice, answer));
    const guided = await done;
    const { identityQuestion, pendingClarification } = guided;
    assert.equal(identityQuestion.outcome, outcome);
    assert.equal(pendingClarification, null);
    assert.equal(guided.status, 'incomplete');
    assert.equal(guided.searches.filter(s => s.status === 'failed').length, 4);
    if (outcome === 'answered') {
      assert.equal(queries.length, 5);
      assert.ok(queries.at(-1).includes('"River Robot"'));
      assert.deepEqual(reads, [first]);
      assert.equal(guided.findings.length, 1);
    } else {
      assert.equal(queries.length, 4);
      assert.deepEqual(reads, []);
      assert.match(guided.note, outcome === 'skipped' ? /skipped/ : /did not identify/);
    }
  }
});

test('exact-name previews get the first read slots and survive weaker duplicate hits', async () => {
  let calls = 0;
  const reads = [];
  const sharedUrl = 'https://publication.example/shared';
  const namedUrl = 'https://publication.example/named';
  const trial = createGuidedDiscovery({ name: identity.name, profileUrl: '' }, {
    identityMode: 'name-only',
    search: async () => {
      const lane = ++calls;
      if (lane === 5) return [];
      const hits = Array.from({ length: 8 }, (_, i) => ({ url: `https://site${lane}-${i}.example/feature`, title: 'Chess Festival' }));
      if (lane === 1) hits[0].url = sharedUrl;
      if (lane === 4) {
        hits[6] = { url: sharedUrl, title: 'Interview with Demo Speaker' };
        hits[7] = { url: namedUrl, title: 'Interview', text: 'Demo Speaker took part.' };
      }
      return hits;
    },
    read: async url => { reads.push(url); return 'Unrelated original'; },
    ask: async (_instruction, data) => {
      assert.deepEqual(data, { publicTopics: { interview: 2 }, previewCount: 2 });
      return { topic: 'interview' };
    },
  });
  const completion = trial.start();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(trial.snapshot().pendingClarification.mode, 'tailored');
  assert.ok(trial.answer(trial.snapshot().pendingClarification.promptId, 'context', 'Paper Boat Club'));
  const guided = await completion;
  assert.equal(guided.status, 'complete');
  assert.equal(reads.length, 12);
  assert.deepEqual(reads.slice(0, 2), [sharedUrl, namedUrl]);
  assert.equal(new Set(reads).size, reads.length);
  assert.equal(guided.findings.length, 0);
});

test('name-only guided discovery asks one model question after searching and matches the answer against each original', async () => {
  let requests = 0, questions = 0;
  const reads = [];
  const trial = createGuidedDiscovery({ name: identity.name, profileUrl: '' }, { identityMode: 'name-only',
    search: async () => ++requests === 1 ? [
      { url: first, title: 'Software project, Bad Namesake private@email.example', text: 'Demo Speaker wrote the report.' },
      { url: second, title: 'Demo', text: 'Speaker at a festival' },
    ] : [],
    read: async url => {
      reads.push(url);
      return url === first ? 'Demo Speaker built the River Robot project.' : 'Demo Speaker built the Mountain Robot project.';
    },
    ask: async (_instruction, data) => {
      if (data.publicTopics) {
        questions++;
        assert.equal(requests, 4);
        assert.equal(data.publicTopics.project, 1);
        assert.equal(data.publicTopics.event, undefined);
        assert.ok(!JSON.stringify(data).includes('Namesake'));
        assert.ok(!JSON.stringify(data).includes('private@'));
        return '{"topic":"project"}';
      }
      if (Array.isArray(data)) return '{"clue":"River Robot"}';
      return data.pages ? '{"selections":[{"page":0,"excerpt":0,"category":"project"}]}' :
        JSON.stringify({ supportedIds: data.findings.map(f => f.id) });
    },
  });
  const completion = trial.start();
  await new Promise(resolve => setImmediate(resolve));
  const prompt = trial.snapshot().pendingClarification;
  assert.equal(prompt.kind, 'identity');
  assert.equal(prompt.mode, 'tailored');
  assert.match(prompt.question, /^Which public project,/);
  assert.deepEqual(reads, []);
  assert.equal(trial.answer('expired', 'context', 'River Robot'), false);
  assert.ok(trial.answer(prompt.promptId, 'context', 'River Robot'));
  assert.equal(trial.answer(prompt.promptId, 'context', 'Mountain Robot'), false);
  const result = await completion;
  assert.equal(questions, 1);
  assert.equal(requests, 5);
  assert.equal(result.findings.length, 1);
  assert.equal(result.findings[0].claim, 'Demo Speaker built the River Robot project.');
  assert.equal(result.findings[0].sources[0].url, first);
});

test('a missing topic or failed model offers one fallback; skipping never attributes a page', async () => {
  for (const hasTopic of [false, true]) {
    let questions = 0, reads = 0;
    const trial = createGuidedDiscovery({ name: identity.name, profileUrl: '' }, { identityMode: 'name-only',
      search: async () => hasTopic ? [{ url: first, title: 'Demo Speaker at the writing club' }] : [],
      read: async () => { reads++; return ''; },
      ask: async () => {
        questions++;
        throw Error('provider unavailable');
      },
    });
    const done = trial.start();
    await new Promise(resolve => setImmediate(resolve));
    const prompt = trial.snapshot().pendingClarification;
    assert.equal(prompt.mode, 'fallback');
    assert.ok(trial.answer(prompt.promptId, 'skip'));
    const guided = await done;
    const { identityQuestion } = guided;
    assert.deepEqual(identityQuestion, { mode: 'fallback', reason: hasTopic ? 'model-unavailable' : 'no-topic-evidence', outcome: 'skipped' });
    assert.equal(questions, hasTopic ? 1 : 0);
    assert.equal(reads, 0);
    assert.equal(guided.findings.length, 0);
    assert.equal(guided.status, 'complete');
    assert.equal(trial.rankingClue, '');
  }
});

test('a partial preview gives a generic question and its original can still supply exact-name evidence', async () => {
  let calls = 0;
  const trial = createGuidedDiscovery({ name: identity.name, profileUrl: '' }, {
    identityMode: 'name-only',
    search: async () => ++calls === 1 ? [{ url: first, title: 'Chess Festival | Demo', text: 'Speaker interview' }] : [],
    read: async () => 'Demo Speaker built the River Robot project.',
    ask: async (_instruction, data) => {
      if (Array.isArray(data)) return { clue: 'River Robot' };
      if (data.pages) return { selections: [{ page: 0, excerpt: 0, category: 'project' }] };
      return { supportedIds: data.findings.map(f => f.id) };
    },
  });
  const completion = trial.start();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(trial.snapshot().identityQuestion.reason, 'no-topic-evidence');
  assert.ok(trial.answer(trial.snapshot().pendingClarification.promptId, 'context', 'I worked on the River Robot project.'));
  const guided = await completion;
  assert.equal(guided.status, 'complete');
  assert.equal(trial.rankingClue, 'River Robot');
  assert.ok(guided.queries.every(query => !query.includes('River Robot')));
  assert.deepEqual(guided.findings.map(f => f.claim), ['Demo Speaker built the River Robot project.']);
});

test('a fallback answer containing a birth year is never used as a public activity clue', async () => {
  const queries = [];
  const trial = createGuidedDiscovery({ name: identity.name, profileUrl: '' }, {
    identityMode: 'name-only', search: async query => {
      queries.push(query);
      return [{ url: first, title: 'Demo Speaker wrote a project report.' }];
    },
    ask: async () => { throw Error('Unavailable'); },
    read: async () => assert.fail('An inconclusive answer should leave the originals unopened'),
  });
  const done = trial.start();
  await new Promise(resolve => setImmediate(resolve));
  const prompt = trial.snapshot().pendingClarification;
  assert.equal(prompt.mode, 'fallback');
  assert.ok(trial.answer(prompt.promptId, 'context', 'I was born in 2005'));
  const result = await done;
  assert.equal(result.identityQuestion.outcome, 'inconclusive');
  assert.equal(trial.rankingClue, '');
  assert.equal(queries.length, 4);
  assert.ok(!queries.join(' ').includes('2005'));
  assert.ok(!JSON.stringify(result).includes('2005'));
});

test('manual review keeps only unclaimed exact mentions from eligible originals', async () => {
  const mention = 'The public programme lists Demo Speaker among the participants.';
  const pages = new Map([
    [first, 'Demo Speaker built the River Robot project.'],
    [second, mention],
    ['https://catalogue.example/partial', 'Demo attended a talk by another speaker.'],
    ['https://catalogue.example/sensitive', 'Demo Speaker lives at 17 Example Road.'],
    ['https://catalogue.example/leak', 'Leaked private messages\n' + mention],
    ['https://catalogue.example/offline', null],
  ]);
  let calls = 0;
  const trial = createGuidedDiscovery({ name: identity.name, profileUrl: '' }, {
    identityMode: 'name-only',
    search: async () => ++calls === 1 ? [...pages.keys()].map(url => ({ url, text: identity.name })) : [],
    read: async url => {
      const text = pages.get(url);
      if (text === null) throw Error('Original unavailable');
      return text;
    },
    ask: async (_instruction, data) => {
      if (data.publicTopics) return { question: 'Which public interview is linked to your work?' };
      if (Array.isArray(data)) return { clue: 'River Robot' };
      if (data.pages) return { selections: [{ page: 0, excerpt: 0, category: 'project' }] };
      return { supportedIds: data.findings.map(f => f.id) };
    },
  });
  const completion = trial.start();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(trial.snapshot().matchesForReview, []);
  assert.ok(trial.answer(trial.snapshot().pendingClarification.promptId, 'context', 'River Robot'));
  const guided = await completion;
  assert.equal(guided.findings.length, 1);
  assert.equal(guided.findings[0].sources[0].url, first);
  assert.deepEqual(guided.matchesForReview, [{ url: second, passage: mention }]);
});

test('manual review retains an eligible original when the model cannot verify its claim', async () => {
  let calls = 0;
  const original = 'Demo Speaker built the River Robot project.';
  const trial = createGuidedDiscovery({ name: identity.name, profileUrl: '' }, {
    identityMode: 'name-only',
    search: async () => ++calls === 1 ? [{ url: first }] : [],
    read: async () => original,
    ask: async (_instruction, data) => {
      if (data.publicTopics) return { question: 'Which public activity is linked to your work?' };
      throw Error('Inference unavailable');
    },
  });
  const completion = trial.start();
  await new Promise(resolve => setImmediate(resolve));
  assert.ok(trial.answer(trial.snapshot().pendingClarification.promptId, 'context', 'River Robot'));
  const guided = await completion;
  assert.equal(guided.status, 'incomplete');
  assert.deepEqual(guided.findings, []);
  assert.deepEqual(guided.matchesForReview, [{ url: first, passage: original }]);
});

test('an unverified original retains the member link attached to the exact credit', async () => {
  const member = 'https://github.com/demo-speaker';
  const unrelated = 'https://github.com/someone-else';
  const trial = createGuidedDiscovery({ name: identity.name, profileUrl: '' }, {
    identityMode: 'name-only',
    search: async () => [{ url: first, title: 'Demo Speaker at the project exhibition' }],
    read: async () => '[Demo Speaker](' + member + ') built the River Robot project.\n' +
      '[Another contributor](' + unrelated + ') built a boat.',
    ask: async () => { throw Error('Inference unavailable'); },
  });
  const done = trial.start();
  await new Promise(resolve => setImmediate(resolve));
  assert.ok(trial.answer(trial.snapshot().pendingClarification.promptId, 'context', 'River Robot'));
  const result = await done;
  assert.deepEqual(result.matchesForReview, [{ url: first, passage: 'Demo Speaker built the River Robot project.', profileLinks: [member] }]);
});

test('a large multilingual result set stays within the hosted planner budget and preserves all accepted findings', async () => {
  let searches = 0, index = 0, planningBytes = 0;
  const trial = createGuidedDiscovery(identity, {
    search: async () => ++searches < 5 ? Array.from({ length: 8 }, (_, i) =>
      ({ url: `https://publication${searches}-${i}.example/feature` })) : [],
    read: async () => [credit('River Robot ' + '灯'.repeat(168) + ++index), credit('Paper Boat ' + '灯'.repeat(168) + ++index)].join('\n'),
    ask: async (instruction, data) => {
      if (Array.isArray(data)) {
        planningBytes = Buffer.byteLength(instruction + JSON.stringify(data));
        if (planningBytes > 12288) throw Error('Beyond model input limit');
        return '{"clue":"River Robot"}';
      }
      if (data.pages) return '{"selections":[{"page":0,"excerpt":0,"category":"project"},{"page":0,"excerpt":1,"category":"project"}]}';
      return JSON.stringify({ supportedIds: data.findings.map(finding => finding.id) });
    },
  });
  const guided = await trial.start();
  assert.ok(planningBytes > 0 && planningBytes <= 12288);
  assert.equal(guided.findings.length, 24);
  assert.equal(guided.status, 'complete');
});
