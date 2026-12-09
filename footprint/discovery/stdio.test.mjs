import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

test('the notebook bridge handles stale replies, per-finding review, and ending a session', { timeout: 10000 }, async t => {
  const entry = fileURLToPath(new URL('./stdio.mjs', import.meta.url));
  const child = spawn(process.execPath, [entry], { stdio: ['pipe', 'pipe', 'inherit'], windowsHide: true });
  t.after(() => child.kill());
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  async function send(command) {
    child.stdin.write(JSON.stringify(command) + '\n');
    const { done, value } = await lines.next();
    assert.equal(done, false);
    return JSON.parse(value);
  }

  assert.equal((await send({ action: 'start', mode: 'live', name: 'Mira Vale', consent: false })).ok, false);
  const partial = await send({ action: 'start', mode: 'live', consent: true, name: 'Mira Vale', givenName: 'Mira' });
  assert.match(partial.error, /family name/u);
  const { state: first } = await send({ action: 'start', mode: 'fictional',
    firstName: 'Mira', lastName: 'Vale', nameOrder: 'family-first' });
  assert.equal(first.name, 'Mira Vale');
  assert.match(first.prompt.question, /^Mira,/u);
  assert.ok(!first.prompt.question.includes('Vale'));
  assert.equal(first.prompt.number, 1);
  const unclear = await send({ action: 'answer', promptId: first.prompt.id, text: 'Not sure' });
  assert.equal(unclear.ok, false);
  assert.match(unclear.error, /yes or no/u);
  const { state: result } = await send({ action: 'answer', promptId: first.prompt.id, text: 'yes' });
  assert.equal((await send({ action: 'answer', promptId: first.prompt.id, text: 'no' })).ok, false);
  const { audit } = await send({ action: 'audit' });
  assert.equal(audit.questions[0].answer, 'yes');
  assert.equal(audit.filteredOut.length, 1);
  assert.equal(result.sessionId, first.sessionId);
  assert.equal(result.findings.length, 3);
  const reviews = { [result.findings[0].id]: 'mine' };
  const { handoff } = await send({ action: 'review', reviews });
  assert.deepEqual(handoff.scoreInputs, []);
  assert.equal(handoff.findings[0].review, 'mine');
  assert.equal(handoff.findings[1].review, 'unreviewed');
  assert.equal((await send({ action: 'end' })).state.status, 'ended');
  assert.equal((await send({ action: 'review', reviews })).ok, false);
  const reversed = await send({ action: 'start', mode: 'fictional',
    firstName: 'Vale', lastName: 'Mira' });
  assert.equal(reversed.state.name, 'Vale Mira');
  assert.equal(reversed.state.prompt, null);
  assert.deepEqual(reversed.state.findings, []);
  await send({ action: 'end' });
  const { state: review } = await send({ action: 'start', mode: 'fictional', firstName: 'Mira', lastName: 'Vale', reviewFocus: 'personal' });
  const { state: personal } = await send({ action: 'answer', promptId: review.prompt.id, text: 'yes' });
  assert.deepEqual(personal.findings.map(row => row.category), ['interest', 'project', 'project']);
  child.stdin.end();
});
