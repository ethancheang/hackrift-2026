import assert from 'node:assert/strict';
import test from 'node:test';
import { mergeRoleCandidates } from './role-candidates.mjs';

const name = 'Mira Vale';
function candidate(claim, original, site, profile = null) {
  return { profile, rows: [{ passage: claim, verified: true, category: 'employer',
    sources: [{ url: 'https://' + site + '.example/credit', passage: original }] }] };
}
const first = candidate('Mira Vale spoke at the conference.', 'Mira Vale, Director Sustainability at NCS', 'conference');
const second = candidate('Mira Vale is the sustainability director at NCS Group.',
  'Mira Vale is the Sustainability Director at NCS Group.', 'company', 'https://github.com/mira');
test('explicit named role and employer connect distinct originals, including structured cards', () => {
  const third = candidate(second.rows[0].passage, 'Mira Vale | Director of Sustainability | NCS Group', 'summit');
  const [merged, other] = mergeRoleCandidates([first, second, third], name);
  assert.equal(other, undefined);
  assert.equal(merged.profile, second.profile);
  assert.deepEqual(merged.rows.map(row => row.sources.length), [1, 2]);
  assert.equal(merged.rows[0].passage, first.rows[0].passage);
  assert.equal(merged.rows[1].sources[1].passage, third.rows[0].sources[0].passage);
});
test('conflicting member profiles, missing titles, unrelated speakers, and different employers remain separate', () => {
  const conflict = { ...first, profile: 'https://github.com/other-mira' };
  assert.equal(mergeRoleCandidates([first, second, conflict], name).length, 3);
  for (const [credit, other] of [
    ['Mira Vale, Director Sustainability at NCX', first],
    ['Mira Vale, Software Director at NCS', first],
    ['Mira Vale is not the Sustainability Director at NCS Group.', first],
    ['Dana Pine, Director Sustainability at NCS, thanked Mira Vale.', first],
    ['Mira Vale, Director at NCS', candidate('Mira Vale was present.', 'Mira Vale, Director at NCS', 'third')],
    ['Mira Vale, Senior Manager at NCS', candidate('Mira Vale was present.', 'Mira Vale, Senior Manager at NCS', 'third')],
  ]) assert.equal(mergeRoleCandidates([candidate('Mira Vale was present.', credit, 'unknown'), other], name).length, 2);
});
test('a shared page or an unlinked bridge between opposing member profiles cannot merge them', () => {
  const card = candidate('Mira Vale supplied a second credit.', 'Mira Vale, Director of Sustainability at NCS', 'conference');
  assert.equal(mergeRoleCandidates([first, card], name).length, 2);
  const other = candidate('Mira Vale has a software management credit.',
    'Mira Vale, Software Manager at Harbour Arts', 'arts', 'https://github.com/mira-two');
  const bridge = { ...first, rows: [...first.rows, ...candidate('Mira Vale coordinated software.',
    'Mira Vale, Software Manager at Harbour Arts', 'guest').rows] };
  assert.deepEqual(mergeRoleCandidates([bridge, second, other], name), [bridge, second, other]);
});

test('equivalent roles under one original byline stay separate from a differently ordered name', () => {
  const byline = 'Vale Mira';
  const under = site => {
    const passage = byline + ', Director Sustainability at NCS';
    const group = candidate(passage, passage, site);
    group.rows[0].sources[0].matchedName = byline;
    return group;
  };
  const merged = mergeRoleCandidates([under('event'), first, under('speaker')], name);
  assert.deepEqual(merged.map(group => group.rows[0].sources.length), [2, 1]);
  assert.equal(merged[1], first);
});
