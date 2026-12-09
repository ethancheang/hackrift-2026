import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fetchExaPage, searchExa } from './exa.mjs';
import { askGemma } from './adaption.mjs';
import { loadDiscoverySettings, missingDiscoveryKeys } from './settings.mjs';
import { createGuidedDiscovery } from './guided.mjs';

const mcp = (text, isError = false) =>
  Response.json({ id: 1, result: { isError, content: [{ type: 'text', text }] } });

test('each provider key respects the environment independently', async t => {
  const folder = await mkdtemp(join(tmpdir(), 'hackrift-settings-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const file = join(folder, 'test.env');
  const fromFile = { EXA_API_KEY: 'exa-fixture', ADAPTION_API_KEY: 'adaption-fixture', ELEVENLABS_API_KEY: 'voice-fixture' };
  const settings = Object.entries(fromFile).map(([key, value]) => key + '=' + value).join('\n');
  await writeFile(file, settings + '\nUNRELATED=ignored\n');
  for (const existing of [{}, { EXA_API_KEY: 'from-shell' }, { ADAPTION_API_KEY: 'from-shell' }, { ELEVENLABS_API_KEY: 'from-shell' }]) {
    const env = { ...existing };
    await loadDiscoverySettings(file, env);
    assert.deepEqual(env, { ...fromFile, ...existing });
  }
  const shared = { BREADCRUMBS_ENV_FILE: file };
  await loadDiscoverySettings(undefined, shared);
  assert.deepEqual(shared, { BREADCRUMBS_ENV_FILE: file, ...fromFile });
  const missing = {};
  await loadDiscoverySettings(join(folder, 'absent'), missing);
  assert.deepEqual(missing, {});
  assert.deepEqual(missingDiscoveryKeys({}), ['EXA_API_KEY', 'ADAPTION_API_KEY', 'ELEVENLABS_API_KEY']);
  assert.deepEqual(missingDiscoveryKeys({ EXA_API_KEY: '   ', ADAPTION_API_KEY: 'k', ELEVENLABS_API_KEY: 'v' }), ['EXA_API_KEY']);
});

test('search and page fetch send the configured key only in the Exa header', async t => {
  const previous = process.env.EXA_API_KEY;
  t.after(() => {
    if (previous === undefined) delete process.env.EXA_API_KEY;
    else process.env.EXA_API_KEY = previous;
  });
  for (const key of ['exa-test-key', '']) {
    process.env.EXA_API_KEY = key;
    const calls = [];
    const fetchImpl = async (url, request) => {
      calls.push(JSON.parse(request.body).params.name);
      assert.equal(url, 'https://mcp.exa.ai/mcp');
      assert.equal(request.redirect, 'error');
      assert.equal(request.headers['x-api-key'], key || undefined);
      assert.ok(!request.body.includes('exa-test-key'));
      return calls.length === 1 ? mcp('No results') : mcp('# Example\nURL: https://example.org/\n\nPage body.');
    };
    await searchExa('example', { fetchImpl });
    await fetchExaPage('https://example.org/', { fetchImpl });
    assert.deepEqual(calls, ['web_search_exa', 'web_fetch_exa']);
  }
});

test('search reads the hosted SSE result', async () => {
  const fetchImpl = async (url, options) => {
    assert.equal(url, 'https://mcp.exa.ai/mcp');
    const { params } = JSON.parse(options.body);
    assert.deepEqual(params, { name: 'web_search_exa', arguments: { query: 'public example', numResults: 5 } });
    const reply = await mcp('Title: Example\nURL: https://example.org/\nHighlights:\nExample text.').text();
    return new Response('event: message\r\ndata: ' + reply + '\r\n\r\n');
  };
  assert.deepEqual(await searchExa('public example', { fetchImpl }), [
    { title: 'Example', url: 'https://example.org/', text: 'Example text.' },
  ]);
});

test('broad searches forward their ranking objective and honour their result limit', async () => {
  const query = 'Community zine workshops';
  const objective = 'Prefer original library programmes and exhibition archives.';
  const fetchImpl = async (_, options) => {
    assert.deepEqual(JSON.parse(options.body).params.arguments, { query, numResults: 8, objective });
    return mcp(Array.from({ length: 10 }, (_, i) =>
      'Title: Exhibition ' + i + '\nURL: https://example.org/' + i + '\nHighlights:\nPublic workshop.').join('\n'));
  };
  assert.equal((await searchExa(query, { objective, numResults: 8, fetchImpl })).length, 8);
});

test('platform searches send Exa a domain filter and return only results on those domains', async t => {
  const previous = process.env.EXA_API_KEY;
  t.after(() => {
    if (previous === undefined) delete process.env.EXA_API_KEY;
    else process.env.EXA_API_KEY = previous;
  });
  process.env.EXA_API_KEY = 'exa-domain-fixture';
  const query = '"Mira Vale" Instagram';
  const original = 'https://www.instagram.com/p/example/';
  const response = [{ url: original, title: 'Mira Vale', highlights: ['Signed post.'] },
    { url: 'https://www.linkedin.com/in/fixture' }, { url: 'https://instagram.com.example.org/' }, {}];
  let calls = 0, relaxed = 0;
  const run = () => searchExa(query, { includeDomains: ['instagram.com'], onRelaxedQuery: () => { relaxed++; },
    fetchImpl: async (url, options) => {
      assert.equal(url, 'https://api.exa.ai/search');
      assert.equal(options.headers['x-api-key'], 'exa-domain-fixture');
      assert.deepEqual(JSON.parse(options.body), { query, numResults: 5, includeDomains: ['instagram.com'],
        type: 'auto', contents: { highlights: { maxCharacters: 500 } } });
      return Response.json({ results: response, ...(calls++ && { notices: [{ code: 'RESTRICTIONS_RELAXED' }] }) });
    },
  });
  assert.deepEqual(await run(), [{ url: original, title: 'Mira Vale', text: 'Signed post.' }]);
  assert.deepEqual(await run(), []);
  assert.equal(relaxed, 1);
});

test('a fallback that drops the requested phrase counts as zero exact hits', async () => {
  const notice = 'Note: No results matched the site restriction site:example.org, exact phrase "Mira Vale" in the query; these results come from a search with those restrictions removed.';
  let relaxed = false;
  const hits = await searchExa('"Mira Vale" site:example.org', {
    fetchImpl: async () => mcp(notice + '\n\nTitle: Similar result\nURL: https://example.org/other\n'),
    onRelaxedQuery: () => { relaxed = true; },
  });
  assert.deepEqual(hits, []);
  assert.equal(relaxed, true);
});

test('invalid ranking options are rejected before contacting Exa', async () => {
  const fetchImpl = () => assert.fail('Invalid options reached Exa');
  for (const numResults of [0, 11, 2.5, '5', null]) {
    await assert.rejects(searchExa('sample', { numResults, fetchImpl }), /result limit/);
  }
  for (const objective of [null, false, '   ', 'x'.repeat(4097)]) {
    await assert.rejects(searchExa('sample', { objective, fetchImpl }), /objective/);
  }
});

test('page fetch binds the source URL and strips Exa metadata', async () => {
  const fetchImpl = async (_, options) => {
    assert.deepEqual(JSON.parse(options.body).params, {
      name: 'web_fetch_exa', arguments: { urls: ['https://example.org/'], maxCharacters: 10000 },
    });
    return mcp('# Provider title\nURL: https://example.org/\nPublished: yesterday\n\nOriginal page body.');
  };
  assert.equal(await fetchExaPage('https://example.org/#anchor', { fetchImpl }), 'Original page body.');
  for (const response of [
    mcp('Error: CRAWL_NOT_FOUND', true),
    mcp('# Example\nURL: https://wrong.example/\n\nText'),
    mcp('# Example\nURL: https://example.org/\n\n'),
  ]) {
    await assert.rejects(fetchExaPage('https://example.org/', { fetchImpl: async () => response }));
  }
});

test('page fetch keeps private URLs and link parameters out of the provider request', async () => {
  const fetchImpl = async () => assert.fail('The rejected URL reached the provider');
  for (const url of ['https://records.internal/report', 'https://example.org/page?token=placeholder', 'http://example.org/']) {
    await assert.rejects(fetchExaPage(url, { fetchImpl }), /public HTTPS/u);
  }
});

test('Instagram original reads accept a sharing alias while rejecting another post, login page, or slide', async () => {
  const shared = 'https://instagram.com/p/Story_9/?igshid=share123&img_index=2';
  const original = 'https://www.instagram.com/p/Story_9/?img_index=2';
  const fetchImpl = returned => async (_, options) => {
    assert.deepEqual(JSON.parse(options.body).params.arguments.urls, [original]);
    return mcp('# Caption\nURL: ' + returned + '\n\nBy Mira Vale\nI enjoy playing chess.');
  };
  assert.match(await fetchExaPage(shared, { fetchImpl: fetchImpl(original) }), /I enjoy playing chess/);
  for (const different of [original.replace('Story_', 'story_'), original.replace('index=2', 'index=1'),
    'https://www.instagram.com/accounts/login/']) {
    await assert.rejects(fetchExaPage(shared, { fetchImpl: fetchImpl(different) }), /requested page/);
  }
});

const limited = header => new Response(null, { status: 429, headers: header ? { 'Retry-After': header } : {} });

test('hosted MCP account errors inside HTTP 200 use the same diagnostics and retries', async () => {
  const denied = () => mcp('web_fetch_exa error (401): private provider message', true);
  await assert.rejects(fetchExaPage('https://example.org/', { fetchImpl: denied }),
    { code: 'exa-access-denied', message: 'Exa failed (HTTP 401).' });
  const replies = [mcp('web_search_exa error (429): slow down', true), mcp('No results')];
  const waits = [];
  assert.deepEqual(await searchExa('example', {
    fetchImpl: () => replies.shift(), wait: async ms => waits.push(ms),
  }), []);
  assert.deepEqual(waits, [1000]);
});

test('account failure reasons reach the discovery result without the provider response body', async () => {
  const url = 'https://example.org/';
  for (const [status, expected] of [[401, 'exa-access-denied'], [403, 'exa-access-denied'],
    [402, 'exa-payment-required'], [429, 'exa-rate-limited']]) {
    const fetchImpl = async () => new Response('private provider message', { status, headers: { 'Retry-After': '300' } });
    for (const stage of ['search', 'read']) {
      const run = createGuidedDiscovery({ name: 'Demo Speaker', profileUrl: '' }, {
        identityMode: 'name-only',
        search: stage === 'search' ? query => searchExa(query, { fetchImpl }) : async () => [{ title: 'Demo Speaker', url }],
        read: page => fetchExaPage(page, { fetchImpl }),
      });
      const result = await run.start();
      assert.deepEqual([result.status, result.reason], ['incomplete', expected]);
      assert.ok(!JSON.stringify(result).includes('private provider message'));
    }
  }
});

test('Exa retries a rate limit using delay seconds and the HTTP date, with one deadline across attempts', async () => {
  const now = Date.UTC(2026, 11, 9);
  const replies = [limited('2'), limited(new Date(now + 4000).toUTCString()), mcp('No results')];
  const waits = [], signals = new Set(), bodies = new Set();
  const result = await searchExa('example', {
    now: () => now,
    wait: async (ms, _, { signal }) => { waits.push(ms); signals.add(signal); },
    fetchImpl: async (_, request) => {
      signals.add(request.signal);
      bodies.add(request.body);
      return replies.shift();
    },
  });
  assert.deepEqual(result, []);
  assert.deepEqual(waits, [2000, 4000]);
  assert.equal(signals.size, 1);
  assert.equal(bodies.size, 1);
});

test('a persistent Exa rate limit uses two bounded retries, and other HTTP errors fail immediately', async () => {
  const cases = [
    { response: () => limited(), waits: [1000, 2000], status: 429 },
    { response: () => limited('invalid'), waits: [1000, 2000], status: 429 },
    { response: () => limited('60'), waits: [], status: 429 },
    { response: () => new Response(null, { status: 403 }), waits: [], status: 403 },
  ];
  for (const expected of cases) {
    const waits = [];
    let calls = 0;
    await assert.rejects(fetchExaPage('https://example.org/', {
      fetchImpl: async () => { calls++; return expected.response(); },
      wait: async ms => { waits.push(ms); },
    }), { message: 'Exa failed (HTTP ' + expected.status + ').' });
    assert.deepEqual(waits, expected.waits);
    assert.equal(calls, waits.length + 1);
  }
});

test('cancelling during an Exa rate-limit wait prevents the next request', async () => {
  const controller = new AbortController();
  const waiting = Promise.withResolvers();
  let calls = 0;
  const pending = searchExa('example', {
    signal: controller.signal,
    fetchImpl: async () => { calls++; return limited('3'); },
    wait: (_ms, _, { signal }) => new Promise((_, reject) => {
      waiting.resolve();
      signal.addEventListener('abort', () => reject(signal.reason), { once: true });
    }),
  });
  await waiting.promise;
  controller.abort();
  await assert.rejects(pending, { name: 'AbortError' });
  assert.equal(calls, 1);
});

test('a missing Adaption key is reported as not configured', async t => {
  const key = process.env.ADAPTION_API_KEY;
  delete process.env.ADAPTION_API_KEY;
  t.after(() => {
    if (key === undefined) delete process.env.ADAPTION_API_KEY;
    else process.env.ADAPTION_API_KEY = key;
  });
  await assert.rejects(askGemma('Respond', 'sample'), error => {
    assert.equal(error.code, 'adaption-not-configured');
    assert.match(error.message, /ADAPTION_API_KEY/);
    return true;
  });
});

test('Gemma pins its model and prevents tools, storage, and partial output', async t => {
  const key = process.env.ADAPTION_API_KEY;
  process.env.ADAPTION_API_KEY = 'test-only';
  t.after(() => {
    if (key === undefined) delete process.env.ADAPTION_API_KEY;
    else process.env.ADAPTION_API_KEY = key;
  });
  const fetchImpl = async (url, options) => {
    assert.equal(url, 'https://api.prod.adaptionlabs.ai/api/v1/responses');
    assert.equal(options.headers.Authorization, 'Bearer test-only');
    const body = JSON.parse(options.body);
    assert.equal(body.model, 'gemma-4-26b-a4b-it');
    assert.equal(body.store, false);
    assert.equal(body.tool_choice, 'none');
    return Response.json({ status: 'completed', output_text: '```json\n{}\n```' });
  };
  assert.equal(await askGemma('Respond', 'sample', { fetchImpl }), '{}');
  await assert.rejects(askGemma('Respond', 'sample', {
    fetchImpl: async () => Response.json({ status: 'incomplete', output_text: 'partial' }),
  }), /complete text/);
  await assert.rejects(askGemma('Respond', 'x'.repeat(12288), { fetchImpl }), /12 KiB/);

  for (const call of [
    options => askGemma('Respond', 'sample', options),
    options => searchExa('sample', options),
    options => fetchExaPage('https://example.org/', options),
  ]) {
    const controller = new AbortController();
    const pending = call({ signal: controller.signal, fetchImpl: (_, { signal }) =>
      new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true })),
    });
    controller.abort();
    await assert.rejects(pending, { name: 'AbortError' });
  }
});

test('evidence assessment retries one transient model error and preserves permanent failures', async () => {
  const name = 'Mira Vale';
  const httpError = (status, retryAfter) => Object.assign(Error('Provider rejected the call.'), { status, retryAfter });
  for (const [fault, alwaysFails, expectedAttempts, success] of [
    [httpError(503), false, 2, true], [httpError(429, '0'), false, 2, true],
    [new DOMException('Request expired.', 'TimeoutError'), true, 2, false],
    [httpError(403), true, 1, false], [httpError(402), true, 1, false],
    [httpError(429, '90'), true, 1, false], ['{}', true, 1, false],
  ]) {
    let attempts = 0;
    const run = createGuidedDiscovery({ name, profileUrl: '' }, { identityMode: 'name-only',
      search: async () => [{ url: 'https://festival.example/lantern', title: name }],
      read: async () => name + ' presented Lantern Loop at the Harbour Showcase.',
      ask: async (_instruction, data) => {
        if (!data.pages) return { supportedIds: data.findings.map(finding => finding.id) };
        if (++attempts === 1 || alwaysFails) {
          if (typeof fault === 'string') return fault;
          throw fault;
        }
        return { selections: [{ page: 0, excerpt: 0, category: 'project' }] };
      },
    });
    const result = await run.start();
    assert.equal(attempts, expectedAttempts);
    assert.equal(result.status, success ? 'complete' : 'incomplete');
    assert.equal(result.findings.length, success ? 1 : 0);
  }
});
