// Player-facing status for a live search that never started.
// A denied or missing Exa key and a missing Adaption key are configuration,
// not a search that ran and found little.

export const SEARCH_NOT_CONFIGURED = 'Live search isn’t configured';

const unconfigured = new Set(['exa-access-denied', 'adaption-not-configured']);

export function searchNotConfigured(reason) {
  return unconfigured.has(reason);
}

// Provider failures already stored on the session. The HUD uses the short
// status; the server log names the step. Configuration gaps stay separate.
const providerFailures = new Map([
  ['reveal-coverage-timeout', { step: 'Exa', why: 'the extra public-credit search timed out', hud: 'Search timed out' }],
  ['search-failed', { step: 'Exa', why: 'a search request failed', hud: 'Search failed' }],
  ['original-unavailable', { step: 'Exa', why: 'an original page could not be retrieved', hud: 'Search failed' }],
  ['exa-rate-limited', { step: 'Exa', why: 'the search was rate limited', hud: 'Search failed' }],
  ['exa-payment-required', { step: 'Exa', why: 'the account could not run the search', hud: 'Search failed' }],
  ['evidence-check-failed', { step: 'Gemma/Adaption', why: 'the evidence check failed', hud: 'Search failed' }],
  ['provider-failed', { step: 'Exa or Gemma/Adaption', why: 'the provider did not finish the search', hud: 'Search failed' }],
]);

export function searchFailureStatus(reason) {
  return providerFailures.get(reason)?.hud ?? '';
}

export function searchFailureLog(reason) {
  const failure = providerFailures.get(reason);
  if (!failure) return '';
  return `Search incomplete: ${failure.step} failed because ${failure.why}.`;
}

export function speechFailureLog(error) {
  const why = error?.name === 'TimeoutError' ? 'the request timed out'
    : Number.isInteger(error?.status) && error.status >= 400 && error.status <= 599 ? 'HTTP ' + error.status
    : 'speech is unavailable';
  return `ElevenLabs failed because ${why}.`;
}
