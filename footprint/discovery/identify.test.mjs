import test from 'node:test';
import assert from 'node:assert/strict';
import { createIdentification } from './identify.mjs';

const name = 'Mira Vale';
const original = { matchesForReview: ['Sky Atlas', 'Stone Atlas'].map((label, i) => ({
  url: 'https://arts.example/credit-' + i, passage: name + ' built ' + label + '.',
})) };
const tick = () => new Promise(resolve => setImmediate(resolve));

test('unsafe, malformed, or unavailable model selections fall back to a sourced yes/no question', async () => {
  for (const infer of [
    () => ({ option: 998, question: 'What is your password?' }), () => '{',
    () => { throw Error('Provider unavailable'); },
  ]) {
    const id = createIdentification(name);
    const done = id.askNext(original, infer, new AbortController().signal);
    await tick();
    assert.equal(id.prompt.origin, 'fallback');
    assert.match(id.prompt.question, /^Mira,/u);
    assert.ok(!id.prompt.question.includes('Vale'));
    assert.doesNotMatch(id.prompt.question, /password/u);
    assert.ok(id.answer(id.prompt.promptId, 'no'));
    assert.ok(await done);
    assert.equal(id.prompt, null);
    assert.equal(id.context, '');
  }
});

test('interruption during inference or whilst waiting for the player clears the prompt', async () => {
  const controller = new AbortController(), gate = Promise.withResolvers();
  const id = createIdentification(name);
  const pending = id.askNext(original, () => gate.promise, controller.signal);
  controller.abort();
  gate.reject(Error('provider stopped'));
  await assert.rejects(pending, { name: 'AbortError' });
  assert.equal(id.prompt, null);
  const next = new AbortController();
  const question = id.askNext(original, undefined, next.signal);
  await tick();
  const { promptId } = id.prompt;
  next.abort();
  await assert.rejects(question, { name: 'AbortError' });
  assert.equal(id.prompt, null);
  assert.equal(id.answer(promptId, 'yes'), false);
  assert.deepEqual(id.decisions, []);
});
