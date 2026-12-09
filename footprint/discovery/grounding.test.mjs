import test from 'node:test';
import assert from 'node:assert/strict';
import { checkClaims } from './grounding.mjs';

const evidence = { source: 'Programme', url: 'https://example.org/credit', passage: 'Sam presented at the showcase.', attribution: 'The programme links to the speaker page.' };
const first = { id: 'showcase', claim: 'Sam presented at the showcase.', sources: [evidence], verifiedMs: 100 };
const second = { ...first, id: 'organiser', claim: 'Sam organised the event.' };

test('sends one batch with original evidence and attribution, then returns only supplied findings in input order', async () => {
  let calls = 0;
  const ask = async (instruction, { findings }) => {
    calls++;
    assert.match(instruction, /partially supported/);
    assert.equal(findings[0].sources[0].attribution, evidence.attribution);
    assert.equal(findings[0].sources[0].passage, evidence.passage);
    assert.deepEqual(findings.map(f => f.id), [first.id, second.id]);
    return '{"supportedIds":["showcase","showcase"]}';
  };
  const kept = await checkClaims([first, second], ask);
  assert.deepEqual(kept, [first]);
  assert.strictEqual(kept[0], first);
  assert.equal(calls, 1);
});

test('distinguishes empty selections from malformed responses and unrecognised IDs', async () => {
  assert.deepEqual(await checkClaims([first], async () => ({ supportedIds: [] })), []);
  for (const reply of ['invalid JSON', null, [], { supportedIds: 'showcase' },
    { supportedIds: ['showcase'], claim: 'replacement' }, { supportedIds: ['showcase', 'unknown'] }]) {
    await assert.rejects(checkClaims([first], async () => reply));
  }
});

test('bounds each call and rejects invalid or ambiguous input before sending evidence', async () => {
  let calls = 0;
  const ask = async () => { calls++; return { supportedIds: [] }; };
  assert.deepEqual(await checkClaims([], ask), []);
  for (const input of [[first, first], [{ ...first, sources: [] }], [{ ...first, id: '' }],
    [{ ...first, sources: [{ ...evidence, passage: 'x'.repeat(16_000) }] }]]) {
    await assert.rejects(checkClaims(input, ask));
  }
  assert.equal(calls, 0);
});
