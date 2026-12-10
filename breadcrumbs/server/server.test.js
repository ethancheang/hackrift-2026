import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

function freePort() {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });
}

test('the server names missing provider variables once at startup', async () => {
  const port = await freePort();
  const env = { ...process.env, PORT: String(port), BREADCRUMBS_ENV_FILE: '/tmp/breadcrumbs-missing.env' };
  delete env.EXA_API_KEY;
  delete env.ADAPTION_API_KEY;
  delete env.ELEVENLABS_API_KEY;
  const child = spawn(process.execPath, ['server/server.js'], {
    cwd: fileURLToPath(new URL('..', import.meta.url)),
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  child.stdout.on('data', chunk => { output += chunk; });
  child.stderr.on('data', chunk => { output += chunk; });
  const finished = once(child, 'exit');
  let timer;
  const started = await Promise.race([
    (async () => {
      while (!output.includes('Missing environment variables:')) {
        if (child.exitCode !== null) return output;
        await new Promise(resolve => setTimeout(resolve, 20));
      }
      return output;
    })(),
    new Promise(resolve => { timer = setTimeout(() => resolve(output), 8000); }),
  ]);
  clearTimeout(timer);
  child.kill();
  await finished;
  const lines = started.split('\n').filter(line => line.startsWith('Missing environment variables:'));
  assert.deepEqual(lines, ['Missing environment variables: EXA_API_KEY, ADAPTION_API_KEY, ELEVENLABS_API_KEY'], started);
});
