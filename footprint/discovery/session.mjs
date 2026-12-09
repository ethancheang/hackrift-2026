import { randomUUID } from 'node:crypto';
import { normaliseClaim } from './discover.mjs';
import { fixedDiscovery, urlKey } from './provider.mjs';
import { validDiscoveryProfile } from './profile.mjs';

const nonempty = value => typeof value === 'string' && value.trim().length > 0;

// Allocate one handle per server session. The session service supplies the
// host-only binding separately from anything submitted by the player.
export function createLiveDiscovery(provider = fixedDiscovery, { identityMode = 'profile' } = {}) {
  if (typeof provider !== 'function') throw new TypeError('A live discovery provider is required.');
  let state = null, controller, completion, resolveCompletion, identity;
  let ended = false;
  let resolvePrompt;

  function snapshot() {
    return structuredClone(state);
  }

  function clarify(question, url) {
    if (state?.searchState !== 'pending') return Promise.resolve('skip');
    if (!nonempty(question) || resolvePrompt) throw new Error('Invalid clarification request.');
    state.pendingClarification = { promptId: randomUUID(), question };
    if (urlKey(url)) state.pendingClarification.url = url;
    return new Promise(resolve => { resolvePrompt = resolve; });
  }

  function answer(promptId, choice) {
    if (!resolvePrompt || state.pendingClarification.promptId !== promptId ||
        !['yes', 'no', 'skip'].includes(choice)) return false;
    state.pendingClarification = null;
    resolvePrompt(choice);
    resolvePrompt = undefined;
    return true;
  }

  function finish(searchState, reason, abort = false) {
    if (state?.searchState !== 'pending') return;
    if (resolvePrompt) answer(state.pendingClarification.promptId, 'skip');
    state.searchState = searchState;
    state.reason = reason;
    if (abort) controller.abort();
    resolveCompletion(snapshot());
  }

  function onFinding(finding) {
    if (state?.searchState !== 'pending') return;
    if (![finding?.id, finding?.claim, finding?.category].every(nonempty) ||
        !Array.isArray(finding.sources) || !finding.sources.length ||
        finding.sources.some(source => !nonempty(source?.url))) {
      finish('incomplete', 'invalid-finding', true);
      return;
    }
    const existing = state.findings.find(entry => entry.id === finding.id);
    if (existing && normaliseClaim(existing.claim) !== normaliseClaim(finding.claim)) {
      finish('incomplete', 'conflicting-finding', true);
      return;
    }
    if (existing) {
      for (const source of finding.sources) {
        if (!existing.sources.some(s => s.url === source.url && s.passage === source.passage)) {
          existing.sources.push(structuredClone(source));
        }
      }
    } else {
      const { id, claim, category, sources } = finding;
      state.findings.push({ id, claim, category, sources: structuredClone(sources), origin: 'live' });
    }
  }

  function start({ sessionId, binding, submitted, optIn }) {
    if (ended) throw new Error('The session has ended.');
    if (optIn !== true || !nonempty(sessionId) || binding?.sessionId !== sessionId ||
        !nonempty(binding.name) || !validDiscoveryProfile(binding.profileUrl, identityMode) ||
        submitted?.name !== binding.name || submitted?.profileUrl !== binding.profileUrl) {
      throw new Error('Live discovery requires consent and the confirmed identity for this session.');
    }
    if (state) {
      if (state.sessionId !== sessionId || identity.name !== binding.name || identity.profileUrl !== binding.profileUrl) {
        throw new Error('This discovery handle already belongs to another session or profile.');
      }
      return completion.then(value => structuredClone(value));
    }

    identity = { name: binding.name, profileUrl: binding.profileUrl };
    state = { sessionId, mode: 'live', searchState: 'pending', findings: [], candidates: [],
      pendingClarification: null, ended: false, reason: null };
    controller = new AbortController();
    completion = new Promise(resolve => { resolveCompletion = resolve; });
    // Install the completion promise before invoking the provider so even a
    // synchronous callback or retry observes the same pending run.
    (async () => {
      try {
        await provider({ ...identity }, { signal: controller.signal, onFinding, clarify,
          onCandidate({ url, status }) {
            if (state.searchState === 'pending') state.candidates.push({ url, status });
          } });
        finish('complete', null);
      } catch {
        finish('incomplete', 'provider-failed', true);
      }
    })();
    return completion.then(value => structuredClone(value));
  }

  return {
    start,
    snapshot,
    answer,
    interrupt() {
      finish('incomplete', 'interrupted', true);
      return snapshot();
    },
    end() {
      ended = true;
      identity = null;
      if (state) state.ended = true;
      finish('incomplete', 'session-ended', true);
      return snapshot();
    },
  };
}
