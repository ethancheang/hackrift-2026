import assert from 'node:assert/strict';
import test from 'node:test';
import { prioritisePersonalFindings } from './personal-review.mjs';
import { publishedWorkCredit } from './work-credit.mjs';

const finding = (claim, passage = claim, url = 'https://example.org/author') => ({
  claim, category: 'community', sources: [{ url, passage }],
});

test('a signed hobby credit can qualify while a vote request or someone else’s hobby stays in the audit', () => {
  const url = 'https://example.org/blog/classes';
  const name = 'Mira Vale';
  const credit = publishedWorkCredit({ url, passage: 'I took painting lessons last year. | Mira Vale' }, name);
  assert.equal(credit.category, 'anecdote');
  const rows = prioritisePersonalFindings([finding(credit.passage),
    finding('Mira Vale built a craft table and asked for votes.'),
    finding('Mira Vale never took painting lessons.'),
    finding('Mira Vale interviewed a friend who plays chess.')], name);
  assert.deepEqual(rows.map(row => row.personalReview.eligible), [true, false, false, false]);
  assert.equal(publishedWorkCredit({ url, passage: 'I heard my friend plays chess. | Mira Vale' }, name), null);
});

test('a public hobby ahead of a promoted hobby and an employment credit', () => {
  const role = finding('Mira Vale is a director at Harbour Arts.', 'Outside work another member plays chess.');
  const promoted = finding('Mira Vale plays chess.', 'Please vote for our club at the exhibition.');
  const hobby = finding('Mira Vale enjoys photography.', 'Mira Vale enjoys photography.', 'https://www.linkedin.com/in/example');
  const rows = prioritisePersonalFindings([role, promoted, hobby]);
  assert.deepEqual(rows.map(row => row.claim), [hobby.claim, promoted.claim, role.claim]);
  assert.deepEqual(rows.map(row => row.personalReview.priority), ['standard', 'lower', 'audit-only']);
  assert.equal(rows[2].personalReview.eligible, false);
  assert.equal(hobby.personalReview, undefined);
});

test('a sporting result and personal volunteering qualify independently of professional coverage', () => {
  const athletics = finding('World Athletics lists Mira Vale in the 100 m.', 'Mira VALE\n100m', 'https://worldathletics.org/athletes/test/example-12345');
  const service = finding('Mira Vale volunteered at a food bank.');
  const talk = finding('Mira Vale presented a talk about photography.');
  const work = finding('Mira Vale presented her personal project at a conference.');
  const rows = prioritisePersonalFindings([work, athletics, talk, service]);
  assert.deepEqual(rows.map(row => row.personalReview.priority), ['standard', 'standard', 'lower', 'audit-only']);
});
