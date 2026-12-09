import assert from 'node:assert/strict';
import test from 'node:test';
import { collectCandidates } from './evidence-ranking.mjs';
import { createGuidedDiscovery } from './guided.mjs';
import { playerMemoryFinding, signedExposure } from './player-memory.mjs';
import { createSearchSession } from './workflow.mjs';

const name = 'Mira Vale', url = 'https://artist.example/journal';
const header = '# Scrapbook\nBy Mira Vale\n';

test('a signed caption supplies both the reported memory and its original words', () => {
  for (const [caption, fact] of [
    ['I shared an old photo from my first race.', 'shared an old photo from their first race'],
    ['I learnt to bake bread with my grandmother.', 'learnt to bake bread with family'],
    ['In my spare time, I enjoy making pottery.', 'enjoy making pottery'],
  ]) {
    const finding = playerMemoryFinding(header + caption, { name }, url);
    assert.ok(finding.claim.includes(fact));
    const [group] = collectCandidates({ findings: [finding] }, name, 'live');
    assert.equal(group.rows[0].passage, finding.claim);
    assert.equal(group.rows[0].sources[0].passage, 'By Mira Vale\n' + caption);
    assert.deepEqual(collectCandidates({ findings: [{ ...finding, claim: name + ' won the race.' }] }, name, 'live'), []);
  }
});

test('a signed birthday can be reviewed as an exposure without storing the date', () => {
  const exposure = { kind: 'birthday', matchedName: name, url };
  for (const line of ['My birthday is on 14 March.', 'I was born on May 3rd.']) {
    assert.deepEqual(signedExposure(header + line, [name], url), exposure);
  }
  for (const line of ['My sister was born on May 3rd.', 'My birthday is a mystery.', 'The next concert is 4 May.']) {
    assert.equal(signedExposure(header + line, [name], url), null);
  }
  assert.equal(signedExposure('By Avery Vale\nMy birthday is 14 March.', [name], url), null);
});

test('uncredited photos, comment threads, other authors, and disclosures about a named relative stay out', () => {
  for (const original of [
    'Mira Vale\nI shared an old photo from my first race.',
    'By Avery Vale\nI shared an old photo from my first race. Mira Vale was there.',
    header + 'Comments\nI shared an old photo from my first race.',
    header + 'Here is a childhood photo of my sister.',
    header + 'I learnt to bake with my mother, Jane Vale.',
    header + 'I did not share an old photo from my first race.',
    header + 'I shared an old photo from my first race at 21 Example Road.',
  ]) assert.equal(playerMemoryFinding(original, { name }, url), null);
});

test('the cited excerpt ends before names and locations in an explicitly shared photo caption', () => {
  const original = 'By [Mira Vale](https://artist.example/about)\nI shared a family photo at 21 Example Road with Alex.';
  const finding = playerMemoryFinding(original, { name }, url);
  assert.equal(finding.claim, 'Mira Vale wrote that they shared a family photo.');
  assert.equal(finding.sources[0].passage, 'By Mira Vale\nI shared a family photo […]');
  assert.doesNotMatch(JSON.stringify(finding), /Alex|Example Road/u);
  const [group] = collectCandidates({ findings: [finding] }, name, 'live');
  assert.deepEqual(group.rows[0].sources, finding.sources);
  const self = playerMemoryFinding(header + 'I posted an awkward photo of myself.', { name }, url);
  assert.equal(self.claim, 'Mira Vale wrote that they posted an awkward photo of themselves.');
});

test('ordinary self-search consent admits a signed family caption without a separate permission prompt', async () => {
  const text = header + 'I shared a family photo from our concert.\nI am based in Singapore.';
  const providers = { search: async () => [{ url, title: name + ' | Scrapbook' }], read: async () => text };
  const session = createSearchSession({ firstName: 'Mira', lastName: 'Vale', consent: true,
    ask: async () => ({ selections: [], supportedIds: [] }),
    createDiscovery: (identity, options) => createGuidedDiscovery(identity, { ...options, ...providers }),
  });
  try {
    session.start();
    const state = await session.waitForInput();
    assert.equal(state.status, 'complete');
    const memory = state.findings.find(row => row.sources.some(source => source.selfDisclosure));
    assert.equal(memory.claim, 'Mira Vale wrote that they shared a family photo.');
    assert.equal(memory.attribution, 'provisional');
    assert.match(memory.sources[0].exposure, /personal photo/u);
    assert.doesNotMatch(memory.line, /\byou (?:posted|shared)\b/iu);
  } finally { session.end(); }
});
