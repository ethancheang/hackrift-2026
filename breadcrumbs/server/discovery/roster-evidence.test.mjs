import assert from 'node:assert/strict';
import test from 'node:test';
import { rosterCandidateGroups, rosterEvidence } from './roster-evidence.mjs';

const name = 'Mira Vale';
const url = 'https://arts.example/roster';
const source = passage => ({ url, passage });
const role = 'Mira Vale is the programme director at Harbour Arts.';

test('reviewed roster sources preserve complete alternate bylines and separate names on the same page', () => {
  const name = 'Mira Jade Vale';
  const reversed = 'Vale Mira Jade';
  const reviewed = (byline, activity) => {
    const claim = byline + ' presented ' + activity + ' at Harbour Arts.';
    return { reviewedOriginal: true, category: 'project', claim, sources: [source(claim)] };
  };
  const arm = { findings: [reviewed(name, 'Lantern Loop'), reviewed(reversed, 'Paper Atlas'), reviewed('Mira Vale', 'Wrong Match')] };
  const groups = rosterCandidateGroups(arm, name, [name, reversed]);
  assert.equal(groups.length, 2);
  assert.deepEqual(groups.map(g => g.rows[0].sources[0].matchedName), [name, reversed]);
  assert.ok(groups.every(group => group.rows[0].sources[0].passage === group.rows[0].passage));
});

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
test('reviewed named biographies connect previously credited public roles across originals', () => {
  const url = 'https://civic.example/mira';
  const namePassage = 'Mira Vale, director of Harbour Arts';
  const original = (site, passage, link) => ({ reviewedOriginal: true, category: 'contribution',
    claim: passage, sources: [{ url: 'https://' + site + '.example/credit', passage, identityEvidence: {
      url, namePassage, ...link,
    } }] });
  const now = original('event', 'Mira Vale discussed Harbour Arts at the conference.',
    { sharedCredit: 'Harbour Arts', bioPassage: namePassage });
  const past = original('summit', 'Mira Vale spoke on behalf of City Histories.',
    { sharedCredit: 'City Histories', bioPassage: 'She previously directed City Histories.' });
  const linked = original('works', 'Mira Vale created the Tide Lines project.',
    { link: { label: 'Tide Lines', target: 'https://works.example/credit' } });
  const other = original('unknown', 'Mira Vale presented a different project.',
    { sharedCredit: 'Harbour Arts', bioPassage: namePassage });
  const collections = rosterCandidateGroups({ findings: [now, past, linked, other] }, name);
  assert.deepEqual(collections.map(group => group.rows.length), [3, 1]);
  assert.equal(collections[0].profile, null);
  assert.deepEqual(collections[0].rows[1].sources[0].identityEvidence, past.sources[0].identityEvidence);
  assert.equal(collections[1].rows[0].sources[0].identityEvidence, undefined);
  const mismatch = structuredClone(linked);
  mismatch.sources[0].identityEvidence.link.target = 'https://different.example/events';
  assert.equal(rosterCandidateGroups({ findings: [now, mismatch] }, name).length, 2);
  now.sources[0].memberUrl = 'https://github.com/mira';
  past.sources[0].memberUrl = 'https://github.com/another-mira';
  assert.equal(rosterCandidateGroups({ findings: [now, past, linked] }, name).length, 3);
});
test('the reviewed summary owns its matching automatic passage without importing a neighbouring credit', () => {
  const headline = 'Our team showcased a robotics project at the Harbour Festival. | ' + name;
  const neighbouring = name + ' built a different project for Paper Mill.';
  const summary = name + ' wrote about a team robotics project at the Harbour Festival.';
  const reviewed = { reviewedOriginal: true, category: 'project', claim: summary, sources: [{
    ...source(headline), memberUrl: 'https://github.com/mira-robotics',
  }] };
  const data = { matchesForReview: [source(headline), source(neighbouring)], findings: [reviewed] };
  const groups = rosterCandidateGroups(data, name, [name]);
  const known = groups.find(group => group.profile === reviewed.sources[0].memberUrl);
  assert.deepEqual(known.rows.map(row => row.passage), [summary]);
  assert.deepEqual(known.rows[0].sources.map(s => [s.passage, s.matchedName, s.url]), [[headline, name, url]]);
  assert.deepEqual(groups.filter(group => !group.profile).flatMap(group => group.rows.map(row => row.passage)), [neighbouring]);
});

test('an automatic named link survives review, and conflicting member links cannot transfer the citation', () => {
  const passage = name + ' built a robotics project at the Harbour Festival.';
  const claim = name + ' built a robotics project for a festival.';
  const member = 'https://github.com/mira-festival';
  const verified = { reviewedOriginal: true, category: 'project', claim, sources: [source(passage)] };
  const raw = { ...source(passage), profileLinks: [member] };
  const groups = rosterCandidateGroups({ matchesForReview: [raw], findings: [verified] }, name);
  assert.deepEqual(groups.map(group => [group.profile, group.rows.map(row => row.passage)]), [[member, [claim]]]);
  const conflict = { ...verified, sources: [{ ...source(passage), memberUrl: 'https://github.com/another-mira' }] };
  const separate = rosterCandidateGroups({ matchesForReview: [raw], findings: [conflict] }, name);
  assert.deepEqual(separate.map(group => [group.profile, group.rows.length]), [[member, 1], [conflict.sources[0].memberUrl, 1]]);
});
