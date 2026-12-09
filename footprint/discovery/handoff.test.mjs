import assert from 'node:assert/strict';
import test from 'node:test';
import { prepareHandoff } from './handoff.mjs';

const credit = { id: 'credit-1', category: 'talk', claim: 'Mira Vale presented Lantern Loop.',
  attribution: 'provisional', sources: [{ url: 'https://festival.example/programme', source: 'Festival programme',
    passage: 'Mira Vale presented Lantern Loop.' }] };
const state = { sessionId: 'test-run', status: 'complete', mode: 'live', findings: [credit] };

test('only an explicitly accepted live finding enters the score hand-off', () => {
  for (const verdict of ['wrong-person', 'unsure', undefined]) {
    const output = prepareHandoff(state, verdict ? { 'credit-1': verdict } : {});
    assert.deepEqual(output.scoreInputs, []);
    assert.equal(output.findings[0].review, verdict ?? 'unreviewed');
  }
  const reviewed = { 'credit-1': 'mine' };
  const output = prepareHandoff({ ...state, status: 'incomplete' }, reviewed);
  assert.deepEqual(output.scoreInputs, [{
    id: credit.id, category: 'other', discoveryCategory: 'talk', claim: credit.claim,
    sourceUrl: credit.sources[0].url, sourceType: 'Festival programme',
    confidence: 1, confidenceBasis: 'player-confirmed', sources: credit.sources,
  }]);
  assert.equal(output.findings[0].attribution, 'provisional');
  assert.ok(output.findings[0].eligibleForScoring);
  assert.deepEqual(prepareHandoff({ ...state, mode: 'fictional' }, reviewed).scoreInputs, []);
  assert.deepEqual(prepareHandoff({ ...state, findings: [{ ...credit, sources: [] }] }, reviewed).scoreInputs, []);
});

test('review decisions cannot add a finding, supply its evidence, or resolve a pending question', () => {
  assert.throws(() => prepareHandoff(state, { foreign: 'mine' }), /Unknown/);
  assert.throws(() => prepareHandoff(state, { 'credit-1': 'yes' }), /Unknown/);
  assert.throws(() => prepareHandoff({ ...state, status: 'question' }), /Finish/);
});

test('a confirmed school or employer credit retains its category for scoring', () => {
  for (const [category, claim] of [
    ['employer', 'Mira Vale works at Lantern Studio.'],
    ['school', 'Mira Vale studied at Harbour University.'],
  ]) {
    const finding = { ...credit, category, claim, sources: [{ ...credit.sources[0], passage: claim }] };
    const { scoreInputs } = prepareHandoff({ ...state, findings: [finding] }, { [finding.id]: 'mine' });
    assert.equal(scoreInputs[0].category, category);
    assert.equal(scoreInputs[0].claim, claim);
  }
});
