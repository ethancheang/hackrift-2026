import assert from 'node:assert/strict';
import test from 'node:test';
import { confirmedScoreNote, matchLabel, receiptEmptyText, receiptStatusLabel } from './campus-receipt.js';
import { SEARCH_NOT_CONFIGURED } from '../../shared/search-status.js';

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

test('a missing provider is labelled apart from a search that found little', () => {
  assert.equal(SEARCH_NOT_CONFIGURED, 'Live search isn’t configured');
  for (const reason of ['exa-access-denied', 'adaption-not-configured']) {
    assert.equal(receiptStatusLabel({ status: 'incomplete', reason }), SEARCH_NOT_CONFIGURED);
    assert.match(receiptEmptyText({ status: 'incomplete', reason, mode: 'live' }), /Live search isn’t configured/);
  }
  assert.equal(receiptStatusLabel({ status: 'incomplete', reason: 'insufficient-sourced-reveals' }), 'Search incomplete');
  assert.match(receiptEmptyText({ status: 'incomplete', reason: 'insufficient-sourced-reveals', mode: 'live' }), /too few details/);
  assert.equal(receiptStatusLabel({ status: 'complete', reason: null }), 'Search complete');
});
