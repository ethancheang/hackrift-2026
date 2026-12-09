import assert from 'node:assert/strict';
import test from 'node:test';
import { confirmedScoreNote, matchLabel } from './campus-receipt.js';

test('provisional rows are unconfirmed and unscored, and a sourced receipt with no direct finding says so', () => {
  assert.equal(matchLabel({ attribution: 'direct' }), 'Linked to the selected profile');
  assert.equal(matchLabel({ attribution: 'provisional' }), 'Not scored, unconfirmed match');
  const sourced = { sources: [{ url: 'https://example.org/work' }] };
  assert.equal(confirmedScoreNote({ findings: [{ attribution: 'provisional', ...sourced }], score: null }), 'No confirmed findings to score');
  assert.equal(confirmedScoreNote({ findings: [{ attribution: 'provisional', ...sourced }], score: 0 }), 'No confirmed findings to score');
  assert.equal(confirmedScoreNote({
    findings: [{ attribution: 'direct', ...sourced }, { attribution: 'provisional', ...sourced }],
    score: 5,
  }), '');
  assert.equal(confirmedScoreNote({ findings: [], score: null }), '');
});
