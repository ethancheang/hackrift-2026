import assert from 'node:assert/strict';
import test from 'node:test';
import { collectCandidates, rankCandidates, selectFindings, shouldClarifyResult } from './evidence-ranking.mjs';
import { publicMemberUrl, scopedReviewCredit } from './review-passage.mjs';
import { athleticsCredit } from './athletics-credit.mjs';

const name = 'Mira Vale';
const identity = { name, profileUrl: '' };
const clues = ['Harbour Showcase', 'Lantern Loop'];
const first = 'https://festival.example/programme';
const second = 'https://exhibition.example/credits';
const member = (id, domain = 'github.com/') => '[' + name + '](https://' + domain + id + ')';

function credit(who, activity, url) {
  const passage = who + ' ' + activity + ' on Lantern Loop at the Harbour Showcase.';
  return { category: 'project', claim: passage, sources: [{ url, passage }] };
}

function evaluate(findings, matchesForReview = []) {
  const groups = collectCandidates({ findings, matchesForReview }, name, 'live');
  return selectFindings(rankCandidates(groups, name, clues), name);
}

test('a shared project and event cannot merge two namesakes or unlinked original pages', () => {
  for (const [a, b] of [
    [member('mira-alpha'), member('mira-beta')],
    [name, name],
    [member('mira-alpha'), name],
  ]) {
    const findings = evaluate([credit(a, 'built paper switches', first), credit(b, 'played drums', second)]);
    assert.equal(findings.length, 1);
    assert.equal(findings[0].attribution, 'provisional');
    assert.deepEqual(findings[0].sources.map(s => s.url), [first]);
  }
});

test('a conflicting member in a review-only credit cannot support a direct match across sources', () => {
  const a = credit(member('mira-alpha', 'sg.linkedin.com/in/'), 'built paper switches', first);
  const b = credit(member('mira-beta', 'www.linkedin.com/in/'), 'played drums', second);
  const review = scopedReviewCredit(b.sources[0].passage, identity);
  assert.deepEqual(review.profileLinks, ['https://www.linkedin.com/in/mira-beta']);
  const findings = evaluate([a], [{ url: second, ...review }]);
  assert.equal(findings[0].attribution, 'provisional');
  assert.equal(findings.length, 1);
  assert.deepEqual(findings[0].sources.map(s => s.url), [first]);
});

test('a model label cannot turn an unlabelled list of names into a work claim', () => {
  const passage = 'Mira Vale, Alice Shore, Rowan B.';
  const arm = { findings: [{ category: 'contribution', claim: passage, sources: [{ url: first, passage }] }] };
  assert.equal(collectCandidates(arm, name, 'live').length, 0);
});

test('only a member link explicitly labelled with the name inside the selected original credit can join pages', () => {
  assert.equal(publicMemberUrl('https://github.com/mira-alpha/lantern-loop'), null);
  assert.equal(publicMemberUrl('https://github.com/settings'), null);
  assert.equal(publicMemberUrl('https://github.com/organizations'), null);
  const plain = credit(name, 'built paper switches', first).claim;
  assert.deepEqual(scopedReviewCredit(plain + '\n\n' + member('another-mira') + ' wrote a paper.', identity), { passage: plain });
  assert.deepEqual(scopedReviewCredit(name + ' worked with [Pete Finch](https://github.com/pete-finch) on Lantern Loop.', identity),
    { passage: name + ' worked with Pete Finch on Lantern Loop.' });
  const a = credit(member('mira-one'), 'built paper switches', first);
  const b = credit(member('MIRA-ONE'), 'played drums', second);
  assert.deepEqual(evaluate([a, b]).map(f => f.attribution), ['direct', 'direct']);
});

test('citations retain safe fragments while canonical keys deduplicate equivalent links', () => {
  const who = member('mira-one');
  const exactUrl = first + '?utm_source=news#paper-switches';
  const a = credit(who, 'built paper switches', exactUrl);
  const duplicate = credit(who, 'built paper switches', first + '#credit');
  const findings = evaluate([a, duplicate]);
  assert.equal(findings.length, 1);
  assert.deepEqual(findings[0].sources.map(s => s.url), [exactUrl]);
  assert.equal(findings[0].id, evaluate([duplicate])[0].id);
  const separate = evaluate([
    credit(name, 'built paper switches', first + '#one'),
    credit(name, 'played drums', first + '#two'),
  ]);
  assert.equal(separate[0].attribution, 'provisional');
  assert.deepEqual(separate[0].sources.map(s => s.url), [first + '#one']);
});

test('only distinguishable named original credits warrant an opening identity question', () => {
  const alpha = credit(member('mira-alpha'), 'built paper switches', first);
  const beta = credit(member('mira-beta'), 'built paper switches', second);
  const support = credit(member('mira-alpha'), 'illustrated a diagram', second);
  const copy = credit(name, 'built paper switches', 'https://mirror.example/item');
  const otherCopy = credit(name, 'illustrated a diagram', 'https://copy.example/item');
  assert.equal(shouldClarifyResult({ candidates: [alpha, beta] }, name), false);
  assert.equal(shouldClarifyResult({ findings: [alpha] }, name), false);
  assert.equal(shouldClarifyResult({ findings: [alpha, support, copy, otherCopy] }, name), false);
  assert.equal(shouldClarifyResult({ findings: [alpha, beta] }, name), true);
  const groups = collectCandidates({ findings: [alpha, support, copy, otherCopy] }, name, 'live');
  const ranked = rankCandidates(groups, name, ['Lantern Loop']);
  assert.equal(ranked.length, 1);
  assert.ok(selectFindings(ranked, name).every(row => row.attribution === 'direct'));
});

test('a venue alone cannot group lowercase activities or resolve a namesake', () => {
  const matchesForReview = ['performed a jazz concert', 'demonstrated a robotics project'].map(activity => ({
    url: first, passage: name + ' ' + activity + ' at the Harbour Showcase.',
  }));
  const result = { matchesForReview };
  assert.ok(shouldClarifyResult(result, name));
  const groups = collectCandidates(result, name, 'live');
  const tied = rankCandidates(groups, name, ['Harbour Showcase']);
  assert.equal(tied.length, 2);
  const ranked = rankCandidates(groups, name, ['Harbour Showcase', 'robotics']);
  assert.deepEqual(selectFindings(ranked, name).map(row => row.claim), [matchesForReview[1].passage]);
});

test('an adjacent namesake credit cannot lend its member link to a shortened review passage', () => {
  const firstClaim = name + ' designed Glass Harbour.';
  const secondClaim = name + ' presented Solar Origami.';
  const profile = 'https://github.com/mira-solar';
  const result = { matchesForReview: [
    { url: first, passage: firstClaim + ' ' + secondClaim, profileLinks: [profile] },
    { url: first, passage: secondClaim, profileLinks: [profile] },
  ] };
  const ranked = rankCandidates(collectCandidates(result, name, 'live'), name, []);
  assert.equal(ranked.length, 2);
  assert.deepEqual(ranked[0].rows.map(row => row.passage), [secondClaim]);
  assert.equal(ranked[1].profile, null);
});

test('different projects at a shared venue on one original count as plausible namesakes before any answer', () => {
  const a = credit(name, 'built paper switches', first);
  const passage = name + ' played drums for Paper Atlas at the Harbour Showcase.';
  const b = { category: 'project', claim: passage, sources: [{ url: first, passage }] };
  const result = { findings: [a, b] };
  assert.equal(shouldClarifyResult(result, name), true);
  const groups = collectCandidates(result, name, 'live');
  assert.deepEqual(rankCandidates(groups, name, []).map(group => group.rows.length), [1, 1]);
});

test('without a useful answer a corroborated member ranks ahead of copies and supplies up to three provisional findings', () => {
  const beta = member('mira-beta');
  const alpha = member('mira-alpha');
  const result = { findings: [
    credit(beta, 'played drums', first),
    credit(beta, 'played drums', 'https://mirror.example/republished'),
    credit(beta, 'illustrated a poster', first),
    credit(alpha, 'built paper switches', first),
    credit(alpha, 'demonstrated a map', second),
    credit(alpha, 'illustrated a diagram', second),
    credit(alpha, 'designed the layout', second),
  ] };
  const groups = collectCandidates(result, name, 'live');
  for (const answers of [[], ['Not sure'], ['Fern Hollow']]) {
    const ranked = rankCandidates(groups, name, answers);
    assert.equal(ranked[0].profile, 'https://github.com/mira-alpha');
    assert.equal(ranked[1].corroborated, false);
    const findings = selectFindings(ranked, name);
    assert.equal(findings.length, 3);
    assert.ok(findings.every(row => row.attribution === 'provisional' && !row.claim.includes('drums')));
    assert.ok(findings.every(row => row.sources.every(source => source.passage === row.claim)));
  }
  const answered = rankCandidates(groups, name, ['played drums']);
  assert.equal(answered[0].profile, 'https://github.com/mira-beta');
});
test('a named athletics record joins an explicit link to the same athlete and keeps the original discipline table', () => {
  const name = 'Mira Vale', url = 'https://worldathletics.org/athletes/example/mira-vale-12345678';
  const passage = 'Mira VALE\n\n400m 200m 100m';
  const finding = athleticsCredit(passage + '\nSome unrelated biographical detail', name, url);
  const mentions = [
    { url: 'https://club.example/programme', passage: 'Mira Vale presented the club programme.', profileLinks: [url] },
    { url: 'https://namesake.example/programme', passage: 'Mira Vale presented another athletics programme.' },
  ];
  const groups = collectCandidates({ findings: [finding], matchesForReview: mentions }, name, 'live');
  assert.equal(groups.length, 2);
  const athlete = groups.find(group => group.profile === url);
  assert.equal(athlete.rows.length, 2);
  assert.equal(athlete.rows.find(row => row.category === 'community').sources[0].passage, passage);
});
