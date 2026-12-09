import assert from 'node:assert/strict';
import test from 'node:test';
import { nextIdentityQuestion, reviewPublicEvidence } from './binary-review.mjs';
import { namedAffiliation } from './affiliation.mjs';
import { rosterCandidateGroups } from './roster-evidence.mjs';
import { publishedWorkCredit } from './work-credit.mjs';

const name = 'Mira Lee Vale';
const url = 'https://civic.example/programme';
const source = passage => ({ url, passage });
const card = name + ' Director, Sustainability, NCS';
const headline = 'Our team presented a project at the Harbour Festival. We won a prize. | ' + name;

test('a compound name is credited on an original role card and on a signed activity headline', async () => {
  const credit = source(card + ' As a Corporate Sustainability leader, Ms ' + name + ' leads NCS.');
  assert.deepEqual(publishedWorkCredit(credit, name), { passage: card, category: 'employer', organisation: 'NCS', past: false });
  const former = name + ' previously worked as a Senior Software Engineer at Cedar Labs';
  assert.deepEqual(publishedWorkCredit(source(former), name), { passage: former, category: 'employer', organisation: 'Cedar Labs', past: true });
  const signed = { url: 'https://www.linkedin.com/posts/mira_harbour', passage: '# ' + headline + ' · LinkedIn' };
  assert.deepEqual(publishedWorkCredit(signed, name), { passage: headline, category: 'community' });
  for (const row of [credit, signed]) {
    const arm = { matchesForReview: [row] }, options = { nameVariants: [name] };
    const [finding] = reviewPublicEvidence(arm, name, [], options).findings;
    assert.equal(finding.sources[0].matchedName, name);
    assert.equal(finding.sources[0].passage, publishedWorkCredit(row, name).passage);
    assert.equal(finding.attribution, 'provisional');
    assert.equal(await nextIdentityQuestion(arm, name, [], options), null);
    assert.equal(rosterCandidateGroups(arm, name, [name]).length, 1);
  }
});

test('neighbouring people, reposted bylines, directories, and empty activity updates cannot supply credits', () => {
  for (const item of [
    source('Ari Chen Director, Sustainability, NCS. ' + name + ' was in the audience.'),
    source(name + ' and Ari Chen Director, Sustainability, NCS'),
    source('Our team presented a project at the Harbour Festival. | Ari Chen'),
    source('Our team did a thing. | ' + name),
    { url: 'https://wiza.co/directory/person', passage: card },
  ]) assert.equal(publishedWorkCredit(item, name), null);
  const feed = source(name + ' started this project ' + String.fromCharCode(8212) + ' Sep 14, 2026 03:25 AM EDT');
  assert.deepEqual(reviewPublicEvidence({ matchesForReview: [feed], findings: [
    { category: 'project', claim: feed.passage, sources: [feed] },
  ] }, name).findings, []);
});

test('separated profile cards expose named work and education while posts and ambiguous companions stay out', () => {
  const employment = name + ' | Product Designer at Cedar Labs.';
  const education = name + ' | PhD candidate at North Harbour University.';
  const memberUrl = 'https://www.linkedin.com/in/mira-lee-vale';
  for (const [passage, category, organisation, title] of [
    [employment, 'employer', 'Cedar Labs', 'Product Designer'],
    [education, 'school', 'North Harbour University', 'PhD candidate'],
  ]) {
    const expected = { passage, category, organisation, past: false, title };
    assert.deepEqual(publishedWorkCredit({ url: memberUrl, passage }, name), expected);
    assert.deepEqual(publishedWorkCredit(source(passage), name), expected);
    assert.equal(publishedWorkCredit({ url: 'https://www.linkedin.com/posts/mira_harbour', passage }, name), null);
  }
  const affiliation = ', CIO at Singapore Customs since August 2009, gave an overview.';
  const interview = 'Speaking in an exclusive interview with Civic News, ';
  assert.deepEqual(namedAffiliation(interview + name + affiliation, name), {
    category: 'employer', organisation: 'Singapore Customs', past: true, title: 'CIO',
  });
  assert.equal(namedAffiliation(interview + 'another speaker told ' + name + affiliation, name), null);
});

test('long reviewed career excerpts preserve named context and still exclude private details', () => {
  const claim = name + ' previously served as deputy director at Harbour Arts.';
  const passage = name + ' directed the Civic Lab. ' + 'The speaker coordinated its theatre projects. '.repeat(13) +
    'She previously served as deputy director at Harbour Arts.';
  const finding = { category: 'employer', reviewedOriginal: true, claim, sources: [source(passage)] };
  assert.equal(rosterCandidateGroups({ findings: [finding] }, name)[0].rows[0].sources[0].passage, passage);
  for (const bad of [
    { ...finding, reviewedOriginal: false },
    { ...finding, sources: [source(passage + ' The speaker supplies a phone number.')] },
    { ...finding, sources: [source(passage.repeat(3))] },
  ]) assert.deepEqual(rosterCandidateGroups({ findings: [bad] }, name), []);
});

test('two adjacent bylines preserve the actual order and NPC prose keeps source punctuation in its citation', () => {
  const order = 'Lee Vale Mira';
  const punctuation = String.fromCharCode(8212);
  const quote = name + ' built Harbour Atlas ' + punctuation + ' a local history project.';
  const signed = source(name + '\n\n' + quote);
  const options = { nameVariants: [name, order] };
  const { findings } = reviewPublicEvidence({ matchesForReview: [signed] }, name, [], options);
  assert.deepEqual(findings.map(row => row.matchedName), [name]);
  assert.equal(findings[0].sources[0].passage, quote);
  assert.ok(!findings[0].line.includes(punctuation));
});
