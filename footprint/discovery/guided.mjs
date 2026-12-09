import { randomUUID } from 'node:crypto';
import { askGemma } from './adaption.mjs';
import { discoveryFirstName, discoveryName, discoverySearchNames, matchedFullName } from './full-name.mjs';
import { exaAccountFailure, fetchExaPage, searchExa } from './exa.mjs';
import { createFixedProvider as createEvidenceProvider, urlKey } from './provider.mjs';
import { scopedReviewCredits } from './review-passage.mjs';
import { createLiveDiscovery } from './session.mjs';
import { createRetrieval, independentQuery, publisher } from './retrieval.mjs';
import { createIdentification } from './identify.mjs';
import { publishedWorkCredit } from './work-credit.mjs';
import { athleteBioCredit, athleticsCredit } from './athletics-credit.mjs';
import { isConfirmedSource, validateConfirmedSourceUrls, validateReferenceSourceUrls } from './confirmed-sources.mjs';
import { independentlyLinked, planEvidenceHop } from './evidence-hop.mjs';
import { playerMemoryFinding, signedExposure } from './player-memory.mjs';
import { extractSingaporeEvidence } from './singapore-evidence.mjs';
import { ownedSocialLinks, socialOriginalBody, socialOriginalStatus, socialTarget } from './social-links.mjs';
import { linkedInStatements } from './linkedin-fallback.mjs';

const planningInstruction = 'Select one distinctive public work, activity, event, club, or publication title named in the supplied verified passages. Copy the title verbatim. Omit contact details, locations of regular activities, people’s names, and private identifiers. Return only JSON {"clue":"exact title"}, or an empty clue if none qualifies.';
class OriginalUnavailable extends Error {}

export function createGuidedDiscovery(input, {
  search = searchExa, read = fetchExaPage, ask = askGemma, now = () => performance.now(),
  sessionId = randomUUID(), identityMode = 'profile', onQuestion, shouldClarify = () => true, initialSearches, selfSearch = false, reviewFocus = 'all', requiredCountry,
} = {}) {
  const name = discoveryName(input);
  const namePlan = input.firstName !== undefined ? discoverySearchNames(input) : undefined;
  const nameVariants = namePlan?.full ?? [name];
  const multipleForms = nameVariants.length > 1 || Boolean(namePlan?.leads.length);
  const { profileUrl } = input;
  const identity = { name, profileUrl };
  const identify = identityMode === 'name-only'
    ? createIdentification(name, onQuestion, 'live', multipleForms ? nameVariants : undefined, discoveryFirstName(input)) : null;
  const confirmedUrls = validateConfirmedSourceUrls(input.confirmedSourceUrls);
  const { searches, candidates, retrieve, recordStatus } = createRetrieval({ identity, search, now, initialSearches, namePlan,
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
  let missingOriginal = false, assessmentFailed = false;
  let readAccountFailure;
  let followUpDisplay;
  const elapsed = () => startedAt === undefined ? 0 : Math.round((stoppedAt ?? now()) - startedAt);

  const mentionKey = (url, credit) => identify ? JSON.stringify([urlKey(url), credit.passage, credit.profileLinks ?? [], credit.matchedName]) : urlKey(url);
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
    const accountIssue = searches.find(s => s.reason && s.reason !== 'search-failed')?.reason ?? readAccountFailure;
    const coverageIssue = accountIssue ?? (failed ? 'search-failed' : missingOriginal ? 'original-unavailable' :
      assessmentFailed ? 'evidence-check-failed' : null);
    const reason = state?.reason === 'provider-failed' ? coverageIssue ?? state.reason : state?.reason ?? coverageIssue;
    const findings = state?.findings ?? [];
    return {
      status, reason, findings, firstVerifiedMs, elapsedMs: elapsed(), ...region(),
      ...(recognised.size > 0 && { confirmedSourceUrls: [...recognised] }),
      ...(selfExposures.size && { selfExposures: [...selfExposures.values()].map(row => ({ ...row })) }),
      ...(followUpEvidence.length && { followUpEvidence: structuredClone(followUpEvidence), unlinkedFollowUp: structuredClone(unlinkedFollowUp) }),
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
    const originalCache = new Map();
    const ownedLinks = new Map();
    const assessedOriginals = new Set();
    let collectSocialLinks = Boolean(identify && requiredCountry === 'SG' && reviewFocus === 'personal');
    async function readOriginal(url, options) {
      const key = urlKey(url) + new URL(url).hash;
      if (originalCache.has(key)) return originalCache.get(key);
      signal.throwIfAborted();
      pageReads++;
      try {
        let original = await read(url, options);
        signal.throwIfAborted();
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
        if (multipleForms || requiredCountry === 'SG') originalCache.set(key, original);
        return original;
      } catch (error) {
        signal.throwIfAborted();
        readAccountFailure ??= exaAccountFailure(error);
        throw new OriginalUnavailable('Original unavailable.');
      }
    }
    const provider = createEvidenceProvider({
      evidence: new Map(), broad: true, pageLimit: 12, identityMode, ask: infer,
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
      ...callbacks, searchHits,
      onReviewableOriginal(url, text) {
        if (signal.aborted) return;
        assessedOriginals.add(JSON.stringify([urlKey(url), subject.name]));
        if (reviewFocus === 'personal') {
          for (const statement of linkedInStatements(text, subject.name, url)) acceptFinding(statement, subject);
        }
        const athlete = athleticsCredit(text, subject.name, url) || (selfSearch && athleteBioCredit(text, subject.name, url));
        if (athlete) acceptFinding(athlete, subject);
        const memory = selfSearch && playerMemoryFinding(text, subject, url);
        if (memory) acceptFinding(memory, subject);
        const credits = scopedReviewCredits(text, subject, Boolean(identify));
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
    async function runPass() {
      if (!multipleForms) return assess(bound);
      const hits = await retrieve(followUpQuery, { signal }, followUpDisplay);
      const matches = new Map(nameVariants.map(form => [form, []]));
      for (const hit of hits) {
        let text;
        try { text = await readOriginal(hit.url, { signal }); }
        catch (error) {
          if (!(error instanceof OriginalUnavailable)) throw error;
          recordStatus(hit.url, 'unavailable');
          missingOriginal = true;
          continue;
        }
        const forms = nameVariants.filter(form => matchedFullName(text, form));
        for (const form of forms) matches.get(form).push(hit);
        if (!forms.length) {
          const shortened = namePlan.leads.some(form => matchedFullName(text, form));
          recordStatus(hit.url, shortened ? 'shortened-name-only' : 'name-mismatch');
        }
      }
      for (const [form, matchedHits] of matches) {
        if (matchedHits.length) await assess({ ...bound, name: form }, matchedHits);
      }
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
        followUpDisplay = { label: 'Grounded public activity', displayQuery: `"${activeHop.record.matchedName}" [public activity]`,
          objective: reviewFocus === 'personal'
            ? 'Find an original public caption, club programme, event result, or interview tying this person to the named activity. Look for another personal fact and an explicit link to the original profile.'
            : 'Find original public programmes, reports, or publications that credit the named person for this activity. Prefer original results or explicit member links.' };
        followUpEvidence.push(activeHop.record);
        await runPass();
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
    answer(promptId, answer) {
      return identify ? identify.answer(promptId, answer) : session.answer(promptId, answer);
    },
  };
}
