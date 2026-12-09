import { randomUUID } from 'node:crypto';
import { askGemma } from './adaption.mjs';
import { binaryAnswer, reviewPublicEvidence } from './binary-review.mjs';
import { createExampleDiscovery, exampleName } from './fictional-discovery.mjs';
import { createGuidedDiscovery } from './guided.mjs';
import { discoveryName } from './full-name.mjs';

export { fictionalSource } from './fictional-discovery.mjs';

export function createSearchSession(input) {
  const { consent, mode = 'live', ask = askGemma, createDiscovery } = input;
  if (!['live', 'fictional'].includes(mode)) throw new RangeError('Choose live or fictional mode.');
  if (mode === 'live' && consent !== true) throw new Error('Consent to search your own public footprint is required.');
  const name = discoveryName(input, mode === 'fictional' ? exampleName : undefined);
  const sessionId = randomUUID();
  const listeners = new Set();
  let status = 'idle', prompt = null, findings = [], reason = null;
  let engine, audit, dismissed = false;

  function notify() {
    for (const resolve of listeners) resolve();
    listeners.clear();
  }

  function showQuestion(pending) {
    if (status !== 'searching' || pending?.kind !== 'identity') return;
    prompt = { id: pending.promptId, number: pending.number, question: pending.question, origin: pending.origin };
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

  function searchFinished(result) {
    if (status === 'ended') return;
    status = result?.status === 'complete' ? 'complete' : 'incomplete';
    if (status === 'incomplete') reason = result?.reason || 'provider-failed';
    audit = reviewPublicEvidence(result ?? {}, name, result?.decisions ?? [], { mode });
    findings = audit.findings.slice(0, 3);
    if (!findings.length && !reason) reason = 'no-supported-findings';
    prompt = null;
    engine = null;
    notify();
  }

  function reviewEvidence() {
    if (!audit) throw new Error('Finish the search before reviewing its evidence.');
    return structuredClone(audit);
  }

  function start() {
    if (status !== 'idle') return;
    status = 'searching';
    try {
      const create = createDiscovery ?? (mode === 'fictional' ? createExampleDiscovery : createGuidedDiscovery);
      engine = create({ name, profileUrl: '' }, { identityMode: 'name-only', onQuestion: showQuestion, ask, sessionId });
      Promise.resolve(engine.start()).then(searchFinished).catch(() => searchFinished(null));
    } catch {
      searchFinished(null);
    }
  }

  function answer(id, text) {
    const reply = binaryAnswer(text);
    if (status !== 'question' || prompt?.id !== id || !reply || !engine.answer(id, reply)) return false;
    prompt = null;
    status = 'searching';
    return true;
  }

  function dismiss(id) {
    if (!findings.some(finding => finding.id === id)) return false;
    dismissed = true;
    audit.filteredOut.push(...audit.findings.map(row => ({ ...row, reason: 'The reviewer dismissed this profile.' })));
    audit.findings = [];
    findings = [];
    reason = 'wrong-person';
    return true;
  }

  function end() {
    if (status === 'ended') return;
    status = 'ended';
    prompt = null;
    findings = [];
    audit = null;
    engine?.interrupt();
    engine = null;
    notify();
  }

  return { start, snapshot, waitForInput, answer, reviewEvidence, dismiss, end };
}
