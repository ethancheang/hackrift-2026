import { randomUUID } from 'node:crypto';
import { askGemma } from './adaption.mjs';
import { binaryAnswer, reviewPublicEvidence } from './binary-review.mjs';
import { createExampleDiscovery, exampleName } from './fictional-discovery.mjs';
import { createGuidedDiscovery } from './guided.mjs';
import { generateNpcReveals, hasGroundedRevealCoverage } from './npc-reveals.mjs';
import { normaliseClaim } from './discover.mjs';
import { prioritisePersonalFindings, rankExposureInventory } from './personal-review.mjs';
import { npcFindingCandidates, npcRevealLimit, npcRevealPathway } from './linkedin-fallback.mjs';
import { singaporeExposureEvidence } from './singapore-evidence.mjs';
import { discoveryFirstName, discoveryName, discoveryNameVariants } from './full-name.mjs';
import { validateConfirmedSourceUrls } from './confirmed-sources.mjs';
import { urlKey } from './provider.mjs';
import { searchFailureLog } from '../../shared/search-status.js';

export { fictionalSource } from './fictional-discovery.mjs';

function bylineSearches(result, audit) {
  // A result can appear under several queries even though its original is fetched once.
  const sources = new Map([...audit.findings, ...audit.filteredOut].flatMap(finding =>
    finding.sources.map(source => [urlKey(source.url), source.url])));
  const urlsByQuery = new Map();
  for (const { query, url } of result?.candidates ?? []) {
    const source = sources.get(urlKey(url));
    if (!source) continue;
    if (!urlsByQuery.has(query)) urlsByQuery.set(query, new Set());
    urlsByQuery.get(query).add(source);
  }
  return (result?.searches ?? []).filter(search => search.searchedName)
    .map(({ searchedName, leadOnly, status, returned, query, relaxedResultsDiscarded, includeDomains }) => ({
      name: searchedName, leadOnly: Boolean(leadOnly), status, returned, query,
      ...(relaxedResultsDiscarded && { relaxedResultsDiscarded }),
      ...(includeDomains && { includeDomains }),
      citedUrls: [...(urlsByQuery.get(query) ?? [])],
    }));
}

export function createSearchSession(input) {
  const { consent, mode = 'live', ask = askGemma, createDiscovery, extendRevealCoverage = false,
    reviewFocus = mode === 'live' ? 'personal' : 'all', forceIncomplete } = input;
  if (!['live', 'fictional'].includes(mode)) throw new RangeError('Choose live or fictional mode.');
  if (!['all', 'personal'].includes(reviewFocus)) throw new RangeError('Choose all or personal for the review focus.');
  if (mode === 'live' && consent !== true) throw new Error('Consent to search your own public trail is required.');
  const defaultName = mode === 'fictional' ? exampleName : undefined;
  const name = discoveryName(input, defaultName);
  const firstName = discoveryFirstName(input, defaultName);
  const identity = { name, profileUrl: '' };
  if (mode === 'live' && input.confirmedSourceUrls !== undefined) {
    identity.confirmedSourceUrls = validateConfirmedSourceUrls(input.confirmedSourceUrls);
  }
  if (input.firstName !== undefined) {
    const { middleName, lastName } = input;
    Object.assign(identity, { firstName, middleName, lastName });
  } else if (input.givenName !== undefined) {
    const { givenName, familyName } = input;
    Object.assign(identity, { givenName, familyName });
  }
  const nameVariants = mode === 'live' && identity.firstName !== undefined ? discoveryNameVariants(identity) : undefined;
  const fillSpeechSlots = mode === 'live' && reviewFocus === 'personal';
  const campusCoverage = fillSpeechSlots && extendRevealCoverage;
  const sessionId = randomUUID();
  const controller = new AbortController();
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

  function reviewForDialogue(result) {
    const evidence = mode === 'live' ? { ...result, requiredCountry: 'SG' } : result ?? {};
    const reviewed = reviewPublicEvidence(evidence, name, evidence.decisions ?? [], { mode, nameVariants, firstName });
    if (reviewFocus === 'personal') reviewed.findings = prioritisePersonalFindings(reviewed.findings, name);
    return reviewed;
  }

  function needsRevealCoverage(result) {
    const { findings: reviewed } = reviewForDialogue(result);
    return !hasGroundedRevealCoverage(npcFindingCandidates(reviewed, name, reviewFocus), npcRevealLimit, {
      displayName: name, firstName, nameVariants, decisions: result?.decisions,
    });
  }

  async function searchFinished(result) {
    if (status === 'ended') return;
    const nextAudit = reviewForDialogue(result);
    const evidence = result ?? {};
    if (mode === 'live' && evidence.selfExposures?.length) {
      const selfExposures = evidence.selfExposures.filter(item => singaporeExposureEvidence(item, evidence, nextAudit.region, nextAudit.findings));
      if (selfExposures.length) nextAudit.selfExposures = selfExposures;
    }
    if (nameVariants) nextAudit.bylineSearches = bylineSearches(result, nextAudit);
    const candidates = npcFindingCandidates(nextAudit.findings, name, reviewFocus);
    const presented = new Map();
    const reveals = [];
    const spoken = new Set();
    let offset = 0;
    while (offset < candidates.length && reveals.length < npcRevealLimit) {
      const selected = candidates.slice(offset, offset + npcRevealLimit - reveals.length);
      offset += selected.length;
      const voiced = mode === 'live' ? await generateNpcReveals(selected, {
        ask, signal: controller.signal, displayName: name, firstName, nameVariants,
        decisions: result?.decisions ?? [],
        confirmedIds: selected.filter(row => row.playerConfirmedSource).map(row => row.id),
        ...(fillSpeechSlots && { usedLineKeys: spoken }),
      }) : selected.map(row => ({ ...row, dialogueStatus: 'source-fallback', dialogueReason: 'offline-fixture' }));
      if (status === 'ended') return;
      for (const row of voiced) {
        presented.set(row.id, row);
        if (!fillSpeechSlots) {
          reveals.push(row);
        } else if (row.line && row.dialogueStatus !== 'withheld') {
          const key = normaliseClaim(row.line);
          if (spoken.has(key)) continue;
          spoken.add(key);
          reveals.push(row);
        }
      }
    }
    nextAudit.revealPathway = npcRevealPathway(reveals, reviewFocus);
    nextAudit.findings = nextAudit.findings.map(row => presented.get(row.id) ?? row);
    if (mode === 'live') nextAudit.exposureReview = rankExposureInventory(nextAudit.findings, nextAudit.selfExposures, nextAudit.filteredOut);
    audit = nextAudit;
    findings = reveals;
    status = result?.status === 'complete' ? 'complete' : 'incomplete';
    if (status === 'incomplete') reason = result?.reason || 'provider-failed';
    if (status === 'complete' && campusCoverage && reveals.length < npcRevealLimit) {
      status = 'incomplete';
      reason = nextAudit.region?.status === 'excluded' ? 'outside-singapore' : 'insufficient-sourced-reveals';
    }
    if (!findings.length && !reason) {
      reason = nextAudit.region?.status === 'excluded' ? 'outside-singapore' :
        nextAudit.findings.some(row => !row.identityQuestionNumber) ? 'no-personal-reveals' :
        nextAudit.findings.length ? 'no-independent-reveals' : 'no-supported-findings';
    }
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
    const forced = typeof forceIncomplete === 'string' ? forceIncomplete.trim() : '';
    if (forced && searchFailureLog(forced)) {
      searchFinished({ status: 'incomplete', reason: forced, findings: [], matchesForReview: [] });
      return;
    }
    try {
      const create = createDiscovery ?? (mode === 'fictional' ? createExampleDiscovery : createGuidedDiscovery);
      engine = create(identity, { identityMode: 'name-only', onQuestion: showQuestion, ask, sessionId, reviewFocus, selfSearch: mode === 'live',
        ...(campusCoverage && { needsRevealCoverage }),
        ...(mode === 'live' && { requiredCountry: 'SG' }) });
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
    audit.revealPathway = 'none';
    if (mode === 'live') {
      delete audit.selfExposures;
      audit.exposureReview = rankExposureInventory([], [], audit.filteredOut);
    }
    findings = [];
    reason = 'wrong-person';
    return true;
  }

  function end() {
    if (status === 'ended') return;
    status = 'ended';
    controller.abort();
    prompt = null;
    findings = [];
    audit = null;
    engine?.interrupt?.();
    engine = null;
    notify();
  }

  return { start, snapshot, waitForInput, answer, reviewEvidence, dismiss, end };
}
