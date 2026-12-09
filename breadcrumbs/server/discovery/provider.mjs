import { setTimeout as delay } from 'node:timers/promises';
import { askGemma, assessmentRetryDelay } from './adaption.mjs';
import { combinedProjectClaims, conflictingProfile, creditsFor } from './attribution.mjs';
import { corroboratedCredits, publicClue } from './context-credit.mjs';
import { publicContactFinding } from './self-disclosure.mjs';
import { discover } from './discover.mjs';
import { fetchExaPage, searchExa } from './exa.mjs';
import { containsFullName } from './full-name.mjs';
import { checkClaims } from './grounding.mjs';
import { profileKey, validDiscoveryProfile } from './profile.mjs';
import { instagramPostUrl } from './public-source.mjs';
import { hasSeparateProfiles, scopedReviewCredit, withholdOriginal } from './review-passage.mjs';

export { attributedPassages } from './attribution.mjs';

export function urlKey(value) {
  try {
    const input = new URL(value);
    const instagram = instagramPostUrl(input);
    const url = instagram ?? input;
    if (url.protocol !== 'https:' || url.username || url.password) return null;
    url.hash = '';
    for (const key of [...url.searchParams.keys()]) {
      if (key.startsWith('utm_')) url.searchParams.delete(key);
    }
    if (instagram) url.pathname = url.pathname.slice(0, -1);
    return url.href;
  } catch {
    return null;
  }
}

// reviewedSources is private host configuration. A source record binds exact
// pages and reviewed passages to an identity, and never changes the search query.
export function createFixedProvider({ search = searchExa, read = fetchExaPage,
  ask = askGemma, reviewedSources = [], evidence, broad = false, pageLimit = 5, identityMode = 'profile', matchContext,
  reviewNamedCandidates = false } = {}) {
  if (!Number.isInteger(pageLimit) || pageLimit < 1 || pageLimit > 40) throw new RangeError('Page limit must be between 1 and 40.');
  return async function fixedDiscovery(identity, { signal, onFinding, clarify, onCandidate, onReviewableOriginal, onAssessmentFailure, searchHits }) {
    signal.throwIfAborted();
    const { name, profileUrl } = identity;
    if (!validDiscoveryProfile(profileUrl, identityMode) || typeof name !== 'string' || !name.trim()) throw new Error('Invalid discovery identity.');
    const nameOnly = identityMode === 'name-only';
    const query = [`"${name}"`, profileUrl, 'public projects, presentations, and publications'].filter(Boolean).join(' ');
    const hits = searchHits ?? await search(query, { signal });
    const useAnswer = broad && nameOnly && typeof matchContext === 'function';
    const candidateReview = useAnswer && reviewNamedCandidates;
    const clue = useAnswer ? publicClue(matchContext(), name) : '';
    // The comparison caller can retain this one volunteer's evidence between
    // search rounds. Ordinary live sessions start with a fresh map on each run.
    const identityKey = JSON.stringify([name, profileUrl, clue]);
    const pages = evidence?.get(identityKey) ?? new Map();
    evidence?.set(identityKey, pages);
    const infer = async (instruction, data) => {
      signal.throwIfAborted();
      try {
        return await ask(instruction, data, { signal });
      } catch (error) {
        signal.throwIfAborted();
        const wait = assessmentRetryDelay(error);
        if (wait === null) throw error;
        if (wait > 0) await delay(wait, undefined, { signal });
        return ask(instruction, data, { signal });
      }
    };
    async function assess(check) {
      try {
        return await check();
      } catch (error) {
        signal.throwIfAborted();
        if (!onAssessmentFailure) throw error;
        onAssessmentFailure();
        return null;
      }
    }
    const seen = new Set();
    const pageStatuses = new Map();
    let pageFailure;
    for (const { url, title = '', text: snippet = '' } of hits.slice(0, pageLimit)) {
      signal.throwIfAborted();
      const key = urlKey(url);
      const report = status => onCandidate?.({ url, status });
      if (!key || (!nameOnly && profileKey(key))) { report('excluded'); continue; }
      if (seen.has(key)) { report('duplicate'); continue; }
      seen.add(key);
      const reference = !nameOnly && reviewedSources.find(s => s.name === name && s.profileUrl === profileUrl && urlKey(s.url) === key);
      const preview = title + '\n' + snippet;
      if (!candidateReview && conflictingProfile(preview, identity)) { report('excluded'); continue; }
      if (useAnswer && !clue && !candidateReview) { report('unresolved'); continue; }
      const question = nameOnly
        ? `Does this page on ${new URL(url).hostname} refer to you or to a public activity you took part in?`
        : broad
        ? `Does the name on this page from ${new URL(url).hostname} refer to you as its author, speaker, or participant?`
        : `Does this page on ${new URL(url).hostname} name you as the author or credit your own public work?`;
      let confirmed = false;
      if (!useAnswer && (nameOnly || (!reference && containsFullName(preview, name) && !creditsFor(preview, identity, false, broad).length))) {
        confirmed = await clarify?.(question, url) === 'yes';
        signal.throwIfAborted();
        if (!confirmed) { report('unresolved'); continue; }
      }
      let text;
      try {
        text = await read(url, { signal });
      } catch (error) {
        signal.throwIfAborted();
        pageFailure = error;
        report('unavailable');
        continue;
      }
      if (broad && !containsFullName(text, name)) { report('name-mismatch'); continue; }
      if (broad ? withholdOriginal(text, identity, title, candidateReview) : conflictingProfile(text, identity)) { report('excluded'); continue; }
      const disclosure = broad && !nameOnly && await publicContactFinding(text, identity, url, clarify);
      signal.throwIfAborted();
      if (disclosure) onFinding(disclosure);
      let credits = creditsFor(text, identity, confirmed || useAnswer, broad);
      if (candidateReview) {
        const mixed = hasSeparateProfiles(text, identity);
        credits = credits.filter(credit => {
          const scoped = scopedReviewCredit(credit.original, identity);
          return scoped && (!mixed || scoped.profileLinks?.length);
        });
        credits = credits.map(credit => ({ ...credit, attribution: 'The original credits a person with this exact name.' }));
      }
      if (useAnswer && clue) credits = corroboratedCredits(text, identity, clue, credits);
      if (!useAnswer && !reference && !confirmed && !credits.length && creditsFor(text, identity, true, broad).length) {
        confirmed = await clarify?.(question, url) === 'yes';
        signal.throwIfAborted();
        if (!confirmed) { report('unresolved'); continue; }
        credits = creditsFor(text, identity, true, broad);
      }
      if (broad) onReviewableOriginal?.(url, text);
      const flat = text.replace(/\s+/g, ' ');
      const passages = [...new Set([...credits.map(credit => credit.passage),
        ...(reference?.passages ?? []).filter(p => p.trim() && flat.includes(p) && (!broad || containsFullName(p, name)))])];
      const record = { url, text, projectLinks: [], checkedCombinations: new Set() };
      pages.set(key, record);
      pageStatuses.set(url, disclosure ? 'verified' : useAnswer && !credits.length ? 'unresolved' : 'checked');
      if (!passages.length) continue;
      const page = { url, source: new URL(url).hostname, text: passages.join('\n\n'), passages, credits,
        attribution: candidateReview && !clue ? `Check what this original attributes to a person named ${name}.` : useAnswer
          ? `A public clue from the volunteer's answer appears in a source credit with the name ${name}. Check which detail the original attributes to this person.`
          : `Public source for ${name}, matched by profile link, host review, or volunteer confirmation. Check which activity the original actually attributes to this person.` };
      const supported = await assess(() => verifyPage(page, infer, broad, name, clue));
      if (!supported) {
        pageStatuses.set(url, 'unresolved');
        continue;
      }
      for (const finding of supported) {
        signal.throwIfAborted();
        onFinding(finding);
        const project = credits.find(credit => credit.passage === finding.claim && credit.project)?.project;
        if (project && urlKey(project.url)) record.projectLinks.push({ finding, title: project.label, target: urlKey(project.url) });
      }
      if (supported.length) pageStatuses.set(url, 'verified');
    }
    for (const candidate of combinedProjectClaims(pages, broad ? name : undefined)) {
      const [finding] = await assess(() => checkClaims([candidate], infer, broad ? name : undefined, clue)) ?? [];
      signal.throwIfAborted();
      if (!finding) continue;
      onFinding(finding);
      for (const source of finding.sources) {
        if (pageStatuses.has(source.url)) pageStatuses.set(source.url, 'verified');
      }
    }
    for (const [url, status] of pageStatuses) onCandidate?.({ url, status });
    signal.throwIfAborted();
    if (pageFailure) throw pageFailure;
  };
}

async function verifyPage(page, infer, broad, name, clue) {
  const selected = await discover([page], infer, broad, name);
  for (const finding of selected) {
    const credit = page.credits.find(item => item.passage === finding.claim);
    if (credit) {
      finding.sources[0].passage = credit.original;
      finding.sources[0].attribution = credit.attribution;
    } else {
      finding.sources[0].attribution = 'The host reviewed this exact passage on the original page for the confirmed volunteer.';
    }
  }
  return checkClaims(selected, infer, broad ? name : undefined, clue);
}

export const fixedDiscovery = createFixedProvider();
