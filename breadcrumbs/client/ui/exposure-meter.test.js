import assert from 'node:assert/strict';
import test from 'node:test';
import { fromDiscovery } from '../../logic/from-discovery.js';
import { rank } from '../../logic/rank.js';
import { exposureForHeard } from './exposure-meter.js';

const home = {
  id: 'home', category: 'home_area', claim: 'Lives near Block 123.', attribution: 'direct',
  sources: [{ url: 'https://example.org/home', source: 'Page' }],
};
const routine = {
  id: 'routine', category: 'routine', claim: 'Runs most mornings.', attribution: 'direct',
  sources: [{ url: 'https://example.org/run', source: 'Page' }],
};
const possible = {
  id: 'work', category: 'employer', claim: 'Works at Harbour Studio.', attribution: 'provisional',
  sources: [{ url: 'https://example.org/work', source: 'Page' }],
};
const findings = [home, routine, possible];
const score = rows => rank(fromDiscovery({ mode: 'live', findings: rows }).findings).score;

test('the exposure meter scores direct findings only after they are heard', () => {
  assert.equal(exposureForHeard('live', findings, []), 0);
  const heardHome = exposureForHeard('live', findings, ['home']);
  assert.equal(heardHome, score([home]));
  assert.ok(heardHome > 0);
  const heardBoth = exposureForHeard('live', findings, ['home', 'routine']);
  assert.equal(heardBoth, score([home, routine]));
  assert.ok(heardBoth >= heardHome);
  assert.equal(exposureForHeard('live', findings, ['work']), 0);
  assert.equal(exposureForHeard('live', findings, ['home', 'work']), heardHome);
  assert.equal(exposureForHeard('fictional', findings, ['home', 'routine']), 0);
});
