import assert from 'node:assert/strict';
import test from 'node:test';
import { rank } from '../../logic/rank.js';
import { rescoreLocked } from './campus-receipt.js';

function row(id, category, claim) {
  return {
    id, category, claim, sourceUrl: 'https://example.org/' + id, sourceType: 'Page', confidence: 0.8,
    vulnerability: 1, tier: 'low', reasons: ['because'], tips: ['lock it down'],
  };
}

const ranked = [
  row('home', 'home_area', 'Lives near Block 123.'),
  row('routine', 'routine', 'Runs most mornings.'),
  row('school', 'school', 'Studies at Orchard College.'),
];

function asFindings(rows) {
  return rows.map(({ id, category, claim, sourceUrl, sourceType, confidence }) => ({
    id, category, claim, sourceUrl, sourceType, confidence,
  }));
}

test('see new score reruns rank on the findings that are still open', () => {
  const before = rank(asFindings(ranked));
  assert.equal(rescoreLocked(ranked, []).score, before.score);
  const withoutHome = rescoreLocked(ranked, ['home']);
  const expected = rank(asFindings(ranked.filter(item => item.id !== 'home')));
  assert.equal(withoutHome.score, expected.score);
  assert.ok(withoutHome.score < before.score);
  assert.deepEqual(withoutHome.ranked.map(item => item.finding.id), expected.ranked.map(item => item.finding.id));
  assert.equal(rescoreLocked(ranked, ranked.map(item => item.id)).score, 0);
});
