import { createInterface } from 'node:readline';
import { prepareHandoff } from './handoff.mjs';
import { loadDiscoverySettings } from './settings.mjs';
import { createSearchSession } from './workflow.mjs';

// One process owns one reviewer's session. Emit a single response per request.
const input = createInterface({ input: process.stdin, crlfDelay: Infinity });
let session, inputClosed = false;

async function dispatch(command) {
  if (!command || typeof command !== 'object' || Array.isArray(command)) throw Error('Supply a JSON command.');
  if (command.action === 'start') {
    if (session && session.snapshot().status !== 'ended') throw Error('End the current session before starting another.');
    const mode = command.mode ?? 'live';
    const { name, firstName, middleName, lastName, givenName, familyName, consent, confirmedSourceUrls, reviewFocus } = command;
    const next = createSearchSession({ name, firstName, middleName, lastName, givenName, familyName, consent, mode, confirmedSourceUrls, reviewFocus });
    if (mode === 'live') await loadDiscoverySettings();
    session = next;
    if (inputClosed) session.end();
    else session.start();
    return { state: await session.waitForInput() };
  }
  if (!session) throw Error('Start a session first.');
  switch (command.action) {
    case 'answer':
      if (typeof command.text !== 'string' || !session.answer(command.promptId, command.text)) {
        throw Error('Supply the current prompt ID and answer yes or no.');
      }
      return { state: await session.waitForInput() };
    case 'audit':
      return { audit: session.reviewEvidence() };
    case 'review':
      return { handoff: prepareHandoff(session.snapshot(), command.reviews) };
    case 'end':
      session.end();
      return { state: session.snapshot() };
    default:
      throw Error('Unknown search action.');
  }
}

input.once('close', () => { inputClosed = true; session?.end(); });
for await (const line of input) {
  let response;
  try {
    if (Buffer.byteLength(line) > 4096) throw Error('Search command exceeds 4 KiB.');
    let command;
    try { command = JSON.parse(line); } catch { throw Error('Invalid JSON command.'); }
    response = { ok: true, ...await dispatch(command) };
  } catch (error) {
    response = { ok: false, error: error.message };
  }
  process.stdout.write(JSON.stringify(response) + '\n');
}
