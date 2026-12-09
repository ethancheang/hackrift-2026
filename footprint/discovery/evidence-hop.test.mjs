import assert from 'node:assert/strict';
import test from 'node:test';
import { reviewPublicEvidence } from './binary-review.mjs';
import { createGuidedDiscovery } from './guided.mjs';

const name = 'Mira Vale';
const athlete = 'https://worldathletics.org/athletes/example/mira-vale-12345678';
const biography = 'https://www.linkedin.com/in/mira-example';
const report = 'https://programme.example/relay';
const namesake = 'https://festival.example/results';
const otherProfile = 'https://github.com/mira-namesake';
const assessor = async (_instruction, { options, pages, findings }) => options ? { option: 0 } :
  pages ? { selections: pages[0].excerpts.slice(0, 1).map((_, excerpt) => ({ page: 0, excerpt, category: 'community' })) } :
    { supportedIds: findings.map(finding => finding.id) };

function play({ confirmedSourceUrls = [], initial, followUp, originals, selfSearch = true }) {
  const queries = [], reads = [];
  const run = createGuidedDiscovery({ name, profileUrl: '', confirmedSourceUrls }, { identityMode: 'name-only', selfSearch,
    search: async query => {
      queries.push(query);
      if (queries.length === 1) return initial.map(url => ({ url, title: name }));
      if (queries.length <= 4) return [];
      return (typeof followUp === 'function' ? followUp() : followUp).map(url => ({ url, title: name }));
    },
    read: async url => { reads.push(url); return originals.get(url) ?? 'An unrelated public report.'; },
    ask: assessor });
  return { run, queries, reads };
}

test('one athletics hop keeps independently linked results, filters namesakes, and caps extra reads at four', async () => {
  const fallback = ['one', 'two', 'three', 'four'].map(id => 'https://' + id + '.example/results');
  const { run, queries, reads } = play({ confirmedSourceUrls: [athlete], initial: [],
    followUp: [report, namesake, ...fallback], originals: new Map([
      [athlete, 'Mira VALE\n\n400m 200m 100m\n\nBirth details unavailable'],
      [report, '[Mira Vale](' + athlete + ') competed at the Harbour Relay tournament.'],
      [namesake, '[Mira Vale](' + otherProfile + ') competed at the Harbour Relay tournament.'],
    ]) });
  const result = await run.start();
  assert.equal(result.status, 'complete');
  assert.equal(queries.length, 5);
  assert.match(queries.at(-1), /"Mira VALE" "400m".*race results/iu);
  assert.equal(reads.length, 5);
  assert.equal(result.decisions, undefined);
  const review = reviewPublicEvidence(result, name);
  assert.equal(review.followUpEvidence[0].sourceUrl, athlete);
  assert.doesNotMatch(JSON.stringify(review.followUpEvidence), /birth/iu);
  assert.ok(review.findings.some(row => row.sources[0].url === athlete && row.playerConfirmedSource));
  assert.ok(review.findings.some(row => row.sources[0].url === report && !row.playerConfirmedSource));
  assert.ok(review.filteredOut.some(row => row.sources[0].url === namesake && /no independently supported link/u.test(row.reason)));
  assert.ok(!review.findings.some(row => row.sources[0].url === namesake));
});

test('an exact-name member biography can lead to a race search but sport alone cannot join the race original', async () => {
  const originals = new Map([[biography, '# Mira Vale\nTrack and field athlete'], [namesake, 'Mira Vale competed at the Harbour Relay tournament.']]);
  const { run, queries } = play({ initial: [biography], followUp: [namesake], originals });
  const result = await run.start();
  assert.equal(result.status, 'complete');
  assert.equal(queries.length, 5);
  assert.ok(queries.at(-1).includes('race competition results'));
  assert.equal(result.followUpEvidence[0].sourceUrl, biography);
  const review = reviewPublicEvidence(result, name);
  assert.ok(review.findings.some(row => row.sources[0].url === biography && !row.playerConfirmedSource));
  assert.ok(review.filteredOut.some(row => row.sources[0].url === namesake && /no independently supported link/u.test(row.reason)));
  const thirdParty = play({ initial: [biography], followUp: [], originals, selfSearch: false });
  await thirdParty.run.start();
  assert.deepEqual(thirdParty.reads, []);
});

test('a failed follow-up retains the original findings and reports incomplete coverage', async () => {
  const { run } = play({ confirmedSourceUrls: [athlete], initial: [],
    followUp: () => { throw Object.assign(Error('offline'), { code: 'exa-rate-limited' }); },
    originals: new Map([[athlete, 'Mira Vale\n800m']]) });
  const result = await run.start();
  assert.equal(result.status, 'incomplete');
  assert.equal(result.reason, 'exa-rate-limited');
  assert.ok(reviewPublicEvidence(result, name).findings.some(row => row.playerConfirmedSource));
});

test('a signed public event can ground a pivot, while a private family recollection never becomes search text', async () => {
  const signed = 'https://newsletter.example/showcase';
  const memory = 'https://portfolio.example/recollection';
  const originals = new Map([[signed, '# I attended Harbour Festival. | Mira Vale'],
    [memory, 'By Mira Vale\nI learnt to play chess with my grandma.']]);
  const event = play({ initial: [signed], followUp: [], originals });
  const first = await event.run.start();
  assert.match(event.queries.at(-1), /"Harbour Festival"/u);
  assert.equal(first.followUpEvidence[0].sourceUrl, signed);
  const player = play({ initial: [memory], followUp: [], originals });
  const review = reviewPublicEvidence(await player.run.start(), name);
  assert.equal(player.queries.length, 4);
  assert.doesNotMatch(player.queries.join(' '), /grandma|chess/iu);
  assert.ok(review.findings.some(row => row.category === 'anecdote' && row.attribution === 'provisional' && !row.playerConfirmedSource));
  const thirdParty = play({ initial: [memory], followUp: [], originals, selfSearch: false });
  assert.equal(reviewPublicEvidence(await thirdParty.run.start(), name).findings.length, 0);
});
