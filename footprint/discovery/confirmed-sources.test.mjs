import assert from 'node:assert/strict';
import test from 'node:test';
import { confirmedCandidateSources, isConfirmedSource, validateConfirmedSourceUrls } from './confirmed-sources.mjs';
import { createSearchSession } from './workflow.mjs';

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
