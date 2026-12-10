import { randomUUID } from 'node:crypto';
import { addAbortListener } from 'node:events';
import { askGemma } from './adaption.mjs';
import { discoveryFirstName, discoveryName, discoverySearchNames, matchedFullName } from './full-name.mjs';
import { exaAccountFailure, fetchExaPage, searchExa } from './exa.mjs';
import { createFixedProvider as createEvidenceProvider, urlKey } from './provider.mjs';
import { scopedReviewCredits } from './review-passage.mjs';
import { createLiveDiscovery } from './session.mjs';
import { createRetrieval, independentQuery, openingPageLimit, publisher } from './retrieval.mjs';
import { createIdentification } from './identify.mjs';
import { publishedWorkCredit } from './work-credit.mjs';
import { athleteBioCredit, athleticsCredits } from './athletics-credit.mjs';
import { isConfirmedSource, validateConfirmedSourceUrls, validateReferenceSourceUrls } from './confirmed-sources.mjs';
import { independentlyLinked, planEvidenceHop } from './evidence-hop.mjs';
import { playerMemoryFinding, signedExposure } from './player-memory.mjs';
import { extractSingaporeEvidence } from './singapore-evidence.mjs';
import { ownedSocialLinks, socialOriginalBody, socialOriginalStatus, socialTarget } from './social-links.mjs';
import { linkedInStatements } from './linkedin-fallback.mjs';
import { selectedIdentityCandidate } from './binary-review.mjs';
import { profileProposition } from './profile-questions.mjs';

const planningInstruction = 'Select one distinctive public work, activity, event, club, or publication title named in the supplied verified passages. Copy the title verbatim. Omit contact details, locations of regular activities, people’s names, and private identifiers. Return only JSON {"clue":"exact title"}, or an empty clue if none qualifies.';
class OriginalUnavailable extends Error {}
const revealCoverageTimeoutMs = 20_000;
const coverageReadConcurrency = 4;

export function createGuidedDiscovery(input, {
  search = searchExa, read = fetchExaPage, ask = askGemma, now = () => performance.now(),
  sessionId = randomUUID(), identityMode = 'profile', onQuestion, shouldClarify = () => true, initialSearches, selfSearch = false, reviewFocus = 'all', requiredCountry, profileQuestions = selfSearch,
  needsRevealCoverage,
} = {}) {
  const name = discoveryName(input);
  const namePlan = input.firstName !== undefined ? discoverySearchNames(input) : undefined;
  const nameVariants = namePlan?.full ?? [name];
  const multipleForms = nameVariants.length > 1 || Boolean(namePlan?.leads.length);
  const { profileUrl } = input;
  const identity = { name, profileUrl };
  const identify = identityMode === 'name-only'
    ? createIdentification(name, onQuestion, 'live', multipleForms ? nameVariants : undefined, discoveryFirstName(input), profileQuestions) : null;
  const confirmedUrls = validateConfirmedSourceUrls(input.confirmedSourceUrls);
  const { searches, candidates, retrieve, retrieveRevealCoverage, recordStatus } = createRetrieval({ identity, search, now, initialSearches, namePlan,
    confirmedSourceUrls: confirmedUrls, referenceSourceUrls: validateReferenceSourceUrls(input.referenceSourceUrls),
    allowMemberPages: selfSearch, reviewFocus, requiredCountry });
  const recognised = new Set();
  const selfExposures = new Map();
  const regionalOriginals = new Map();
  const socialLinks = [];
  const region = () => requiredCountry === 'SG'
    ? { requiredCountry, regionEvidence: [...regionalOriginals.values()].flat(), ...(socialLinks.length && { socialLinks: structuredClone(socialLinks) }) } : {};
  const followUpEvidence = [], unlinkedFollowUp = { findings: [], matchesForReview: [] };
  const unlinkedUrls = new Set(), acceptedUrls = new Set();
  let activeHop;
  const publishersRead = new Set();
  const originalMentions = new Map();
  let startedAt, stoppedAt, firstVerifiedMs = null, completion;
  let pageReads = 0, inferenceCalls = 0, note = '', followUpQuery;
  let missingOriginal = false, assessmentFailed = false, coverageTimedOut = false;
  let readAccountFailure, missingProvider;
  let followUpDisplay;
  const elapsed = () => startedAt === undefined ? 0 : Math.round((stoppedAt ?? now()) - startedAt);

  const mentionKey = (url, credit) => identify
    ? JSON.stringify([urlKey(url), credit.passage, credit.profileLinks ?? [], credit.matchedName, credit.biographyClaim ?? credit.cardClaim])
    : urlKey(url);
  function matchesForReview(findings) {
    const attributed = new Set(findings.flatMap(finding => finding.sources.flatMap(source => identify
      ? scopedReviewCredits(source.passage, { name: source.matchedName ?? name, profileUrl }).map(credit =>
        mentionKey(source.url, { ...credit, matchedName: source.matchedName })) : [urlKey(source.url)])));
    return [...originalMentions].filter(([key]) => !attributed.has(key)).map(([, credit]) => ({ ...credit }));
  }

  function snapshot() {
    const state = session.snapshot();
    const status = state?.searchState ?? 'pending';
    const failed = searches.some(s => s.status === 'failed');
    const accountIssue = searches.find(s => s.reason && s.reason !== 'search-failed')?.reason ?? readAccountFailure ?? missingProvider;
    const coverageIssue = accountIssue ?? (failed ? 'search-failed' : coverageTimedOut ? 'reveal-coverage-timeout' :
      missingOriginal ? 'original-unavailable' : assessmentFailed ? 'evidence-check-failed' : null);
    const reason = state?.reason === 'provider-failed' ? coverageIssue ?? state.reason : state?.reason ?? coverageIssue;
    const findings = state?.findings ?? [];
    return {
      status, reason, findings, firstVerifiedMs, elapsedMs: elapsed(), ...region(),
      ...(recognised.size > 0 && { confirmedSourceUrls: [...recognised] }),
      ...(selfExposures.size && { selfExposures: [...selfExposures.values()].map(row => ({ ...row })) }),
      ...(followUpEvidence.length && { followUpEvidence: structuredClone(followUpEvidence) }),
      ...(followUpEvidence.length || unlinkedUrls.size ? { unlinkedFollowUp: structuredClone(unlinkedFollowUp) } : {}),
      ...(multipleForms && { nameVariants: [...nameVariants] }),
      matchesForReview: status === 'pending' ? [] : matchesForReview(findings),
      ...(identify?.decisions.length && { decisions: identify.decisions }),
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
        coverageTimedOut && 'The additional public credit search reached its time limit.',
        assessmentFailed && 'Some original credits could not be checked by the model.',
        !failed && !missingOriginal && !assessmentFailed && state?.reason === 'provider-failed' && 'A provider could not complete the search or evidence check.'].filter(Boolean).join(' '),
    };
  }

  const session = createLiveDiscovery(async (bound, callbacks) => {
    const { signal: sessionSignal } = callbacks;
    let signal = sessionSignal;
    const infer = async (instruction, data) => {
      signal.throwIfAborted();
      inferenceCalls++;
      try {
        return await ask(instruction, data, { signal });
      } catch (error) {
        if (error?.code === 'adaption-not-configured') missingProvider = error.code;
        throw error;
      }
    };
    const originalCache = new Map();
    const ownedLinks = new Map();
    const assessedOriginals = new Set();
    let collectSocialLinks = Boolean(identify && requiredCountry === 'SG' && reviewFocus === 'personal');
    async function readOriginal(url, options, cache = multipleForms || requiredCountry === 'SG') {
      const key = urlKey(url) + new URL(url).hash;
      const requestSignal = options?.signal ?? signal;
      requestSignal.throwIfAborted();
      if (originalCache.has(key)) return originalCache.get(key);
      pageReads++;
      try {
        let original = await read(url, options);
        requestSignal.throwIfAborted();
        publishersRead.add(publisher(url));
        if (socialTarget(url)) original = socialOriginalBody(original);
        if (requiredCountry === 'SG') {
          const proofs = extractSingaporeEvidence(original, nameVariants, url);
          regionalOriginals.set(url, proofs);
          if (proofs.length && isConfirmedSource(url, confirmedUrls)) recognised.add(url);
          if (collectSocialLinks) for (const link of ownedSocialLinks(original, proofs, nameVariants, url)) {
            const target = urlKey(link.targetUrl);
            if (target === key) continue;
            const previous = ownedLinks.get(target);
            if (!previous) ownedLinks.set(target, link);
            else if (urlKey(previous.sourceUrl) !== key) previous.status = 'ambiguous-owner';
          }
        }
        if (selfSearch && reviewFocus === 'personal') {
          const exposure = signedExposure(original, nameVariants, url);
          if (exposure) {
            selfExposures.set(url, { ...exposure, playerConfirmedSource: isConfirmedSource(url, confirmedUrls) });
            original = 'By ' + exposure.matchedName;
          }
        }
        if (cache) originalCache.set(key, original);
        return original;
      } catch (error) {
        requestSignal.throwIfAborted();
        readAccountFailure ??= exaAccountFailure(error);
        throw new OriginalUnavailable('Original unavailable.');
      }
    }
    const provider = createEvidenceProvider({
      evidence: new Map(), broad: true, pageLimit: openingPageLimit(reviewFocus), identityMode, ask: infer,
      matchContext: identify ? () => activeHop ? '' : identify.context : undefined,
      reviewNamedCandidates: Boolean(identify), read: readOriginal,
      search: (_query, options) => retrieve(followUpQuery, options, followUpDisplay),
    });
    function acceptFinding(finding, subject) {
      signal.throwIfAborted();
      // The signed-caption parser preserves a short, attributable disclosure.
      // A model category must never reintroduce the original as an ordinary credit.
      if (finding.sources.some(source => !source.selfDisclosure && playerMemoryFinding(source.passage, subject, source.url))) return;
      if (multipleForms) for (const source of finding.sources) source.matchedName = matchedFullName(source.passage, subject.name);
      if (activeHop && !finding.sources.every(source => independentlyLinked(source, activeHop, nameVariants, confirmedUrls))) {
        unlinkedFollowUp.findings.push(finding);
        for (const source of finding.sources) unlinkedUrls.add(source.url);
        return;
      }
      callbacks.onFinding(finding);
      for (const source of finding.sources) {
        acceptedUrls.add(source.url);
        if (isConfirmedSource(source.url, confirmedUrls)) recognised.add(source.url);
        recordStatus(source.url, 'verified');
      }
      if (session.snapshot().findings.length) firstVerifiedMs ??= elapsed();
    }
    const eventsFor = (subject, searchHits) => ({
      ...callbacks, signal, searchHits,
      onReviewableOriginal(url, text) {
        if (signal.aborted) return;
        assessedOriginals.add(JSON.stringify([urlKey(url), subject.name]));
        if (reviewFocus === 'personal') {
          for (const statement of linkedInStatements(text, subject.name, url)) acceptFinding(statement, subject);
        }
        const athletics = athleticsCredits(text, subject.name, url);
        const athlete = selfSearch && !athletics.length && athleteBioCredit(text, subject.name, url);
        for (const finding of athletics) acceptFinding(finding, subject);
        if (athlete) acceptFinding(athlete, subject);
        const memory = selfSearch && playerMemoryFinding(text, subject, url);
        if (memory) acceptFinding(memory, subject);
        const credits = scopedReviewCredits(text, subject, Boolean(identify), url);
        if (identify) {
          const firstLine = text.trimStart().split(/\r?\n/u, 1)[0];
          const headline = publishedWorkCredit({ url, passage: firstLine }, subject.name);
          if (headline && !credits.some(credit => credit.passage === headline.passage)) credits.push({ passage: headline.passage });
        }
        for (const credit of identify ? credits : credits.slice(0, 1)) {
          if (playerMemoryFinding(credit.passage, subject, url)) continue;
          const matchedName = multipleForms && matchedFullName(credit.passage, subject.name);
          const original = { url, ...credit, ...(matchedName && { matchedName }) };
          if (activeHop && !independentlyLinked(original, activeHop, nameVariants, confirmedUrls)) {
            unlinkedFollowUp.matchesForReview.push(original);
            unlinkedUrls.add(url);
          } else {
            originalMentions.set(mentionKey(url, original), original);
            acceptedUrls.add(url);
            if (isConfirmedSource(url, confirmedUrls)) recognised.add(url);
          }
        }
      },
      onAssessmentFailure: identify ? () => { assessmentFailed = true; } : undefined,
      onFinding: finding => acceptFinding(finding, subject),
      onCandidate(candidate) {
        if (!signal.aborted) recordStatus(candidate.url,
          unlinkedUrls.has(candidate.url) && !acceptedUrls.has(candidate.url) ? 'unlinked-follow-up' : candidate.status);
      },
    });
    async function assess(subject, hits) {
      try { await provider(subject, eventsFor(subject, hits)); }
      catch (error) {
        if (!(error instanceof OriginalUnavailable)) throw error;
        missingOriginal = true;
      }
    }
    async function runPass(suppliedHits) {
      if (!multipleForms && !suppliedHits) return assess(bound);
      const hits = suppliedHits ?? await retrieve(followUpQuery, { signal }, followUpDisplay);
      const matches = new Map(nameVariants.map(form => [form, []]));
      async function readHit(hit) {
        try { return await readOriginal(hit.url, { signal }, true); }
        catch (error) {
          if (!(error instanceof OriginalUnavailable)) throw error;
          recordStatus(hit.url, 'unavailable');
          missingOriginal = true;
          return null;
        }
      }
      const batchSize = suppliedHits ? coverageReadConcurrency : 1;
      async function assessMatches() {
        for (const [form, matchedHits] of matches) {
          if (matchedHits.length) await assess({ ...bound, name: form }, matchedHits);
          matchedHits.length = 0;
        }
      }
      for (let start = 0; start < hits.length; start += batchSize) {
        const batch = hits.slice(start, start + batchSize);
        const originals = await Promise.all(batch.map(readHit));
        signal.throwIfAborted();
        for (const [index, text] of originals.entries()) {
          if (text === null) continue;
          const hit = batch[index];
          const forms = nameVariants.filter(form => matchedFullName(text, form));
          for (const form of forms) matches.get(form).push(hit);
          if (!forms.length) {
            const shortened = namePlan?.leads.some(form => matchedFullName(text, form));
            recordStatus(hit.url, shortened ? 'shortened-name-only' : 'name-mismatch');
          }
        }
        if (suppliedHits) await assessMatches();
      }
      if (!suppliedHits) await assessMatches();
    }
    await runPass();
    signal.throwIfAborted();
    if (collectSocialLinks) {
      collectSocialLinks = false;
      for (const link of [...ownedLinks.values()].filter(link => !link.status).slice(0, 2)) {
        socialLinks.push(link);
        try {
          const text = await readOriginal(link.targetUrl, { signal });
          link.status = socialOriginalStatus(text, link.matchedName, link.targetUrl);
          if (link.status === 'matched' && !assessedOriginals.has(JSON.stringify([urlKey(link.targetUrl), link.matchedName]))) {
            await assess({ ...bound, name: link.matchedName }, [{ url: link.targetUrl }]);
          }
          else if (link.status === 'unavailable') missingOriginal = true;
        } catch (error) {
          if (!(error instanceof OriginalUnavailable)) throw error;
          link.status = 'unavailable';
          missingOriginal = true;
        }
      }
    }
    const firstPass = session.snapshot();
    if (identify) {
      const baseline = { findings: firstPass.findings, matchesForReview: matchesForReview(firstPass.findings),
        confirmedSourceUrls: [...recognised], ...region(),
        ...(multipleForms && { nameVariants: [...nameVariants] }) };
      if (shouldClarify(baseline)) {
        for (let turn = 0; turn < 2; turn++) {
          if (!await identify.askNext(baseline, infer, signal)) break;
        }
      }
      activeHop = planEvidenceHop(baseline, name, multipleForms ? nameVariants : undefined, identify.decisions);
      if (activeHop) {
        followUpQuery = activeHop.query;
        followUpDisplay = { label: 'Grounded public clue', displayQuery: `"${activeHop.record.matchedName}" [public clue]` };
        followUpEvidence.push(activeHop.record);
        await runPass();
      }
      const accountBlocked = readAccountFailure || searches.some(s => s.reason && s.reason !== 'search-failed');
      if (needsRevealCoverage && !accountBlocked) {
        const current = snapshot();
        const evidence = { ...current, matchesForReview: matchesForReview(current.findings) };
        if (await needsRevealCoverage(evidence)) {
          signal.throwIfAborted();
          const selected = selectedIdentityCandidate(evidence, name, evidence.nameVariants);
          const anchored = selected && (selected.group.profile || selected.confirmedUrls?.length || selected.agreements);
          // A public account, confirmed original, or answered affiliation pins
          // the selected candidate. An unanchored provisional lead can be reranked.
          activeHop = anchored ? { group: selected.group, record: { matchedName: name } } : undefined;
          const clue = selected?.group.rows.map(row => profileProposition(row, name)?.text).find(Boolean);
          const timeout = AbortSignal.timeout(revealCoverageTimeoutMs);
          signal = AbortSignal.any([sessionSignal, timeout]);
          const aborted = Promise.withResolvers();
          const listener = addAbortListener(signal, () => aborted.reject(signal.reason));
          const coverage = async () => runPass(await retrieveRevealCoverage({ signal, clue }));
          try {
            await Promise.race([coverage(), aborted.promise]);
          } catch (error) {
            sessionSignal.throwIfAborted();
            if (!timeout.aborted) throw error;
            coverageTimedOut = true;
          } finally {
            listener[Symbol.dispose]();
          }
        }
      }
      if (coverageTimedOut || missingOriginal || assessmentFailed || searches.some(s => s.status === 'failed')) throw new Error('Search coverage is incomplete.');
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
    answer(promptId, answer) {
      return identify ? identify.answer(promptId, answer) : session.answer(promptId, answer);
    },
  };
}
