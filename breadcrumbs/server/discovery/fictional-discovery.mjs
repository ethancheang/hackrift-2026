import { createIdentification } from './identify.mjs';
import { discoveryFirstName, discoveryName } from './full-name.mjs';

import { programmes } from './fictional-sources.mjs';

export const exampleName = 'Mira Vale';

export { fictionalSource } from './fictional-sources.mjs';

// Rehearse with two fictional namesakes and an offline copy of each programme.
// The search session asks, ranks, and cites these just as it does live results.
export function createExampleDiscovery(input, { onQuestion, shouldClarify = () => Object.keys(programmes).length > 1 } = {}) {
  const defaultName = input.name === undefined ? exampleName : undefined;
  const name = discoveryName(input, defaultName);
  const identification = createIdentification(name, onQuestion, 'fictional', undefined, discoveryFirstName(input, defaultName));
  const controller = new AbortController();
  const findings = Object.entries(programmes).flatMap(([slug, { credits }]) => credits.map(([category, claim]) => ({
    category, claim, sources: [{ url: 'fixture:' + slug, passage: claim }],
  })));
  let status = 'pending';
  function snapshot() {
    return { pendingClarification: identification.prompt, decisions: identification.decisions,
      status, findings, matchesForReview: [] };
  }
  return {
    snapshot,
    async start() {
      for (let turn = 0; turn < 2 && shouldClarify(snapshot()); turn++) {
        if (!await identification.askNext(snapshot(), undefined, controller.signal)) break;
      }
      status = 'complete';
      return snapshot();
    },
    answer: identification.answer,
    interrupt: () => controller.abort(),
  };
}
