import assert from 'node:assert/strict';
import test from 'node:test';
import { receiptEmptyText, receiptStatusLabel } from './campus-receipt.js';
import { SEARCH_NOT_CONFIGURED } from '../../shared/search-status.js';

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
