import { randomUUID } from 'node:crypto';
import { askGemma } from './adaption.mjs';
import { publicClueTitle } from './context-credit.mjs';
import { collectCandidates, followUpQuestion, rankCandidates, selectFindings, shouldClarifyResult } from './evidence-ranking.mjs';
import { createExampleDiscovery, exampleName } from './fictional-discovery.mjs';
import { createGuidedDiscovery } from './guided.mjs';
import { secondQuestion } from './question.mjs';

export { fictionalSource } from './fictional-discovery.mjs';

const fallbackQuestion = 'What public project, group, or event have you been involved with lately?';

export function createSearchSession({ name, consent, mode = 'live', ask = askGemma, createDiscovery }) {
  if (!['live', 'fictional'].includes(mode)) throw new RangeError('Choose live or fictional mode.');
  if (mode === 'fictional') name = exampleName;
  if (mode === 'live' && consent !== true) throw new Error('Consent to search your own public footprint is required.');
  if (typeof name !== 'string' || name.length > 120 || !/\p{L}/u.test(name) || /[\x00-\x1f\x7f"]/u.test(name)) {
    throw new TypeError('Enter a name of up to 120 characters without quotation marks or line breaks.');
  }
  name = name.trim();
  const sessionId = randomUUID();
  const controller = new AbortController();
  const listeners = new Set();
  let status = 'idle', prompt = null, findings = [], reason = null;
  let engine, groups = [], answers = [], topic, dismissed = false;
  let finishedStatus = 'complete';

  function notify() {
    for (const resolve of listeners) resolve();
    listeners.clear();
  }

  function firstQuestion(pending, selection) {
    if (status !== 'searching' || answers.length || pending?.kind !== 'identity') return;
    topic = selection?.topic;
    prompt = { id: pending.promptId, number: 1, question: pending.question || fallbackQuestion,
      origin: mode === 'fictional' ? 'fictional' : pending.origin ?? 'fallback' };
    status = 'question';
    notify();
  }

  function snapshot() {
    return structuredClone({ sessionId, name, mode, status, reason, prompt, findings, dismissed });
  }

  async function waitForInput() {
    if (status === 'searching') await new Promise(resolve => listeners.add(resolve));
    return snapshot();
  }

  function finish(ranked) {
    findings = selectFindings(ranked, name);
    if (!findings.length && !reason) reason = 'no-supported-findings';
    status = finishedStatus;
    prompt = null;
    groups = [];
    answers = [];
    engine = null;
    notify();
  }

  async function searchFinished(result) {
    if (status === 'ended') return;
    finishedStatus = result?.status === 'complete' ? 'complete' : 'incomplete';
    if (finishedStatus === 'incomplete') reason = result?.reason || 'provider-failed';
    groups = result ? collectCandidates(result, name, mode) : [];
    const ranked = rankCandidates(groups, name, answers);
    const followUp = answers[0] && followUpQuestion(ranked, name, answers[0], topic);
    if (followUp) {
      const wording = mode === 'fictional' ? { question: followUp, origin: 'fictional' } :
        await secondQuestion(followUp, ask, controller.signal);
      if (status === 'ended') return;
      prompt = { id: randomUUID(), number: 2, ...wording };
      status = 'question';
      engine = null;
      notify();
    } else {
      finish(ranked);
    }
  }

  function start() {
    if (status !== 'idle') return;
    status = 'searching';
    try {
      const create = createDiscovery ?? (mode === 'fictional' ? createExampleDiscovery : createGuidedDiscovery);
      engine = create({ name, profileUrl: '' }, { identityMode: 'name-only', onQuestion: firstQuestion,
        shouldClarify: result => shouldClarifyResult(result, name, mode), ask, sessionId });
      Promise.resolve(engine.start()).then(searchFinished).catch(() => searchFinished(null));
    } catch {
      searchFinished(null);
    }
  }

  function answer(id, text = '') {
    if (status !== 'question' || prompt?.id !== id || typeof text !== 'string' || text.length > 120) return false;
    const clue = publicClueTitle(text.trim(), name);
    if (prompt.number === 1) {
      if (!engine.answer(id, clue ? 'context' : 'skip', clue)) return false;
      if (!clue) reason = 'inconclusive-answer';
      answers.push(clue);
      prompt = null;
      status = 'searching';
    } else {
      if (!clue) reason ??= 'inconclusive-answer';
      answers.push(clue);
      finish(rankCandidates(groups, name, answers));
    }
    return true;
  }

  function dismiss(id) {
    if (!findings.some(finding => finding.id === id)) return false;
    dismissed = true;
    findings = [];
    reason = 'wrong-person';
    return true;
  }

  function end() {
    if (status === 'ended') return;
    status = 'ended';
    prompt = null;
    findings = [];
    groups = [];
    answers = [];
    controller.abort();
    engine?.interrupt();
    engine = null;
    notify();
  }

  return { start, snapshot, waitForInput, answer, dismiss, end };
}
