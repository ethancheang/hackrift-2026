import test from 'node:test';
import assert from 'node:assert/strict';
import { createLiveDiscovery } from './session.mjs';

function authorised(sessionId = 'session-a') {
  const identity = { name: 'Sample Volunteer', profileUrl: 'https://www.linkedin.com/in/sample-volunteer/' };
  return { sessionId, binding: { ...identity, sessionId }, submitted: identity, optIn: true };
}

function controlled() {
  let finish, fail, events;
  const calls = [];
  const run = createLiveDiscovery((identity, callbacks) => {
    calls.push(identity);
    events = callbacks;
    return new Promise((resolve, reject) => { finish = resolve; fail = reject; });
  });
  return { run, calls, emit: f => events.onFinding(f), complete: () => finish(), fail: () => fail(Error('provider error')),
    aborted: () => events.signal.aborted };
}

const credit = () => ({ id: 'showcase', category: 'project', claim: 'Credited as a showcase exhibitor.',
  sources: [{ url: 'https://example.org/showcase', passage: 'Exhibition programme credit' }] });

test('the local name-only mode accepts only a bound name with consent and preserves the default game profile requirement', async () => {
  const input = authorised();
  input.binding.profileUrl = input.submitted.profileUrl = '';
  const calls = [];
  const provider = async identity => { calls.push(identity); };
  assert.throws(() => createLiveDiscovery(provider).start(input));
  const trial = createLiveDiscovery(provider, { identityMode: 'name-only' });
  for (const change of [{ optIn: false }, { binding: null }, { sessionId: 'wrong' }, { submitted: { name: 'Namesake', profileUrl: '' } }]) {
    assert.throws(() => trial.start({ ...input, ...change }));
  }
  assert.deepEqual(calls, []);
  const result = await trial.start(input);
  assert.deepEqual(calls, [input.submitted]);
  assert.equal(result.searchState, 'complete');
});

test('publishes neutral questions, delivers an answer once, and isolates expired prompts', async () => {
  const replies = [];
  const provider = async (_identity, { clarify }) => {
    replies.push(await clarify('Did you exhibit at the student showcase?'));
  };
  const first = createLiveDiscovery(provider);
  const complete = first.start(authorised());
  const firstPrompt = first.snapshot().pendingClarification;
  assert.equal(firstPrompt.question, 'Did you exhibit at the student showcase?');
  assert.equal(first.answer(firstPrompt.promptId, 'unknown'), false);
  assert.equal(first.answer(firstPrompt.promptId, 'yes'), true);
  assert.equal(first.answer(firstPrompt.promptId, 'yes'), false);
  assert.equal(first.snapshot().pendingClarification, null);
  await complete;

  const next = createLiveDiscovery(provider);
  const interrupted = next.start(authorised('session-b'));
  const nextId = next.snapshot().pendingClarification.promptId;
  assert.equal(next.answer(firstPrompt.promptId, 'yes'), false);
  next.end();
  assert.equal(next.answer(nextId, 'yes'), false);
  assert.equal((await interrupted).pendingClarification, null);
  assert.deepEqual(replies, ['yes', 'skip']);
});

test('only the exact host-bound pair can start a live run, once per session', async () => {
  const { run, calls, complete } = controlled();
  const input = authorised();
  for (const change of [{ optIn: false }, { binding: null }, { sessionId: '' }, { sessionId: 'wrong' },
    { submitted: { ...input.submitted, name: 'Namesake' } }, { submitted: { ...input.submitted, profileUrl: 'https://www.linkedin.com/in/other' } }]) {
    assert.throws(() => run.start({ ...input, ...change }));
  }
  assert.equal(calls.length, 0);
  assert.equal(run.snapshot(), null);
  const pending = run.start(input);
  const retry = run.start(input);
  assert.equal(run.snapshot().searchState, 'pending');
  assert.deepEqual(calls, [input.submitted]);
  assert.throws(() => run.start(authorised('session-b')));
  complete();
  const result = await pending;
  assert.equal(result.searchState, 'complete');
  assert.deepEqual(result.findings, []);
  result.findings.push('mutated');
  assert.deepEqual((await retry).findings, []);
  assert.equal((await run.start(input)).searchState, 'complete');
  assert.equal(calls.length, 1);
});

test('interruption preserves evidence, releases waiters, and ignores late findings or completion', async () => {
  const a = controlled(), b = controlled();
  const pending = a.run.start(authorised());
  const other = b.run.start(authorised('session-b'));
  const event = credit();
  a.emit(event);
  event.sources[0].passage = 'mutated';
  a.run.snapshot().findings[0].sources.length = 0;
  const result = a.run.interrupt();
  assert.equal(result.reason, 'interrupted');
  assert.equal(result.searchState, 'incomplete');
  assert.equal(result.findings[0].origin, 'live');
  assert.equal(result.findings[0].sources[0].passage, credit().sources[0].passage);
  assert.deepEqual(await pending, result);
  assert.ok(a.aborted());
  assert.deepEqual(a.run.interrupt(), result);
  a.emit({ ...event, id: 'late' });
  a.complete();
  await Promise.resolve();
  assert.deepEqual(a.run.snapshot(), result);
  b.complete();
  assert.deepEqual((await other).findings, []);
});

test('end freezes the debrief cut-off and a new session requires its own binding', async () => {
  const prior = controlled();
  const pending = prior.run.start(authorised());
  prior.emit(credit());
  assert.equal(prior.run.end().ended, true);
  assert.equal((await pending).reason, 'session-ended');
  assert.ok(prior.aborted());
  assert.throws(() => prior.run.start(authorised()));
  const next = controlled(), nextInput = authorised('session-b');
  assert.throws(() => next.run.start({ ...nextInput, binding: authorised().binding }));
  assert.equal(next.calls.length, 0);
  prior.emit({ ...credit(), id: 'late' });
  assert.equal(prior.run.end().findings.length, 1);
  const nextDone = next.run.start(nextInput);
  next.complete();
  await nextDone;
  assert.equal(next.run.end().searchState, 'complete');
});

test('provider failure retains evidence and cannot leak its raw exception', async () => {
  const box = controlled();
  const pending = box.run.start(authorised());
  box.emit(credit());
  box.fail();
  const state = await pending;
  assert.equal(state.reason, 'provider-failed');
  assert.equal(state.searchState, 'incomplete');
  assert.equal(state.findings.length, 1);
  assert.equal(state.mode, 'live');
  assert.equal(box.run.end().reason, 'provider-failed');
});

test('repeated evidence is idempotent and conflicting IDs preserve the existing claim', async () => {
  const box = controlled(), pending = box.run.start(authorised());
  box.emit(credit());
  box.emit(credit());
  box.emit({ ...credit(), sources: [{ url: 'https://example.org/exhibitors' }] });
  box.emit({ ...credit(), claim: 'Conflicting claim' });
  const result = await pending;
  assert.equal(result.reason, 'conflicting-finding');
  assert.equal(result.findings.length, 1);
  assert.equal(result.findings[0].sources.length, 2);
  assert.equal(result.findings[0].claim, credit().claim);
});

test('equivalent public excerpts from two pages keep the first spelling and both sources', async () => {
  const box = controlled();
  const done = box.run.start(authorised());
  box.emit(credit());
  box.emit({ ...credit(), claim: credit().claim.toUpperCase().replace(/\.$/, ''), category: 'contribution',
    sources: [{ url: 'https://example.org/festival', passage: 'Festival programme credit' }] });
  box.complete();
  const result = await done;
  assert.equal(result.searchState, 'complete');
  assert.equal(result.findings.length, 1);
  assert.equal(result.findings[0].claim, credit().claim);
  assert.equal(result.findings[0].sources.length, 2);
});
