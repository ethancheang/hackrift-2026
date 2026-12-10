// Player-facing status for a live search that never started.
// A denied or missing Exa key and a missing Adaption key are configuration,
// not a search that ran and found little.

export const SEARCH_NOT_CONFIGURED = 'Live search isn’t configured';

const unconfigured = new Set(['exa-access-denied', 'adaption-not-configured']);

export function searchNotConfigured(reason) {
  return unconfigured.has(reason);
}
