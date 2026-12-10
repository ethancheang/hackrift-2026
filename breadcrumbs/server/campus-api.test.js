import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import test from 'node:test';
import { createCampusHandler } from './campus-api.js';
import { createGuidedDiscovery } from './discovery/guided.mjs';
import { createSearchSession } from './discovery/workflow.mjs';
import { SEVERITY, TIPS } from '../logic/rank.js';
import { spokenCampusLine } from '../shared/spoken-line.js';

async function startServer(t, options) {
  const campus = createCampusHandler({ allowFictional: true, ...options });
  const server = createServer((req, res) => campus(req, res, req.url === '/api/tts' ? req.url : '/api/campus/' + req.url.slice(1)));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = 'http://127.0.0.1:' + server.address().port;
  return async function request(path, { body, sessionId, origin } = {}) {
    const headers = {};
    if (sessionId) headers['x-campus-session'] = sessionId;
    if (origin) headers.origin = origin;
    if (body !== undefined) headers['content-type'] = 'application/json';
    const response = await fetch(base + '/' + path, {
      headers,
      ...(body !== undefined && { method: 'POST', body: JSON.stringify(body) }),
    });
    assert.equal(response.headers.get('cache-control'), 'no-store');
    const data = response.headers.get('content-type') === 'audio/mpeg' ? await response.text() : await response.json();
    return { status: response.status, data };
  };
}

async function nextState(request, sessionId) {
  for (let attempt = 0; attempt < 50; attempt++) {
    const { status, data } = await request('state', { sessionId });
    assert.equal(status, 200);
    if (data.status !== 'searching') return data;
    await delay(10);
  }
  assert.fail('The session did not leave the searching state.');
}

test('the campus API plays a fictional question and creates a source receipt without verdicts', async t => {
  const request = await startServer(t);
  const start = await request('start', { body: { mode: 'fictional' } });
  assert.equal(start.status, 201);
  const { sessionId } = start.data;
  assert.equal((await request('state')).status, 404);
  assert.equal((await request('state', { sessionId: randomUUID() })).status, 404);
  let state = await nextState(request, sessionId);
  assert.equal(state.status, 'question');
  assert.equal(state.prompt.number, 1);
  const firstId = state.prompt.id;
  assert.equal((await request('answer', { sessionId, body: { promptId: firstId, answer: 'skip' } })).status, 409);
  const answered = await request('answer', { sessionId, body: { promptId: firstId, answer: 'yes' } });
  assert.equal(answered.status, 200);
  assert.equal((await request('answer', { sessionId, body: { promptId: firstId, answer: 'yes' } })).status, 409);
  state = await nextState(request, sessionId);
  if (state.status === 'question') {
    assert.equal(state.prompt.number, 2);
    await request('answer', { sessionId, body: { promptId: state.prompt.id, answer: 'yes' } });
    state = await nextState(request, sessionId);
  }
  assert.equal(state.status, 'complete');
  assert.ok(state.findings.some(row => row.line.includes('Mira')));
  assert.deepEqual(state.notes, []);
  const receipt = await request('end', { sessionId, body: {} });
  assert.equal(receipt.status, 200);
  assert.equal(receipt.data.mode, 'fictional');
  assert.equal(receipt.data.score, null);
  assert.equal(receipt.data.band, null);
  assert.deepEqual(receipt.data.ranked, []);
  assert.ok(receipt.data.findings.every(row => row.sources.every(source => source.url.startsWith('fixture:'))));
  assert.ok(receipt.data.findings.length >= state.findings.length);
  assert.equal((await request('state', { sessionId })).status, 404);
});

test('live sessions require consent, respect capacity, and cancel when ended while searching', async t => {
  const ended = [];
  let loadCount = 0;
  const request = await startServer(t, {
    maxLiveSessions: 1,
    loadSettings: () => { loadCount++; },
    createSession(input) {
      const sessionId = randomUUID();
      assert.equal(input.firstName, 'Mira');
      assert.equal(input.lastName, 'Vale');
      return {
        start() {},
        snapshot: () => ({ sessionId, mode: input.mode, status: 'searching', reason: null, prompt: null, findings: [] }),
        end: () => { ended.push(sessionId); },
      };
    },
  });
  const body = { firstName: 'Mira', lastName: 'Vale', consent: true, mode: 'live' };
  assert.equal((await request('start', { body: { ...body, consent: false } })).status, 400);
  assert.equal((await request('start', { body, origin: 'https://outside.example' })).status, 403);
  assert.equal(loadCount, 0);
  const { data } = await request('start', { body });
  assert.equal(data.status, 'searching');
  assert.equal((await request('start', { body })).status, 429);
  const stopped = await request('end', { sessionId: data.sessionId, body: {} });
  assert.deepEqual(stopped.data, {
    sessionId: data.sessionId, mode: 'live', status: 'interrupted', reason: 'player-ended',
    findings: [], score: null, band: null, ranked: [],
  });
  assert.deepEqual(ended, [data.sessionId]);
  const restarted = await request('start', { body });
  assert.equal(restarted.status, 201);
  assert.equal(loadCount, 1);
  await request('end', { sessionId: restarted.data.sessionId, body: {} });
});

test('a live receipt omits excluded and unsupported sources and estimates from direct attribution only', async t => {
  const sessionId = randomUUID();
  const direct = {
    id: 'school', category: 'school', claim: 'Mira Vale studies at Orchard College.', attribution: 'direct', line: '',
    sources: [{ url: 'https://example.org/school', source: 'College', passage: 'Mira Vale studies at Orchard College.' }],
  };
  const possible = {
    id: 'employer', category: 'employer', claim: 'Mira Vale works at Harbour Studio.', attribution: 'provisional', line: '',
    sources: [{ url: 'https://example.org/work', source: 'Studio', passage: 'Mira Vale works at Harbour Studio.' }],
  };
  const unsupported = { ...direct, id: 'unsafe', sources: [{ ...direct.sources[0], url: 'http://example.org/school' }] };
  const request = await startServer(t, {
    loadSettings() {},
    createSession: () => ({
      start() {},
      end() {},
      snapshot: () => ({ sessionId, mode: 'live', status: 'complete', reason: null, prompt: null, findings: [possible] }),
      reviewEvidence: () => ({
        findings: [direct, possible, unsupported],
        filteredOut: [{ ...direct, id: 'other-namesake' }],
        selfExposures: [{ kind: 'email' }],
      }),
    }),
  });
  const start = await request('start', { body: { firstName: 'Mira', lastName: 'Vale', consent: true } });
  assert.deepEqual(start.data.findings.map(finding => finding.id), ['employer']);
  const { data } = await request('end', { sessionId, body: {} });
  assert.deepEqual(data.findings.map(finding => finding.id), ['school', 'employer']);
  assert.equal(data.score, 5);
  assert.equal(data.band, 'low');
  assert.deepEqual(data.ranked, [{
    id: 'school',
    vulnerability: 32,
    tier: 'low',
    reasons: [SEVERITY.school.rationale],
    tips: [...TIPS.school],
    category: 'school',
    claim: 'Mira Vale studies at Orchard College.',
    sourceUrl: 'https://example.org/school',
    sourceType: 'College',
    confidence: 0.8,
  }]);
  assert.deepEqual(Object.keys(data), ['sessionId', 'mode', 'status', 'reason', 'findings', 'score', 'band', 'ranked']);
  assert.deepEqual(Object.keys(data.ranked[0]), [
    'id', 'vulnerability', 'tier', 'reasons', 'tips', 'category', 'claim', 'sourceUrl', 'sourceType', 'confidence',
  ]);
});

test('provisional findings stay on the receipt and are not given a score', async t => {
  const sessionId = randomUUID();
  const possible = {
    id: 'employer', category: 'employer', claim: 'Mira Vale works at Harbour Studio.', attribution: 'provisional', line: '',
    sources: [{ url: 'https://example.org/work', source: 'Studio', passage: 'Mira Vale works at Harbour Studio.' }],
  };
  const request = await startServer(t, {
    loadSettings() {},
    createSession: () => ({
      start() {},
      end() {},
      snapshot: () => ({ sessionId, mode: 'live', status: 'complete', reason: null, prompt: null, findings: [possible] }),
      reviewEvidence: () => ({ findings: [possible] }),
    }),
  });
  await request('start', { body: { firstName: 'Mira', lastName: 'Vale', consent: true } });
  const { data } = await request('end', { sessionId, body: {} });
  assert.equal(data.findings[0].attribution, 'provisional');
  assert.equal(data.findings[0].sources.length, 1);
  assert.equal(data.score, null);
  assert.notEqual(data.score, 0);
});

test('speech requires a current campus line and an approved voice before calling the provider', async t => {
  const seen = [];
  const request = await startServer(t, {
    voices: ['approved-voice'],
    synthesise: async args => {
      seen.push(args);
      return Buffer.from('fixture audio');
    },
  });
  const { data: { sessionId } } = await request('start', { body: { mode: 'fictional' } });
  const { prompt } = await nextState(request, sessionId);
  const spoken = spokenCampusLine(prompt.question);
  const body = { text: spoken, voice: 'approved-voice' };
  assert.equal(spoken, 'Eh, ' + prompt.question);
  assert.equal((await request('api/tts', { sessionId, body: { ...body, text: 'Eh ' + prompt.question } })).status, 400);
  assert.equal((await request('api/tts', { body })).status, 404);
  assert.equal((await request('api/tts', { sessionId, body: { ...body, text: 'A different line.' } })).status, 400);
  assert.equal((await request('api/tts', { sessionId, body: { ...body, voice: 'another-voice' } })).status, 400);
  assert.deepEqual(seen, []);
  assert.deepEqual(await request('api/tts', { sessionId, body }), { status: 200, data: 'fixture audio' });
  assert.deepEqual(seen, [body]);
  await request('answer', { sessionId, body: { promptId: prompt.id, answer: 'yes' } });
  assert.equal((await request('api/tts', { sessionId, body })).status, 400);
  await request('end', { sessionId, body: {} });
});

test('sparse evidence adds one status note and does not count it as a finding', async t => {
  const request = await startServer(t, {
    voices: ['approved-voice'],
    synthesise: async () => Buffer.from('fixture audio'),
  });
  const { data: { sessionId } } = await request('start', { body: { mode: 'fictional' } });
  const { prompt, notes } = await nextState(request, sessionId);
  assert.deepEqual(notes, []);
  await request('answer', { sessionId, body: { promptId: prompt.id, answer: 'no' } });
  const state = await nextState(request, sessionId);
  assert.equal(state.status, 'complete');
  assert.equal(state.findings.filter(row => row.line).length, 1);
  assert.deepEqual(state.notes.map(note => note.id), ['search-note-1']);
  assert.match(state.notes[0].line, /everything I managed to find/i);
  assert.equal(state.notes.some(note => /^(?:Your|You)\b/u.test(note.line)), false);
  const speech = await request('api/tts', { sessionId, body: { text: state.notes[0].line, voice: 'approved-voice' } });
  assert.equal(speech.status, 200);
  const padded = await request('api/tts', {
    sessionId,
    body: { text: 'Eh Your receipt shows the pages I could check.', voice: 'approved-voice' },
  });
  assert.equal(padded.status, 400);
  const { data: receipt } = await request('end', { sessionId, body: {} });
  assert.equal(receipt.findings.length, 1);
  assert.equal(receipt.notes, undefined);
  assert.equal(receipt.score, null);
});

test('exa access denial and a missing Adaption key are not a thin search', async t => {
  const denied = new Error('Exa failed (HTTP 401).');
  denied.code = 'exa-access-denied';
  const missingAdaption = new Error('Set ADAPTION_API_KEY to use hosted inference.');
  missingAdaption.code = 'adaption-not-configured';
  const request = await startServer(t, {
    loadSettings() {},
    createSession: input => createSearchSession({
      ...input,
      createDiscovery: (identity, options) => createGuidedDiscovery(identity, {
        ...options,
        shouldClarify: () => false,
        needsRevealCoverage: async () => false,
        search: async () => { throw denied; },
        read: async () => { throw denied; },
        ask: async () => { throw missingAdaption; },
      }),
    }),
  });
  const started = await request('start', { body: { firstName: 'Mira', lastName: 'Vale', consent: true } });
  const state = await nextState(request, started.data.sessionId);
  assert.equal(state.status, 'incomplete');
  assert.equal(state.reason, 'exa-access-denied');
  assert.deepEqual(state.notes.map(note => note.id), ['search-note-1']);
  assert.match(state.notes[0].line, /live search isn’t configured/i);
  assert.equal(state.notes.some(note => /search was incomplete|Your receipt|You can open/i.test(note.line)), false);
  const ended = await request('end', { sessionId: started.data.sessionId, body: {} });
  assert.equal(ended.data.reason, 'exa-access-denied');
  assert.equal(ended.data.score, null);

  const sessionId = randomUUID();
  const configured = await startServer(t, {
    loadSettings() {},
    createSession: () => ({
      start() {},
      end() {},
      snapshot: () => ({ sessionId, mode: 'live', status: 'incomplete', reason: 'adaption-not-configured', prompt: null, findings: [] }),
      reviewEvidence: () => ({ findings: [] }),
    }),
  });
  const adaption = await configured('start', { body: { firstName: 'Mira', lastName: 'Vale', consent: true } });
  assert.equal(adaption.data.notes.length, 1);
  assert.match(adaption.data.notes[0].line, /live search isn’t configured/i);
  const thinId = randomUUID();
  const thin = await startServer(t, {
    loadSettings() {},
    createSession: () => ({
      start() {},
      end() {},
      snapshot: () => ({ sessionId: thinId, mode: 'live', status: 'incomplete', reason: 'insufficient-sourced-reveals', prompt: null, findings: [] }),
      reviewEvidence: () => ({ findings: [] }),
    }),
  });
  const little = await thin('start', { body: { firstName: 'Mira', lastName: 'Vale', consent: true } });
  assert.equal(little.data.notes.length, 1);
  assert.match(little.data.notes[0].line, /fewer than three/i);
  assert.equal(/isn’t configured|Your receipt|You can open/i.test(little.data.notes.map(note => note.line).join(' ')), false);
});

test('a provider timeout is one search note and one server line, not an NPC status', async t => {
  const lines = [];
  const request = await startServer(t, {
    loadSettings() {},
    log: line => lines.push(line),
    createSession: input => createSearchSession({ ...input, forceIncomplete: 'reveal-coverage-timeout' }),
  });
  const started = await request('start', { body: { firstName: 'Mira', lastName: 'Vale', consent: true } });
  const state = started.data.status === 'searching' ? await nextState(request, started.data.sessionId) : started.data;
  assert.equal(state.status, 'incomplete');
  assert.equal(state.reason, 'reveal-coverage-timeout');
  assert.deepEqual(state.notes, [{
    id: 'search-note-1',
    line: 'Eh, the search was incomplete. I left what I found in your receipt.',
  }]);
  assert.equal(JSON.stringify(state).includes('Search timed out'), false);
  assert.deepEqual(lines, ['Search incomplete: Exa failed because the extra public-credit search timed out.']);
  assert.equal(/Mira|Vale|API_KEY|sk-/i.test(lines.join('\n')), false);
  await request('state', { sessionId: state.sessionId });
  assert.equal(lines.length, 1);
  const ended = await request('end', { sessionId: state.sessionId, body: {} });
  assert.equal(ended.data.status, 'incomplete');
  assert.equal(ended.data.reason, 'reveal-coverage-timeout');
  assert.equal(ended.data.findings.length, 0);
});

test('an ElevenLabs timeout is one server line and does not include the spoken text', async t => {
  const lines = [];
  const request = await startServer(t, {
    voices: ['approved-voice'],
    log: line => lines.push(line),
    synthesise: async () => {
      const error = new Error('https://api.elevenlabs.io/v1/text-to-speech/approved-voice');
      error.name = 'TimeoutError';
      throw error;
    },
  });
  const { data: { sessionId } } = await request('start', { body: { mode: 'fictional' } });
  const { prompt } = await nextState(request, sessionId);
  const text = spokenCampusLine(prompt.question);
  const speech = await request('api/tts', { sessionId, body: { text, voice: 'approved-voice' } });
  assert.equal(speech.status, 503);
  assert.deepEqual(lines, ['ElevenLabs failed because the request timed out.']);
  assert.equal(lines.join('\n').includes(text), false);
  assert.equal(/approved-voice|elevenlabs\.io|api.key/i.test(lines.join('\n')), false);
  await request('end', { sessionId, body: {} });
});
