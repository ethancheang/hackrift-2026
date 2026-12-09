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
  const { state: first } = await send({ action: 'start', mode: 'fictional' });
  assert.equal(first.prompt.number, 1);
  const { state: second } = await send({ action: 'answer', promptId: first.prompt.id, text: 'Harbour Showcase' });
  assert.equal(second.prompt.origin, 'fictional');
  assert.equal((await send({ action: 'answer', promptId: first.prompt.id, text: 'Paper Atlas' })).ok, false);
  const { state: result } = await send({ action: 'answer', promptId: second.prompt.id, text: 'Lantern Loop' });
  assert.equal(result.sessionId, first.sessionId);
  assert.equal(result.findings.length, 3);
  const reviews = { [result.findings[0].id]: 'mine' };
  const { handoff } = await send({ action: 'review', reviews });
  assert.deepEqual(handoff.scoreInputs, []);
  assert.equal(handoff.findings[0].review, 'mine');
  assert.equal(handoff.findings[1].review, 'unreviewed');
  assert.equal((await send({ action: 'end' })).state.status, 'ended');
  assert.equal((await send({ action: 'review', reviews })).ok, false);
  child.stdin.end();
});
