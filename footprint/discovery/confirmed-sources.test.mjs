import assert from 'node:assert/strict';
import test from 'node:test';
import { confirmedCandidateSources, isConfirmedSource, validateConfirmedSourceUrls } from './confirmed-sources.mjs';
import { createSearchSession } from './workflow.mjs';
import { createGuidedDiscovery } from './guided.mjs';

const url = 'https://festival.example/programme';
const group = url => ({ rows: [{ sources: [{ url }] }] });

test('confirmed source links must be public and keep their original fragment', () => {
  assert.deepEqual(validateConfirmedSourceUrls([url + '?utm_source=programme#art', url + '#art']), [url + '#art']);
  assert.ok(isConfirmedSource(url + '?utm_medium=site#art', [url + '#art']));
  assert.equal(isConfirmedSource(url + '#poetry', [url + '#art']), false);
  for (const value of [[url, url, url, url], ['https://localhost/file'], [url + '?token=abc'], null]) {
    assert.throws(() => validateConfirmedSourceUrls(value), /public HTTPS/u);
  }
});

test('recognising a shared programme alone cannot identify either namesake', () => {
  const a = group(url), b = group(url);
  assert.equal(confirmedCandidateSources([a, b], [url]).size, 0);
  a.rows[0].sources.push({ url: url + '/own' });
  assert.deepEqual([...confirmedCandidateSources([a, b], [url, url + '/own'])], [[a, [url + '/own']]]);
});

test('ordinary originals preserve trailing slashes in paths and query values', () => {
  const exact = url + '/?file=handouts/';
  assert.deepEqual(validateConfirmedSourceUrls([exact]), [exact]);
  assert.equal(isConfirmedSource(url + '/', [url]), false);
  assert.equal(isConfirmedSource(exact, [url + '/?file=handouts']), false);
});

test('Instagram share links match the exact post while preserving carousel slides and shortcode case', () => {
  const clean = 'https://www.instagram.com/p/MiRa_12';
  const shared = 'https://instagram.com/p/MiRa_12/?igsh=sharing&utm_source=post';
  assert.deepEqual(validateConfirmedSourceUrls([clean, shared]), [clean]);
  assert.equal(isConfirmedSource(shared, [clean]), true);
  for (const different of [clean.toLowerCase(), clean + '?img_index=2', clean.replace('/p/', '/reel/'),
    clean.replace('www.instagram.com', 'instagram.example.org')]) {
    assert.equal(isConfirmedSource(different, [shared]), false);
  }
});

test('a supplied reference can yield an original credit without confirming the player owns the post', async () => {
  const url = 'https://www.instagram.com/p/Example_C';
  const discovery = createGuidedDiscovery({ firstName: 'Mira', lastName: 'Vale', profileUrl: '', referenceSourceUrls: [url] }, {
    identityMode: 'name-only', shouldClarify: () => false, search: async () => [],
    read: async () => 'Mira Vale presented a chess project at the Riverside Showcase.',
    ask: async (_instruction, data) => data.pages ? { selections: [{ page: 0, excerpt: 0, category: 'project' }] } :
      { supportedIds: data.findings.map(row => row.id) },
  });
  const result = await discovery.start();
  assert.equal(result.confirmedSourceUrls, undefined);
  assert.ok(result.candidates.some(row => row.origin === 'reference' && row.url === url && row.status === 'verified'));
  assert.ok(result.findings.some(row => row.sources.some(source => source.url === url)));
});

test('only a live session with consent can forward recognised originals for a self-search', async () => {
  let seen;
  const input = { name: 'Mira Vale', confirmedSourceUrls: [url], createDiscovery: (identity, options) => {
    seen = { identity, options };
    return { start: async () => ({ status: 'complete', findings: [] }) };
  } };
  assert.throws(() => createSearchSession({ ...input, consent: false }), /consent/iu);
  assert.equal(seen, undefined);
  const session = createSearchSession({ ...input, consent: true });
  session.start();
  assert.deepEqual(seen.identity.confirmedSourceUrls, [url]);
  assert.equal(seen.options.selfSearch, true);
  await new Promise(resolve => setImmediate(resolve));
});
