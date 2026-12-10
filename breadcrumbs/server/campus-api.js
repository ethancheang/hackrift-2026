import { loadDiscoverySettings } from './discovery/settings.mjs';
import { publicSourceUrl } from './discovery/public-source.mjs';
import { createSearchSession } from './discovery/workflow.mjs';
import { npcRevealLimit } from './discovery/linkedin-fallback.mjs';
import { fromDiscovery } from '../logic/from-discovery.js';
import { rank } from '../logic/rank.js';
import { searchFailureLog, searchNotConfigured, speechFailureLog } from '../shared/search-status.js';
import { spokenCampusLine } from '../shared/spoken-line.js';

const requestLimit = 4096;
const maxSpeechRequests = 10;
const routes = { start: 'POST', state: 'GET', answer: 'POST', end: 'POST' };

function canSpeak(snapshot, text) {
  const matches = (line, note) => line && (text === line || text === spokenCampusLine(line, { note }));
  return matches(snapshot.prompt?.question, false)
    || snapshot.findings.some(entry => matches(entry.line, false))
    || snapshot.notes.some(entry => matches(entry.line, true));
}

function json(res, status, value) {
  res.writeHead(status, {
    'cache-control': 'no-store',
    'content-type': 'application/json; charset=utf-8',
    'x-content-type-options': 'nosniff',
  });
  res.end(JSON.stringify(value));
}

async function readInput(req) {
  if (!/^application\/json(?:\s*;|$)/iu.test(req.headers['content-type'] ?? '')) return { status: 415 };
  if (Number(req.headers['content-length']) > requestLimit) return { status: 413 };
  const chunks = [];
  let bytes = 0;
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    bytes += chunk.length;
    if (bytes > requestLimit) return { status: 413 };
    chunks.push(chunk);
  }
  try {
    const input = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (input && typeof input === 'object' && !Array.isArray(input)) return { input };
  } catch { /* Invalid JSON is handled like any other malformed body. */ }
  return { status: 400 };
}

function presentFindings(rows, mode) {
  return rows.flatMap(row => {
    const sources = row.sources.filter(source => mode === 'fictional'
      ? /^fixture:[a-z-]+$/u.test(source.url) : publicSourceUrl(source.url))
      .map(({ url, source, passage }) => ({ url, source, passage }));
    if (!sources.length) return [];
    const { id, category, claim, attribution, identityQuestionNumber } = row;
    const line = row.line ?? '';
    const dialogueStatus = row.dialogueStatus ?? (line ? 'source-fallback' : 'withheld');
    return [{ id, category, claim, line, attribution, dialogueStatus, identityQuestionNumber, sources }];
  });
}

function statusNote(status, reason) {
  if (searchNotConfigured(reason)) return 'Eh, live search isn’t configured.';
  if (reason === 'insufficient-sourced-reveals') return 'Eh, I found fewer than three things I could trace to a source.';
  if (status === 'incomplete') return 'Eh, the search was incomplete. I left what I found in your receipt.';
  return 'Eh, that’s everything I managed to find on this walk.';
}

function presentState(snapshot) {
  const { sessionId, mode, status, reason, prompt } = snapshot;
  const findings = presentFindings(snapshot.findings, mode);
  const speakable = findings.filter(row => row.line && row.dialogueStatus !== 'withheld').length;
  const notes = (status === 'complete' || status === 'incomplete') && speakable < npcRevealLimit
    ? [{ id: 'search-note-1', line: statusNote(status, reason) }]
    : [];
  return { sessionId, mode, status, reason, prompt, findings, notes };
}

function presentRanked(assessment) {
  return assessment.ranked.map(({ finding, vulnerability, tier, reasons, tips }) => ({
    id: finding.id,
    vulnerability,
    tier,
    reasons,
    tips,
    category: finding.category,
    claim: finding.claim,
    sourceUrl: finding.sourceUrl,
    sourceType: finding.sourceType,
    confidence: finding.confidence,
  }));
}

function makeReceipt(session) {
  const { sessionId, mode, status, reason } = session.snapshot();
  if (status !== 'complete' && status !== 'incomplete') {
    return { sessionId, mode, status: 'interrupted', reason: 'player-ended', findings: [], score: null, band: null, ranked: [] };
  }
  const findings = presentFindings(session.reviewEvidence().findings, mode);
  const verified = findings.filter(row => row.attribution === 'direct');
  const assessment = rank(fromDiscovery({ mode, findings: verified }).findings);
  const ranked = presentRanked(assessment);
  return {
    sessionId,
    mode,
    status,
    reason,
    findings,
    score: ranked.length ? assessment.score : null,
    band: ranked.length ? assessment.band : null,
    ranked,
  };
}

export function createCampusHandler({
  createSession = createSearchSession,
  loadSettings = loadDiscoverySettings,
  maxSessions = 24,
  maxLiveSessions = 6,
  sessionLifetime = 15 * 60 * 1000,
  allowFictional = false,
  voices = [],
  synthesise,
  log = console.log,
} = {}) {
  const sessions = new Map();
  let settings;

  function publish(saved, snapshot) {
    if (saved && !saved.loggedSearchFailure && snapshot.status === 'incomplete') {
      const line = searchFailureLog(snapshot.reason);
      if (line) {
        saved.loggedSearchFailure = true;
        log(line);
      }
    }
    return presentState(snapshot);
  }

  function release(sessionId) {
    const saved = sessions.get(sessionId);
    if (!saved) return;
    sessions.delete(sessionId);
    clearTimeout(saved.expiry);
    saved.speechController.abort();
    saved.session.end();
  }

  return async function campus(req, res, path) {
    const route = path === '/api/tts' ? 'speech' : path.slice('/api/campus/'.length);
    const method = path === '/api/tts' ? 'POST' : Object.hasOwn(routes, route) && routes[route];
    if (!method) return json(res, 404, { error: 'Campus route not found.' });
    if (req.method !== method) {
      res.setHeader('allow', method);
      return json(res, 405, { error: 'This request method is unsupported.' });
    }

    const origin = req.headers.origin;
    if (origin && origin !== 'http://' + req.headers.host && origin !== 'https://' + req.headers.host) {
      return json(res, 403, { error: 'Start the game from the same site.' });
    }
    const sessionId = req.headers['x-campus-session'];
    const saved = route === 'start' ? null : sessions.get(sessionId);
    if (route !== 'start' && !saved) return json(res, 404, { error: 'This campus session has ended or expired.' });
    if (route === 'state') return json(res, 200, publish(saved, saved.session.snapshot()));

    const { status, input } = await readInput(req);
    if (status) {
      const error = { 400: 'Supply a JSON object.', 413: 'The request is too large.', 415: 'Send an application/json request.' }[status];
      if (status === 413) res.setHeader('connection', 'close');
      return json(res, status, { error });
    }

    if (saved && sessions.get(sessionId) !== saved) {
      return json(res, 404, { error: 'This campus session has ended or expired.' });
    }
    if (route === 'speech') {
      const { text, voice } = input;
      if (typeof text !== 'string' || text.length > 400 || !voices.includes(voice) ||
          !canSpeak(presentState(saved.session.snapshot()), text)) {
        return json(res, 400, { error: 'Use an approved voice and a line from this encounter.' });
      }
      if (!synthesise) return json(res, 503, { error: 'Speech is temporarily unavailable.' });
      if (saved.speechRequests >= maxSpeechRequests) {
        return json(res, 429, { error: 'This session has reached its speech limit.' });
      }
      saved.speechRequests++;
      let audio;
      try { audio = await synthesise({ text, voice }, saved.speechController.signal); }
      catch (error) {
        if (error?.name !== 'AbortError') log(speechFailureLog(error));
        return json(res, 503, { error: 'Speech is temporarily unavailable.' });
      }
      if (sessions.get(sessionId) !== saved) {
        return json(res, 404, { error: 'This campus session has ended or expired.' });
      }
      res.writeHead(200, { 'cache-control': 'no-store', 'content-type': 'audio/mpeg', 'x-content-type-options': 'nosniff' });
      return res.end(audio);
    }
    if (route === 'end') {
      try { return json(res, 200, makeReceipt(saved.session)); }
      finally { release(sessionId); }
    }
    if (route === 'answer') {
      if (!saved.session.answer(input.promptId, input.answer)) {
        return json(res, 409, { error: 'That question has changed or already been answered.' });
      }
      return json(res, 200, publish(saved, saved.session.snapshot()));
    }

    const { firstName, middleName, lastName, consent, mode = 'live' } = input;
    if (mode !== 'live' && !(allowFictional && mode === 'fictional')) {
      return json(res, 400, { error: 'Choose live search to enter campus.' });
    }
    if (mode === 'live') {
      if (consent !== true) return json(res, 400, { error: 'Consent is required to search.' });
      if (typeof firstName !== 'string' || typeof lastName !== 'string' || !firstName.trim() || !lastName.trim() ||
          (middleName !== undefined && typeof middleName !== 'string')) {
        return json(res, 400, { error: 'Enter a first name and a last name.' });
      }
      settings ??= Promise.resolve().then(loadSettings).catch(error => { settings = undefined; throw error; });
      try { await settings; }
      catch { return json(res, 503, { error: 'Live search settings are unavailable.' }); }
    }

    const liveSessions = [...sessions.values()].filter(value => value.mode === 'live').length;
    if (sessions.size >= maxSessions || (mode === 'live' && liveSessions >= maxLiveSessions)) {
      return json(res, 429, { error: 'Campus is busy. Try again when another session ends.' });
    }

    let session;
    try {
      session = createSession({ mode, firstName, middleName, lastName, consent, extendRevealCoverage: mode === 'live' });
    } catch (error) {
      if (!(error instanceof TypeError || error instanceof RangeError)) throw error;
      return json(res, 400, { error: 'Check the name fields and try again.' });
    }
    session.start();
    const record = { session, mode, speechRequests: 0, speechController: new AbortController(), loggedSearchFailure: false };
    const state = publish(record, session.snapshot());
    record.expiry = setTimeout(() => release(state.sessionId), sessionLifetime);
    record.expiry.unref();
    sessions.set(state.sessionId, record);
    return json(res, 201, state);
  };
}
