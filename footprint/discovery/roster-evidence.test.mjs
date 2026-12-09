import assert from 'node:assert/strict';
import test from 'node:test';
import { rosterCandidateGroups, rosterEvidence } from './roster-evidence.mjs';

const name = 'Mira Vale';
const url = 'https://arts.example/roster';
const source = passage => ({ url, passage });
const role = 'Mira Vale is the programme director at Harbour Arts.';

test('roster review excludes data brokers, SEO questions, adjacent people, and biographical dates', () => {
  const rows = [
    source(role),
    { ...source(role), url: 'https://www.signalhire.com/directory/person' },
    source('Which event did Mira Vale participate in?'),
    source('Mira Vale image'),
    source('Dana Pine built an exhibition. Mira Vale appeared on the next line.'),
    source('Mira Vale graduated on 12 APR 1990.'),
    source('Mira Vale works for one employer on average.'),
  ];
  assert.deepEqual(rosterEvidence({ matchesForReview: rows }, name).matchesForReview, [rows[0]]);
});

test('a reviewed credit preserves the exact structured original separately from the named claim', () => {
  const passage = 'Mira Vale | Programme Director | Harbour Arts';
  const original = { reviewedOriginal: true, category: 'employer', claim: role, sources: [source(passage)] };
  const groups = rosterCandidateGroups({ findings: [original, original] }, name);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].rows.length, 1);
  assert.equal(groups[0].rows[0].passage, role);
  assert.deepEqual(groups[0].rows[0].sources, [{ url, source: 'arts.example', passage }]);
  for (const bad of [{ ...original, sources: [source('A Vale | Programme Director')] },
    { ...original, claim: 'Dana Pine is the programme director.' },
    { ...original, sources: [{ ...source(passage), url: 'https://contactout.com/record' }] }]) {
    assert.deepEqual(rosterCandidateGroups({ findings: [bad] }, name), []);
  }
});
