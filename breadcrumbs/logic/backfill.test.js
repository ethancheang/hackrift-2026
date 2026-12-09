import assert from 'node:assert/strict';
import { test } from 'node:test';
import { backfillQueue, exposureScore, revealQueue } from '../client/ui/flow.js';
import { FINDINGS } from '../data/persona.js';

const ids = queue => queue.map(finding => finding.id);

test('reveal queue stays the top three by harm, lowest first', () => {
  assert.deepEqual(ids(revealQueue(FINDINGS)), ['birthday', 'run-routine', 'home-block']);
  assert.deepEqual(ids(revealQueue(FINDINGS, ['home-block'])), ['bank-internship', 'birthday', 'run-routine']);
});

test('a no replaces the current slot with the next unused finding by harm', () => {
  const queue = revealQueue(FINDINGS);
  const filled = backfillQueue(queue, FINDINGS, { index: 1, skipped: ['run-routine'] });
  assert.deepEqual(ids(filled), ['birthday', 'bank-internship', 'home-block']);
  assert.equal(filled.length, queue.length);
  assert.equal(filled[1], FINDINGS.find(finding => finding.id === 'bank-internship'));
  assert.deepEqual(ids(queue), ['birthday', 'run-routine', 'home-block']);
});

test('another no on the stand-in walks down the harm order, then stops', () => {
  let queue = revealQueue(FINDINGS);
  const skipped = ['run-routine'];
  queue = backfillQueue(queue, FINDINGS, { index: 1, skipped });
  skipped.push('bank-internship');
  queue = backfillQueue(queue, FINDINGS, { index: 1, skipped });
  assert.deepEqual(ids(queue), ['birthday', 'futsal', 'home-block']);
  skipped.push('futsal');
  queue = backfillQueue(queue, FINDINGS, { index: 1, skipped });
  assert.deepEqual(ids(queue), ['birthday', 'studies', 'home-block']);
  const stopped = backfillQueue(queue, FINDINGS, { index: 1, skipped: [...skipped, 'studies'] });
  assert.equal(stopped, queue);
});

test('locked findings and findings still queued are not used to refill', () => {
  const queue = revealQueue(FINDINGS, ['home-block']);
  const filled = backfillQueue(queue, FINDINGS, {
    index: 2,
    locked: ['home-block'],
    skipped: ['run-routine'],
  });
  assert.deepEqual(ids(filled), ['bank-internship', 'birthday', 'futsal']);
  assert.equal(filled.length, 3);
});

test('a rejected finding is not brought back after it leaves the queue', () => {
  const findings = [
    { id: 'best', harm: 9 },
    { id: 'next', harm: 3 },
    { id: 'other', harm: 1 },
  ];
  const queue = [{ id: 'other', harm: 1 }];
  const filled = backfillQueue(queue, findings, { index: 0, skipped: ['best'] });
  assert.equal(filled[0].id, 'next');
});

test('higher harm wins even when that finding is later in the list', () => {
  const findings = [
    { id: 'low', harm: 2 },
    { id: 'high', harm: 6 },
    { id: 'queued', harm: 9 },
  ];
  const queue = [{ id: 'queued', harm: 9 }];
  const filled = backfillQueue(queue, findings, { index: 0, skipped: ['queued'] });
  assert.equal(filled[0].id, 'high');
  assert.equal(filled.length, queue.length);
});

test('equal harm keeps the original input order', () => {
  const findings = [
    { id: 'first', harm: 4 },
    { id: 'second', harm: 4 },
    { id: 'queued', harm: 9 },
  ];
  const queue = [{ id: 'queued', harm: 9 }];
  assert.equal(backfillQueue(queue, findings, { index: 0, skipped: ['queued'] })[0].id, 'first');
});

test('a short queue stays short, and a bad index leaves the queue alone', () => {
  const initial = [
    { id: 'a', harm: 1 },
    { id: 'b', harm: 3 },
  ];
  const findings = [...initial, { id: 'c', harm: 2 }];
  const queue = revealQueue(initial);
  assert.deepEqual(ids(queue), ['a', 'b']);
  const filled = backfillQueue(queue, findings, { index: 0, skipped: ['a'] });
  assert.deepEqual(ids(filled), ['c', 'b']);
  assert.equal(filled.length, queue.length);
  assert.equal(backfillQueue(filled, findings, { index: 4, skipped: ['c'] }), filled);
  assert.equal(backfillQueue(filled, findings, { index: -1, skipped: ['c'] }), filled);
});

test('exposure counts a delivered backfill and still drops the no', () => {
  const queue = revealQueue(FINDINGS);
  const filled = backfillQueue(queue, FINDINGS, { index: 1, skipped: ['run-routine'] });
  const answers = { birthday: 'yes', 'run-routine': 'no', 'bank-internship': 'yes' };
  const afterBirthday = exposureScore(filled.slice(0, 1), answers);
  const afterBackfill = exposureScore(filled.slice(0, 2), answers);
  assert.equal(afterBirthday, exposureScore([FINDINGS.find(finding => finding.id === 'birthday')]));
  assert.ok(afterBackfill > afterBirthday);
  assert.equal(afterBackfill, exposureScore([...filled.slice(0, 2), queue[1]], answers));
  assert.equal(exposureScore(filled.slice(0, 0), answers), 0);
});
