import { randomUUID } from 'node:crypto';
import { askGemma } from './adaption.mjs';
import { shouldClarifyResult } from './evidence-ranking.mjs';
import { exaAccountFailure, fetchExaPage, searchExa } from './exa.mjs';
import { createFixedProvider as createEvidenceProvider, urlKey } from './provider.mjs';
import { scopedReviewCredits } from './review-passage.mjs';
import { createLiveDiscovery } from './session.mjs';
import { createRetrieval, independentQuery, publisher } from './retrieval.mjs';
import { createIdentification } from './identify.mjs';

const planningInstruction = 'Select one distinctive public work, activity, event, club, or publication title named in the supplied verified passages. Copy the title verbatim. Omit contact details, locations of regular activities, people’s names, and private identifiers. Return only JSON {"clue":"exact title"}, or an empty clue if none qualifies.';
class OriginalUnavailable extends Error {}

export function createGuidedDiscovery({ name, profileUrl }, {
  search = searchExa, read = fetchExaPage, ask = askGemma, now = () => performance.now(),
  sessionId = randomUUID(), identityMode = 'profile', onQuestion, shouldClarify = result => shouldClarifyResult(result, name), initialSearches,
} = {}) {
  const identity = { name, profileUrl };
  const identify = identityMode === 'name-only' ? createIdentification(name, onQuestion) : null;
  const { searches, candidates, retrieve, recordStatus } = createRetrieval({ identity, search, now, initialSearches });
  const publishersRead = new Set();
  const originalMentions = new Map();
  let startedAt, stoppedAt, firstVerifiedMs = null, completion;
  let pageReads = 0, inferenceCalls = 0, note = '', followUpQuery;
  let missingOriginal = false, assessmentFailed = false;
  let readAccountFailure;
  let followUpDisplay;
  const elapsed = () => startedAt === undefined ? 0 : Math.round((stoppedAt ?? now()) - startedAt);

  const mentionKey = (url, credit) => identify ? JSON.stringify([urlKey(url), credit.passage, credit.profileLinks ?? []]) : urlKey(url);
  function matchesForReview(findings) {
    const attributed = new Set(findings.flatMap(finding => finding.sources.flatMap(source => identify
      ? scopedReviewCredits(source.passage, identity).map(credit => mentionKey(source.url, credit)) : [urlKey(source.url)])));
    return [...originalMentions].filter(([key]) => !attributed.has(key)).map(([, credit]) => ({ ...credit }));
  }

  function snapshot() {
    const state = session.snapshot();
    const status = state?.searchState ?? 'pending';
    const failed = searches.some(s => s.status === 'failed');
    const accountIssue = searches.find(s => s.reason && s.reason !== 'search-failed')?.reason ?? readAccountFailure;
    const coverageIssue = accountIssue ?? (failed ? 'search-failed' : missingOriginal ? 'original-unavailable' :
      assessmentFailed ? 'evidence-check-failed' : null);
    const reason = state?.reason === 'provider-failed' ? coverageIssue ?? state.reason : state?.reason ?? coverageIssue;
    const findings = state?.findings ?? [];
    return {
      status, reason, findings, firstVerifiedMs, elapsedMs: elapsed(),
      matchesForReview: status === 'pending' ? [] : matchesForReview(findings),
      ...(identify?.summary && { identityQuestion: identify.summary }),
      pendingClarification: identify ? identify.prompt : state?.pendingClarification ?? null,
      requests: searches.length, queries: searches.map(s => s.query), pageReads, publishersRead: publishersRead.size, inferenceCalls,
      searches: searches.map(({ started, ...s }) => ({ ...s,
        elapsedMs: s.status === 'pending' ? Math.max(0, Math.round((stoppedAt ?? now()) - started)) : s.elapsedMs,
        status: s.status === 'pending' && status === 'incomplete' ? 'interrupted' : s.status })),
      candidates: candidates.map(c => ({ ...c,
        status: c.status === 'pending' && status === 'incomplete' ? 'unassessed' : c.status })),
      duplicates: candidates.filter(c => c.status === 'duplicate').length,
      unresolved: candidates.filter(c => c.status === 'unresolved').length,
      note: [note, failed && 'Some search requests failed.', missingOriginal && 'Some original pages could not be retrieved.',
        assessmentFailed && 'Some original credits could not be checked by the model.',
        !failed && !missingOriginal && !assessmentFailed && state?.reason === 'provider-failed' && 'A provider could not complete the search or evidence check.'].filter(Boolean).join(' '),
    };
  }

  const session = createLiveDiscovery(async (bound, callbacks) => {
    const { signal } = callbacks;
    const infer = (instruction, data) => {
      signal.throwIfAborted();
      inferenceCalls++;
      return ask(instruction, data, { signal });
    };
    const provider = createEvidenceProvider({
      evidence: new Map(),
      broad: true, pageLimit: 12, identityMode, ask: infer,
      matchContext: identify ? () => identify.context : undefined,
      reviewNamedCandidates: Boolean(identify),
      async read(url, options) {
        signal.throwIfAborted();
        pageReads++;
        try {
          const original = await read(url, options);
          signal.throwIfAborted();
          publishersRead.add(publisher(url));
          return original;
        } catch (error) {
          signal.throwIfAborted();
          readAccountFailure ??= exaAccountFailure(error);
          throw new OriginalUnavailable('Original unavailable.');
        }
      },
      search: (_query, options) => retrieve(followUpQuery, options, followUpDisplay),
    });
    const events = {
      ...callbacks,
      onReviewableOriginal(url, text) {
        if (signal.aborted) return;
        const credits = scopedReviewCredits(text, bound, Boolean(identify));
        for (const credit of identify ? credits : credits.slice(0, 1)) {
          originalMentions.set(mentionKey(url, credit), { url, ...credit });
        }
      },
      onAssessmentFailure: identify ? () => { assessmentFailed = true; } : undefined,
      onFinding(finding) {
        signal.throwIfAborted();
        callbacks.onFinding(finding);
        for (const source of finding.sources) recordStatus(source.url, 'verified');
        if (session.snapshot().findings.length) firstVerifiedMs ??= elapsed();
      },
      onCandidate(candidate) {
        if (!signal.aborted) recordStatus(candidate.url, candidate.status);
      },
    };
    async function runPass() {
      try { await provider(bound, events); }
      catch (error) {
        if (!(error instanceof OriginalUnavailable)) throw error;
        missingOriginal = true;
      }
    }
    await runPass();
    signal.throwIfAborted();
    const firstPass = session.snapshot();
    if (identify) {
      const baseline = { findings: firstPass.findings, matchesForReview: matchesForReview(firstPass.findings) };
      if (shouldClarify(baseline)) {
        const topics = [...originalMentions.values()].map(credit => ({ text: credit.passage }));
        await identify.askOnce(topics, infer, signal);
        if (identify.context) {
          followUpQuery = `"${bound.name}" "${identify.context}" original publication or event`;
          followUpDisplay = { label: 'Public clue follow-up', displayQuery: `"${bound.name}" [your public clue] original publication or event` };
          await runPass();
        }
      }
      if (missingOriginal || assessmentFailed || searches.some(s => s.status === 'failed')) throw new Error('Search coverage is incomplete.');
      return;
    }
    if (searches.every(s => s.status === 'failed')) throw new Error('Search unavailable.');
    // These verified excerpts contain readable credit text. Their original
    // Markdown also contains URLs, which are not project titles for a new query.
    const passages = [];
    let remaining = 11800 - Buffer.byteLength(planningInstruction);
    for (const finding of firstPass.findings) {
      if (finding.category === 'public_contact') continue;
      const bytes = Buffer.byteLength(JSON.stringify(finding.claim)) + 1;
      if (bytes <= remaining) { passages.push(finding.claim); remaining -= bytes; }
    }
    let clue = '';
    if (passages.length) {
      const reply = await infer(planningInstruction, passages);
      signal.throwIfAborted();
      const planned = typeof reply === 'string' ? JSON.parse(reply) : reply;
      clue = planned?.clue ?? '';
      if (typeof clue !== 'string') throw new Error('Invalid planning response.');
    }
    if (clue.trim().length >= 3 && clue.length <= 100 && !/[\r\n"]/u.test(clue) &&
        passages.some(p => p.includes(clue))) {
      followUpQuery = `"${bound.name}" "${clue}"`;
    } else {
      followUpQuery = independentQuery(bound.name);
      note = 'No usable verified clue. The guided search checked an independent publications query.';
    }
    await runPass();
    if (missingOriginal || searches.some(s => s.status === 'failed')) throw new Error('Search coverage is incomplete.');
  }, { identityMode });

  return {
    get rankingClue() { return identify?.context ?? ''; },
    start() {
      if (!completion) {
        startedAt = now();
        completion = session.start({ sessionId, binding: { ...identity, sessionId }, submitted: identity, optIn: true })
          .then(() => {
            stoppedAt ??= now();
            return snapshot();
          });
      }
      return completion.then(value => structuredClone(value));
    },
    snapshot,
    interrupt() {
      if (startedAt !== undefined) {
        stoppedAt ??= now();
        session.interrupt();
      }
      return snapshot();
    },
    answer(promptId, answer, text) {
      return identify ? identify.answer(promptId, answer, text) : session.answer(promptId, answer);
    },
  };
}
