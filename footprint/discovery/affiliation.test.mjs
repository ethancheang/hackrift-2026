import assert from 'node:assert/strict';
import test from 'node:test';
import { affiliationCategory } from './affiliation.mjs';
import { collectCandidates, rankCandidates, selectFindings } from './evidence-ranking.mjs';
import { createGuidedDiscovery } from './guided.mjs';
import { createSearchSession } from './workflow.mjs';

const name = 'Mira Vale';
const url = 'https://arts.example/programme';

test('only a named subject’s explicit employment or education relationship earns that category', () => {
  for (const [predicate, expected] of [
    ['was employed by Bright Labs until 2019.', 'employer'],
    ['is a founding software engineer at Bright Labs.', 'employer'],
    ['graduated from North Harbour Polytechnic in 2018.', 'school'],
    ['is a student at North Harbour University.', 'school'],
    ['gave a talk at North Harbour University.', null],
    ['introduced her teammate who worked at Bright Labs.', null],
    ['worked at the Harbour Showcase as a volunteer.', null],
    ['worked at North Harbour University open day.', null],
    ['was never employed by Bright Labs.', null],
    ['graduated from a workshop at North Harbour University.', null],
  ]) assert.equal(affiliationCategory(name + ' ' + predicate, name), expected, predicate);
  assert.equal(affiliationCategory(name + '’s teammate worked at Bright Labs.', name), null);
});

test('the live workflow verifies named public affiliations and preserves historical wording and evidence', async () => {
  for (const [category, claim, clue] of [
    ['employer', name + ' previously worked for Bright Labs until 2019.', 'Bright Labs'],
    ['school', name + ' graduated from North Harbour Polytechnic in 2018.', 'North Harbour Polytechnic'],
    ['talk', name + ' gave a talk at North Harbour University.', 'North Harbour University'],
  ]) {
    let grounded = 0;
    const search = createSearchSession({ name, mode: 'live', consent: true,
      createDiscovery: (identity, options) => createGuidedDiscovery(identity, { ...options,
        search: async () => [{ url, title: name + ' in the public programme' }], read: async () => claim,
        ask: async (_instruction, data) => {
          if (data.publicTopics) return { topic: 'event', question: 'Which public event did you attend?' };
          if (data.pages) return { selections: [{ page: 0, excerpt: 0, category }] };
          if (data.findings) { grounded++; return { supportedIds: data.findings.map(f => f.id) }; }
          return { clue };
        },
      }),
    });
    search.start();
    const ready = await search.waitForInput();
    assert.ok(search.answer(ready.prompt.id, clue));
    const result = await search.waitForInput();
    assert.ok(grounded > 0);
    assert.deepEqual(result.findings.map(f => [f.category, f.attribution, f.claim]), [[category, 'direct', claim]]);
    assert.equal(result.findings[0].sources[0].passage, claim);
    search.end();
  }
});

test('review-only affiliations stay provisional and unsupported model categories are withheld', () => {
  const claim = name + ' is employed by Bright Labs.';
  const review = collectCandidates({ matchesForReview: [{ url, passage: claim }] }, name, 'live');
  const findings = selectFindings(rankCandidates(review, name, ['Bright Labs']), name);
  assert.deepEqual(findings.map(f => [f.category, f.attribution]), [['employer', 'provisional']]);
  for (const [category, passage] of [
    ['school', name + ' gave a talk at North Harbour University.'],
    ['employer', name + ' said her teammate worked for Bright Labs.'],
  ]) {
    const group = collectCandidates({ findings: [{ category, claim: passage, sources: [{ url, passage }] }] }, name, 'live');
    assert.deepEqual(group, []);
  }
});
