import test from 'node:test';
import assert from 'node:assert/strict';
import { createIdentification } from './identify.mjs';
import { secondQuestion } from './question.mjs';

const hits = [
  { title: 'Orchard Zine Festival | Demo Speaker', text: 'A writer at the festival' },
  { title: 'Harbour Robotics Club | Demo Speaker', text: 'Contact private@example.org' },
];
const advance = () => new Promise(resolve => setImmediate(resolve));

test('Gemma can select a distinguishing theme without seeing or disclosing titles, names, or URLs', async () => {
  const id = createIdentification('Demo Speaker'), signal = new AbortController().signal;
  let called = 0;
  const infer = async (_instruction, data) => {
    called++;
    assert.deepEqual(data, { publicTopics: { publication: 1, club: 1, event: 1 }, creditCount: 2 });
    return '{"topic":"club"}';
  };
  const done = id.askOnce(hits, infer, signal);
  assert.equal(id.askOnce(hits, infer, signal), done);
  await advance();
  assert.equal(id.prompt.question, 'Which public group, if any, could you name to help identify your activities?');
  assert.deepEqual(id.summary, { mode: 'tailored', topic: 'club', outcome: 'awaiting-answer' });
  assert.ok(id.answer(id.prompt.promptId, 'context', 'Westbridge Library'));
  assert.equal(await done, 'Westbridge Library');
  assert.equal(id.context, 'Westbridge Library');
  assert.deepEqual(id.summary, { mode: 'tailored', topic: 'club', outcome: 'answered' });
  assert.equal(id.askOnce(hits, infer, signal), done);
  assert.equal(called, 1);
});

test('unrecognised topics, malformed replies, failed requests, and empty credits each deliver one open question', async () => {
  for (const [results, infer, reason] of [
    [hits, async () => ({ topic: 'project' }), 'invalid-selection'],
    [hits, async () => ({ topic: '__proto__', question: 'Is it Harbour Robotics Club?' }), 'invalid-selection'],
    [hits, async () => '{ not JSON', 'invalid-selection'],
    [hits, async () => null, 'invalid-selection'],
    [hits, async () => { throw Error('provider error'); }, 'model-unavailable'],
    [[], async () => assert.fail('No themes should need a model call'), 'no-topic-evidence'],
  ]) {
    const id = createIdentification();
    const done = id.askOnce(results, infer, new AbortController().signal);
    await advance();
    const prompt = id.prompt;
    assert.equal(prompt.mode, 'fallback');
    assert.equal(prompt.question, 'What public project, group, or event could help distinguish you from someone with the same name?');
    assert.equal(id.answer('expired', 'context', 'Example Project'), false);
    assert.equal(id.answer(prompt.promptId, 'context', 'None'), true);
    assert.equal(id.answer(prompt.promptId, 'context', 'Example Project'), false);
    assert.equal(await done, '');
    assert.deepEqual(id.summary, { mode: 'fallback', reason, outcome: 'inconclusive' });
  }
});

test('interruption during inference or the fallback question never produces another prompt', async () => {
  const controller = new AbortController(), gate = Promise.withResolvers();
  const id = createIdentification(), done = id.askOnce(hits, () => gate.promise, controller.signal);
  controller.abort();
  gate.reject(Error('provider stopped'));
  await assert.rejects(done, { name: 'AbortError' });
  assert.equal(id.prompt, null);

  const waiting = createIdentification(), next = new AbortController();
  const question = waiting.askOnce([], async () => ({}), next.signal);
  await advance();
  const prompt = waiting.prompt;
  next.abort();
  assert.equal(waiting.prompt, null);
  assert.equal(waiting.answer(prompt.promptId, 'context', 'Example Project'), false);
  await assert.rejects(question, { name: 'AbortError' });
  assert.equal(waiting.summary.outcome, 'interrupted');
});

test('unsafe, leading, or malformed model wording falls back without leaking a suggested answer', async () => {
  const fallback = 'What other project, group, or event would I see alongside your name?';
  for (const question of ['Which project was called Paper Atlas?', 'Did you attend last year?', 'What is your address?',
    'Which event did you attend? What was the title?', 'Which city do you live in?', null]) {
    const reply = await secondQuestion(fallback, async () => ({ question }), new AbortController().signal);
    assert.deepEqual(reply, { question: fallback, origin: 'fallback' });
    const id = createIdentification(), done = id.askOnce(hits, async () => ({ question, topic: 'club' }), new AbortController().signal);
    await advance();
    assert.equal(id.prompt.origin, 'fallback');
    assert.doesNotMatch(id.prompt.question, /Paper Atlas|address|city/u);
    id.answer(id.prompt.promptId, 'skip', '');
    await done;
  }
});

test('a second question about distinct roles stays on that topic after a shared event answer', async () => {
  const guide = 'What activity or role were you involved in there?';
  const signal = new AbortController().signal;
  for (const [wording, expected] of [
    ['Which role did you have there?', 'model'], ['Which event did you attend?', 'fallback'],
  ]) {
    const reply = await secondQuestion(guide, async (_instruction, input) => {
      assert.deepEqual(input.topics, ['activity']);
      return { question: wording };
    }, signal);
    assert.deepEqual(reply, { question: expected === 'model' ? wording : guide, origin: expected });
  }
});
