import assert from 'node:assert/strict';
import test from 'node:test';
import { collectCandidates, rankCandidates, selectFindings } from './evidence-ranking.mjs';
import { publicMemberUrl, scopedReviewCredit } from './review-passage.mjs';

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
