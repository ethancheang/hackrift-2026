import assert from 'node:assert/strict';
import test from 'node:test';
import { publicClue, publicClueTitle } from './context-credit.mjs';
import { rankSources } from './ranking.mjs';

const name = 'Mira Example';
const source = (id, passage, verdict = 'unreviewed') => ({ id, url: 'https://example.org/' + id, passage, verdict });

test('uses only a distinctive public title supplied by the volunteer', () => {
  const conversational = 'I worked on the Harbour Robot project.';
  assert.equal(publicClueTitle(conversational, name), 'Harbour Robot');
  assert.equal(publicClue(conversational, name), 'harbour robot');
  assert.equal(publicClue('My team was called Café Étoile', name), 'café étoile');
  assert.equal(publicClueTitle('I joined 星河社', name), '星河社');
  for (const answer of [null, 'Mira Example', 'the university project', 'No, Harbour Robot',
    'my email is someone@example.org', '12 Example Road', 'see example.org', 'my password is secret']) {
    assert.equal(publicClue(answer, name), '');
  }
  for (const answer of ['I cannot remember', 'I think so.', 'Perhaps', 'To be honest, I forgot', 'My full name is Mira Example']) {
    assert.equal(publicClue(answer, name), '');
  }
  assert.equal(publicClueTitle('Perhaps Tomorrow Festival', name), 'Perhaps Tomorrow Festival');
});

test('extracts conversational event and project titles without turning refusals or dates into clues', () => {
  for (const answer of ['I attended Harbour Showcase', 'I recently attended the Harbour Showcase.',
    'I went to Harbour Showcase', 'I recently went to Harbour Showcase']) {
    assert.equal(publicClueTitle(answer, name), 'Harbour Showcase');
  }
  assert.equal(publicClueTitle('It was called Lantern Loop.', name), 'Lantern Loop');
  for (const answer of ['I never went to Harbour Showcase', 'It was called my phone number 12345678',
    'I went to 14 March 1998.', 'It was called March 14, 1998.', 'I recently attended', 'It was called']) {
    assert.equal(publicClueTitle(answer, name), '');
  }
});

test('a separate actor’s activity does not outrank a direct credit for the reviewer', () => {
  const matched = rankSources([
    source('elsewhere', 'Mira Example chaired the meeting and Pat Jones built Harbour Robot.'),
    source('shared-verbs', 'Mira Example designed and presented Harbour Robot.'),
    source('independent', 'Mira Example watched Pat Jones present Harbour Robot.'),
  ], name, 'Harbour Robot');
  assert.deepEqual(matched.map(m => [m.id, m.rankTier]), [
    ['shared-verbs', 'same-clause'], ['elsewhere', 'elsewhere'], ['independent', 'elsewhere'],
  ]);
});

test('orders exact and weaker textual evidence independently of verdicts and URLs', () => {
  const originals = [
    source('harbour-robot', 'Mira Example attended the exhibition.', 'correct'),
    source('elsewhere', 'Mira Example gave a talk. Another speaker built Harbour Robot.', 'correct'),
    source('terms', 'Mira Example built a robot for the harbour workshop.'),
    source('phrase', 'Mira Example presented Harbour Robot.', 'wrong-person'),
    source('also', '[Mira Example](https://example.org/person) worked on HARBOUR ROBOT.'),
    source('partial-name', 'Mira presented Harbour Robot.'),
  ];
  const ranked = rankSources(originals, name, 'I worked on the Harbour Robot project.');
  assert.deepEqual(ranked.map(m => [m.id, m.rank, m.rankTier]), [
    ['phrase', 1, 'same-clause'], ['also', 2, 'same-clause'], ['terms', 3, 'nearby-terms'],
    ['elsewhere', 4, 'elsewhere'], ['harbour-robot', 5, 'name-only'],
  ]);
  assert.deepEqual(originals.map(m => m.rank), Array(originals.length).fill(undefined));
  assert.deepEqual(rankSources(originals.map(m => ({ ...m, verdict: 'unreviewed' })), name, 'Harbour Robot')
    .map(m => m.id), ranked.map(m => m.id));
});

test('ignores negated, hidden, URL-only, and partial-word clue matches', () => {
  const matches = [
    'Mira Example never worked on Harbour Robot.',
    'Mira Example built a harbour robotarium.',
    'Mira Example built a boat [here](https://example.org/harbour-robot).',
    'Mira Example built a boat <span title="Harbour Robot">here</span>.',
  ].map((passage, id) => source(String(id), passage));
  assert.ok(rankSources(matches, name, 'Harbour Robot').every(m => m.rankTier === 'name-only'));
});

test('missing answers and tied evidence preserve the original order and ignore unknown recorded tiers', () => {
  const matches = ['first', 'second', 'third'].map(id => source(id, 'Mira Example published an account.'));
  const prior = { first: 'name-only', second: 'same-clause', third: -42, omitted: 'same-clause' };
  assert.deepEqual(rankSources(matches, name, '', prior).map(m => [m.id, m.rankTier]), [
    ['second', 'same-clause'], ['first', 'name-only'], ['third', 'no-clue'],
  ]);
  assert.deepEqual(rankSources(matches, name, undefined, null).map(m => m.id), ['first', 'second', 'third']);
  assert.deepEqual(rankSources(matches, name, 'Harbour Robot', prior).map(m => m.rankTier), Array(3).fill('name-only'));
});

test('a year of birth cannot affect a ranking or become a public follow-up query', () => {
  const matches = [source('recent', 'Mira Example presented at the 2021 event.'),
    source('earlier', 'Mira Example presented at the 1998 event.')];
  for (const reply of ['Mira Example was born in 1998.', 'DOB 1998', 'my year of birth is 1998',
    '14 March 1998', 'March 14, 1998', '1998']) {
    assert.equal(publicClueTitle(reply, name), '');
    assert.deepEqual(rankSources(matches, name, reply).map(m => [m.id, m.rankTier]), [
      ['recent', 'no-clue'], ['earlier', 'no-clue'],
    ]);
  }
  assert.equal(publicClueTitle('Solar Fair 1998', name), 'Solar Fair 1998');
});
