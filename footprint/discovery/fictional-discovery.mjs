import { createIdentification } from './identify.mjs';

export const exampleName = 'Mira Vale';

const programmes = {
  'lantern-programme': {
    title: 'Lantern Loop at the Harbour Showcase',
    credits: [
      'Mira Vale built Lantern Loop for the Harbour Showcase.',
      'Mira Vale designed paper switches for Lantern Loop at the Harbour Showcase.',
      'Mira Vale demonstrated a light-up map for Lantern Loop at the Harbour Showcase.',
    ],
  },
  'atlas-programme': {
    title: 'Paper Atlas at the Harbour Showcase',
    credits: ['Mira Vale presented Paper Atlas at the Harbour Showcase.'],
  },
};

export function fictionalSource(slug) {
  if (!Object.hasOwn(programmes, slug)) return null;
  const { title, credits } = programmes[slug];
  return { title, passage: credits.join('\n') };
}

// Rehearse with two fictional namesakes and an offline copy of each programme.
// The search session asks, ranks, and cites these just as it does live results.
export function createExampleDiscovery(_identity, { onQuestion } = {}) {
  const identification = createIdentification(exampleName, onQuestion);
  const controller = new AbortController();
  const findings = [];
  let status = 'pending';
  function snapshot() {
    return { pendingClarification: identification.prompt, identityQuestion: identification.summary,
      status, findings, matchesForReview: [] };
  }
  return {
    snapshot,
    async start() {
      await identification.askOnce([{ title: 'Public event programme' }],
        async () => ({ topic: 'event', question: 'Which public event did you attend recently?' }), controller.signal);
      if (identification.context) {
        for (const [slug, { credits }] of Object.entries(programmes)) {
          for (const claim of credits) {
            findings.push({ category: 'project', claim, sources: [{ url: 'fixture:' + slug, passage: claim }] });
          }
        }
      }
      status = 'complete';
      return snapshot();
    },
    answer: identification.answer,
    interrupt: () => controller.abort(),
  };
}
