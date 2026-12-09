import assert from 'node:assert/strict';
import test from 'node:test';
import { createGuidedDiscovery } from './guided.mjs';
import { discoverySearchNames } from './full-name.mjs';
import { reviewPublicEvidence } from './binary-review.mjs';
import { collectCandidates } from './evidence-ranking.mjs';
import { createSearchSession } from './workflow.mjs';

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
  assert.ok(calls.slice(0, 4).some(c => c.query.endsWith(' blog') && /signed writing/iu.test(c.options.objective)));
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
  assert.equal(calls[4], '"Demo Speaker" interview');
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

function namedTrial({ name = identity.name, pages = [], search, read, ask, ...options } = {}) {
  const queries = [], reads = [], questions = [];
  const run = createGuidedDiscovery({ name, profileUrl: '' }, {
    identityMode: 'name-only', ...options,
    search: async query => {
      queries.push(query);
      return search ? search(query, queries.length) : queries.length === 1 ? pages.map(({ url, title = '' }) => ({ url, title })) : [];
    },
    read: async url => {
      reads.push(url);
      return read ? read(url) : pages.find(page => page.url === url).original;
    },
    ask: async (instruction, data) => {
      if (data.options) questions.push(data);
      if (ask) return ask(instruction, data);
      if (data.options) return { option: 0 };
      if (data.pages) return { selections: data.pages[0].excerpts.slice(0, 2).map((_, excerpt) => ({ page: 0, excerpt, category: 'project' })) };
      return { supportedIds: data.findings.map(f => f.id) };
    },
  });
  return { run, queries, reads, questions };
}

const namesakes = [
  { url: first, original: 'Demo Speaker built the River Robot project.' },
  { url: second, original: 'Demo Speaker built the Mountain Robot project.' },
];

test('optional reveal coverage is bounded and keeps the original public profile pinned', async () => {
  const linked = 'https://work.example/credit';
  const rivals = Array.from({ length: 10 }, (_, index) => 'https://work.example/namesake-' + index);
  const hits = [first, linked, ...rivals].map(url => ({ url, title: 'Demo Speaker' }));
  const startingSearch = { label: 'Start', query: '"Demo Speaker" profile' };
  for (const needsMore of [false, true]) {
    const reads = [], queries = [];
    let checks = 0, questions = 0;
    const run = createGuidedDiscovery({ firstName: 'Demo', lastName: 'Speaker', profileUrl: '' }, {
      identityMode: 'name-only', reviewFocus: 'personal', selfSearch: true, initialSearches: [startingSearch],
      onQuestion: () => { questions++; },
      needsRevealCoverage: evidence => {
        checks++;
        assert.ok(evidence.findings.some(finding => finding.sources[0].url === first));
        return needsMore;
      },
      search: async query => {
        queries.push(query);
        if (/degree biography|contributor project public profile/u.test(query)) return hits;
        return query === startingSearch.query ? [hits[0]] : [];
      },
      read: async url => {
        reads.push(url);
        if (url === first) return credit('River Robot');
        if (url === linked) return credit('Solar Watch');
        return '[Demo Speaker](https://www.linkedin.com/in/other-demo-speaker) built the Mountain Robot project.';
      },
      ask: async (_instruction, data) => data.pages ? { selections: [{ page: 0, excerpt: 0, category: 'project' }] } :
        { supportedIds: data.findings.map(finding => finding.id) },
    });
    const result = await run.start();
    assert.equal(checks, 1);
    assert.equal(questions, 0);
    assert.equal(result.status, 'complete');
    assert.equal(reads.length, needsMore ? 9 : 1);
    assert.equal(reads.length, new Set(reads).size);
    assert.equal(queries.filter(query => /degree biography|contributor project public profile/u.test(query)).length, needsMore ? 4 : 0);
    const review = reviewPublicEvidence(result, identity.name, result.decisions, { nameVariants: result.nameVariants });
    assert.deepEqual(review.findings.map(finding => finding.sources[0].url), needsMore ? [first, linked] : [first]);
    if (needsMore) {
      assert.ok(queries.some(query => query.startsWith('"Speaker Demo" employer')));
      assert.ok(result.candidates.some(candidate => candidate.status === 'unlinked-follow-up'));
      assert.ok(review.filteredOut.some(finding => /no independently supported link/u.test(finding.reason)));
    }
  }
});

test('interrupting reveal coverage keeps the accepted original and stops new pages from entering', async () => {
  const requested = Promise.withResolvers(), release = Promise.withResolvers();
  const run = createGuidedDiscovery({ name: identity.name, profileUrl: '' }, {
    identityMode: 'name-only', needsRevealCoverage: () => true,
    search: async query => {
      if (/degree biography|contributor project public profile/u.test(query)) {
        requested.resolve();
        return release.promise;
      }
      return query === '"Demo Speaker" profile' ? [{ url: first }] : [];
    },
    read: async () => credit('River Robot'),
    ask: async (_instruction, data) => data.pages ? { selections: [{ page: 0, excerpt: 0, category: 'project' }] } :
      { supportedIds: data.findings.map(finding => finding.id) },
  });
  const completion = run.start();
  await requested.promise;
  const interrupted = run.interrupt();
  assert.equal(interrupted.reason, 'interrupted');
  assert.equal(interrupted.findings.length, 1);
  release.resolve([{ url: second }]);
  assert.deepEqual(await completion, interrupted);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(run.snapshot(), interrupted);
});

test('reveal coverage expires even when a search request ignores cancellation', async t => {
  const requested = Promise.withResolvers(), release = Promise.withResolvers();
  const timeout = new AbortController();
  t.mock.method(AbortSignal, 'timeout', milliseconds => {
    assert.equal(milliseconds, 20_000);
    return timeout.signal;
  });
  const run = createGuidedDiscovery({ name: identity.name, profileUrl: '' }, {
    identityMode: 'name-only', needsRevealCoverage: () => true,
    search: async (query, { signal }) => {
      if (/degree biography|contributor project public profile/u.test(query)) {
        requested.resolve(signal);
        return release.promise;
      }
      return query === '"Demo Speaker" profile' ? [{ url: first }] : [];
    },
    read: async () => credit('River Robot'),
    ask: async (_instruction, data) => data.pages ? { selections: [{ page: 0, excerpt: 0, category: 'project' }] } :
      { supportedIds: data.findings.map(finding => finding.id) },
  });
  const completion = run.start();
  const requestSignal = await requested.promise;
  timeout.abort(new DOMException('Coverage timeout', 'TimeoutError'));
  const result = await completion;
  assert.ok(requestSignal.aborted);
  assert.equal(result.status, 'incomplete');
  assert.equal(result.reason, 'reveal-coverage-timeout');
  assert.deepEqual(result.findings.map(finding => finding.sources[0].url), [first]);
  release.resolve([{ url: second }]);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(run.snapshot(), result);
});

test('a later coverage read timeout retains originals from the first assessed batch', async t => {
  const timeout = new AbortController(), requested = Promise.withResolvers(), release = Promise.withResolvers();
  t.mock.method(AbortSignal, 'timeout', () => timeout.signal);
  const extras = Array.from({ length: 5 }, (_, index) => 'https://work-' + index + '.example/credit');
  const names = ['River Robot', 'Solar Lantern', 'Tide Notes', 'Harbour Map', 'Circuit Tones', 'Sky Atlas'];
  const run = createGuidedDiscovery({ name: identity.name, profileUrl: '' }, {
    identityMode: 'name-only', needsRevealCoverage: () => true,
    search: async query => {
      if (/degree biography|contributor project public profile/u.test(query)) return extras.map(url => ({ url }));
      return query === '"Demo Speaker" profile' ? [{ url: first }] : [];
    },
    async read(url) {
      if (url === extras[4]) {
        requested.resolve();
        return release.promise;
      }
      return credit(names[extras.indexOf(url) + 1]);
    },
    ask: async (_, data) => data.pages ? { selections: data.pages.map((_, page) => ({ page, excerpt: 0, category: 'project' })) } :
      { supportedIds: data.findings.map(finding => finding.id) },
  });
  const completion = run.start();
  await requested.promise;
  timeout.abort(new DOMException('Coverage timeout', 'TimeoutError'));
  const result = await completion;
  assert.equal(result.reason, 'reveal-coverage-timeout');
  const observed = reviewPublicEvidence(result, identity.name, result.decisions);
  for (const url of [first, ...extras.slice(0, 4)]) {
    assert.ok(observed.findings.some(finding => finding.sources.some(source => source.url === url)), url);
  }
  release.resolve(credit(names.at(-1)));
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(run.snapshot(), result);
});

test('the initial and clue-led queries quote the complete name, and traces omit the private answer', async () => {
  const name = 'Amélie Rose O’Dean-Smith';
  const pages = namesakes.map(page => ({ ...page, original: page.original.replace(identity.name, name) }));
  const { run, queries, reads } = namedTrial({ name, pages });
  const completion = run.start();
  await new Promise(resolve => setImmediate(resolve));
  const prompt = run.snapshot().pendingClarification;
  assert.ok(prompt);
  assert.equal(queries.length, 4);
  assert.deepEqual(reads, [first, second]);
  assert.ok(run.answer(prompt.promptId, 'yes'));
  const result = await completion;
  assert.equal(result.status, 'complete');
  assert.equal(queries.length, 5);
  assert.ok(queries.every(query => query.startsWith('"Amélie Rose O’Dean-Smith" ')));
  assert.ok(queries.at(-1).includes('"River Robot"'));
  assert.ok(result.queries.every(query => !query.includes('River Robot')));
});

test('an initial outage finishes with partial coverage and no identity question', async () => {
  const { run, queries, questions } = namedTrial({ search: async () => { throw Error('Search temporarily unavailable'); } });
  const result = await run.start();
  assert.equal(result.status, 'incomplete');
  assert.equal(result.searches.filter(search => search.status === 'failed').length, 4);
  assert.deepEqual(result.findings, []);
  assert.equal(queries.length, 4);
  assert.equal(questions.length, 0);
  assert.equal(result.decisions, undefined);
});

test('exact-name previews get the first read slots, while originals decide whether a question is needed', async () => {
  const sharedUrl = 'https://publication.example/shared';
  const namedUrl = 'https://publication.example/named';
  const { run, reads, questions } = namedTrial({
    search: async (_query, lane) => {
      const hits = Array.from({ length: 8 }, (_, i) => ({ url: `https://site${lane}-${i}.example/feature`, title: 'Chess Festival' }));
      if (lane === 1) hits[0].url = sharedUrl;
      if (lane === 4) {
        hits[6] = { url: sharedUrl, title: 'Interview with Demo Speaker' };
        hits[7] = { url: namedUrl, title: 'Interview', text: 'Demo Speaker took part.' };
      }
      return hits;
    },
    read: async () => 'Unrelated original',
  });
  const result = await run.start();
  assert.equal(result.status, 'complete');
  assert.equal(reads.length, 12);
  assert.deepEqual(reads.slice(0, 2), [sharedUrl, namedUrl]);
  assert.equal(new Set(reads).size, reads.length);
  assert.equal(result.findings.length, 0);
  assert.equal(questions.length, 0);
  assert.equal(result.decisions, undefined);
});

test('a single original returns a named credit without a question or an assertion of volunteer confirmation', async () => {
  const page = { ...namesakes[0], title: 'Chess Festival | Demo' };
  const { run, reads, questions, queries } = namedTrial({ pages: [page] });
  const result = await run.start();
  assert.equal(result.status, 'complete');
  assert.equal(result.decisions, undefined);
  assert.equal(questions.length, 0);
  assert.equal(queries.length, 5);
  assert.match(queries.at(-1), /"Demo Speaker" "River Robot"/u);
  assert.equal(result.followUpEvidence[0].basis, 'named original; provisional lead');
  assert.equal(result.followUpEvidence[0].sourceUrl, first);
  assert.deepEqual(reads, [first]);
  assert.deepEqual(result.findings.map(f => f.claim), [page.original]);
  assert.doesNotMatch(result.findings[0].sources[0].attribution, /volunteer confirmed/i);
});

test('name-only identification selects a distinguishing credit on an original and reuses baseline findings during the clue-led search', async () => {
  const pages = namesakes.map(page => ({ ...page, title: 'Other Namesake at the festival, private@email.example' }));
  const next = 'https://catalogue.example/community';
  const { run, reads, questions, queries } = namedTrial({
    search: async (_query, index) => index === 1 ? pages : index === 5 ? [pages[0], { url: next }] : [],
    read: async url => pages.find(page => page.url === url)?.original ?? 'Demo Speaker presented the River Robot project.',
  });
  const completion = run.start();
  await new Promise(resolve => setImmediate(resolve));
  const prompt = run.snapshot().pendingClarification;
  assert.equal(prompt.kind, 'identity');
  assert.equal(prompt.origin, 'model');
  assert.match(prompt.question, /River Robot/u);
  assert.deepEqual(reads, [first, second]);
  assert.ok(questions[0].options.includes('River Robot'));
  assert.equal(run.answer('expired', 'yes'), false);
  assert.ok(run.answer(prompt.promptId, 'yes'));
  assert.equal(run.answer(prompt.promptId, 'no'), false);
  const result = await completion;
  assert.equal(queries.length, 5);
  assert.deepEqual(reads, [first, second, next]);
  assert.equal(run.rankingClue, 'River Robot');
  assert.deepEqual(result.findings.map(f => f.sources[0].url), [first, second]);
  const review = reviewPublicEvidence(result, identity.name, result.decisions);
  assert.deepEqual(review.findings.map(f => f.sources[0].url), [first]);
  assert.ok(review.filteredOut.some(f => f.sources[0].url === next && /no independently supported link/u.test(f.reason)));
  assert.equal(result.candidates.find(candidate => candidate.url === next).status, 'unlinked-follow-up');
  assert.equal(result.status, 'complete');
});

test('a negative reply rejects a proposition without another search, and invalid replies retain the prompt', async () => {
  const { run, queries, reads } = namedTrial({ pages: namesakes });
  const done = run.start();
  await new Promise(resolve => setImmediate(resolve));
  const { promptId } = run.snapshot().pendingClarification;
  for (const text of ['Not sure', '', 'I was born in 2005', 'skip']) {
    assert.equal(run.answer(promptId, text), false);
    assert.equal(run.snapshot().pendingClarification.promptId, promptId);
  }
  assert.ok(run.answer(promptId, 'no'));
  const result = await done;
  assert.equal(result.status, 'complete');
  assert.equal(result.decisions[0].answer, 'no');
  assert.equal(run.rankingClue, '');
  assert.equal(queries.length, 4);
  assert.deepEqual(reads, [first, second]);
  assert.deepEqual(result.findings.map(f => f.claim), namesakes.map(page => page.original));
  assert.doesNotMatch(JSON.stringify(result), /Not sure|2005/iu);
});

test('a failed model still offers an identity question about competing named credits on one original', async () => {
  const profiles = ['https://www.linkedin.com/in/demo-one', 'https://www.linkedin.com/in/demo-two'];
  const credits = namesakes.map((page, index) => page.original.replace('Demo Speaker', `[Demo Speaker](${profiles[index]})`));
  const { run, reads } = namedTrial({
    pages: [{ url: first, original: credits.join('\n') }],
    ask: async () => { throw Error('Unavailable'); },
  });
  const done = run.start();
  await new Promise(resolve => setImmediate(resolve));
  const prompt = run.snapshot().pendingClarification;
  assert.equal(prompt.origin, 'fallback');
  assert.ok(run.answer(prompt.promptId, 'no'));
  const result = await done;
  assert.equal(result.status, 'incomplete');
  assert.deepEqual(reads, [first]);
  assert.deepEqual(result.matchesForReview, namesakes.map((page, index) =>
    ({ passage: page.original, url: first, profileLinks: [profiles[index]] })));
});

test('a member link belongs only to its own credit on a shared programme', async () => {
  const name = 'Fable Quill';
  const openCredit = name + ' designed Glass Harbour.';
  const member = 'https://github.com/fable-solar';
  const memberCredit = name + ' presented Solar Origami.';
  const linked = memberCredit.replace(name, `[${name}](${member})`);
  for (const separator of [' ', '\n']) {
    const { run } = namedTrial({ name, pages: [{ url: first, original: openCredit + separator + linked }],
      ask: async () => { throw Error('Unavailable'); } });
    const completion = run.start();
    await new Promise(resolve => setImmediate(resolve));
    const prompt = run.snapshot().pendingClarification;
    assert.ok(run.answer(prompt.promptId, 'no'));
    const result = await completion;
    assert.deepEqual(result.matchesForReview, [
      { url: first, passage: openCredit },
      { url: first, passage: memberCredit, profileLinks: [member] },
    ]);
  }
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
  assert.ok(trial.answer(trial.snapshot().pendingClarification.promptId, 'yes'));
  const guided = await completion;
  assert.equal(guided.status, 'incomplete');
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
  const guided = await trial.start();
  assert.equal(guided.decisions, undefined);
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
  const result = await trial.start();
  assert.equal(result.decisions, undefined);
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

test('each full spelling and shortened lead gets its own bounded search and original-page assessment', async () => {
  const input = { firstName: 'Mira', middleName: 'Jade', lastName: 'de Vale', profileUrl: '' };
  const plan = discoverySearchNames(input), all = [...plan.full, ...plan.leads];
  const pages = new Map(), reads = new Set(), queries = [];
  let pending = 0, mostPending = 0;
  const run = createGuidedDiscovery(input, { identityMode: 'name-only', shouldClarify: () => false,
    search: async query => {
      const phrase = /^"([^"]+)"/u.exec(query)[1];
      const i = all.indexOf(phrase);
      assert.notEqual(i, -1);
      queries.push(phrase);
      mostPending = Math.max(mostPending, ++pending);
      await new Promise(resolve => setImmediate(resolve));
      pending--;
      // The first shortened-name query turns up a real full-name byline.
      // The second returns only the shortened name despite a full-name preview.
      const actual = i === 6 ? plan.full[2].toUpperCase() : phrase;
      return [0, 1, 2].map(j => {
        const url = 'https://festival.example/' + i + '/' + j;
        pages.set(url, actual + ' presented a lantern project for programme ' + i + '.');
        return { url, title: phrase, text: plan.full[0] + ' event programme.' };
      });
    },
    read: async url => {
      assert.ok(!reads.has(url), 'An original URL should be read once.');
      reads.add(url);
      return pages.get(url);
    },
    ask: async (_instruction, data) => data.pages ? { selections: [{ page: 0, excerpt: 0, category: 'project' }] } :
      { supportedIds: data.findings.map(finding => finding.id) },
  });
  const result = await run.start();
  assert.equal(result.status, 'complete');
  assert.deepEqual(queries, all);
  assert.ok(mostPending <= 4);
  assert.equal(reads.size, 12);
  assert.deepEqual(result.nameVariants, plan.full);
  assert.deepEqual(result.searches.map(s => [s.searchedName, s.leadOnly, s.returned]), all.map((s, i) => [s, i >= 6, 3]));
  assert.ok(all.every((_, i) => reads.has('https://festival.example/' + i + '/0')));
  assert.equal(result.candidates.find(c => c.url.endsWith('/7/0')).status, 'shortened-name-only');
  const supported = result.findings.flatMap(finding => finding.sources);
  assert.ok(supported.length >= 7);
  assert.equal(supported.find(s => s.url.endsWith('/6/0')).matchedName, plan.full[2].toUpperCase());
  assert.ok(supported.every(source => source.passage === pages.get(source.url) && source.passage.startsWith(source.matchedName)));
  assert.ok(![...supported, ...result.matchesForReview].some(source => source.url.includes('/7/')));
});

test('one programme can credit two byline orders without mixing their member links', async () => {
  const input = { firstName: 'Mira', lastName: 'Vale', profileUrl: '' };
  const url = 'https://arts.example/showcase';
  let reads = 0;
  const run = createGuidedDiscovery(input, { identityMode: 'name-only', shouldClarify: () => false,
    search: async () => [{ url, title: 'Showcase participants' }],
    read: async () => {
      reads++;
      return '[Mira Vale](https://github.com/mira-light) built Lantern Loop.\n\n' +
        '[Vale Mira](https://github.com/vale-paper) presented Paper Atlas.';
    },
    ask: async (_instruction, data) => data.pages ? { selections: [] } : { supportedIds: [] },
  });
  const result = await run.start();
  assert.equal(reads, 1);
  assert.deepEqual(result.matchesForReview.map(row => [row.matchedName, row.profileLinks]), [
    ['Mira Vale', ['https://github.com/mira-light']], ['Vale Mira', ['https://github.com/vale-paper']],
  ]);
});

test('a signed multi-sentence headline stays attached to the complete alternate byline', async () => {
  const url = 'https://www.linkedin.com/posts/vale-example_arts-day-activity-123';
  const headline = 'We built the lantern project. Our team showcased it at the Harbour Festival. | Vale Mira Lee';
  const run = createGuidedDiscovery({ firstName: 'Mira', middleName: 'Lee', lastName: 'Vale', profileUrl: '' }, {
    identityMode: 'name-only', shouldClarify: () => false,
    search: async () => [{ url, title: 'Harbour Festival' }],
    read: async () => '# ' + headline + ' · LinkedIn\n\nEvent programme',
    ask: async () => ({ selections: [] }),
  });
  const result = await run.start();
  assert.ok(result.matchesForReview.some(source => source.url === url &&
    source.matchedName === 'Vale Mira Lee' && source.passage === headline));
});

test('individual season bests stay with their named athletics profile and supply three sourced NPC lines', async () => {
  const name = 'Mira Vale';
  const url = 'https://worldathletics.org/athletes/example/mira-vale-12345678';
  const season = "Season’s bests (2025)";
  const marks = [
    '| 4x100 Metres Relay | 39.13 | |',
    '| 800 Metres | 1:45.34 | |',
    '| 100 Metres | 10.80w | |',
    '| 400 Metres | 48.72 | |',
    '| 400 Metres | 49.24 | |',
    '| 200 Metres | 22.17 | |',
    '| 100 Metres | 10.88 | |',
  ];
  const original = [
    '# ' + name, '', '400m 200m 100m', '', '## ' + season,
    '| discipline | performance | top list |', '| --- | --- | --- |', ...marks,
    '', 'Biography details are separate from the performance table.',
  ].join('\n');
  const ask = async (_instruction, data) => {
    if (data.task === 'write-reveals') throw Error('Dialogue provider unavailable in this test');
    if (data.pages) return { selections: [] };
    return { supportedIds: [] };
  };
  const options = { ask, search: async query => query === '"Mira Vale"' ? [{ url, title: name }] : [], read: async () => original };
  const discovery = createGuidedDiscovery({ firstName: 'Mira', lastName: 'Vale' }, {
    ...options, identityMode: 'name-only', selfSearch: true, reviewFocus: 'personal', requiredCountry: 'SG',
  });
  const found = await discovery.start();
  const candidates = collectCandidates(found, name, 'live', [name]);
  assert.equal(candidates.length, 1);
  assert.equal(candidates[0].profile, url);
  assert.equal(candidates[0].rows.length, 3);

  const session = createSearchSession({
    firstName: 'Mira', lastName: 'Vale', consent: true, ask,
    createDiscovery: (input, settings) => createGuidedDiscovery(input, { ...settings, ...options }),
  });
  session.start();
  const state = await session.waitForInput();
  assert.equal(state.status, 'complete');
  assert.equal(state.findings.length, 3);
  assert.ok(state.findings.every(finding => finding.line && finding.attribution === 'provisional'));
  assert.ok(state.findings.every(finding => /with your name/u.test(finding.line) && /World Athletics/u.test(finding.line)));
  assert.match(state.findings[0].line, /Got the 400m, 200m, and 100m listed there leh/u);
  assert.match(state.findings[1].line, /48\.72 seconds for the 400m\. 2025 season best on World Athletics leh/u);
  assert.match(state.findings[2].line, /22\.17 seconds for the 200m\. 2025 season best on World Athletics leh/u);
  assert.deepEqual(state.findings.slice(1).map(finding => finding.sources[0].passage),
    [marks[3], marks[5]].map(mark => ['# ' + name, '## ' + season, mark].join('\n')));
});
