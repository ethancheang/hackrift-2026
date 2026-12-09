import test from 'node:test';
import assert from 'node:assert/strict';
import { reviewPublicEvidence } from './binary-review.mjs';
import { biographyAffiliations, reviewPassage, scopedReviewCredits } from './review-passage.mjs';

const identity = { name: 'Sky Lark', profileUrl: '' };
const role = 'The programme includes Sky Lark among the costume designers.';

test('manual review uses visible words and keeps full original context for signed accounts', () => {
  assert.equal(reviewPassage(role, identity), role);
  assert.equal(reviewPassage(role.replace(identity.name, '[Sky Lark](https://design.example/artist)'), identity), role);
  const signed = 'By Sky Lark\n\nI once performed the closing number on the musical saw.';
  assert.equal(reviewPassage(signed, identity), signed);
});

test('uncited names, bare bylines, private material, unsafe links, and conflicting profiles yield no excerpt', () => {
  for (const text of [
    'Sky featured in the programme. Lark is the name of the play.', role.replace('Sky Lark', 'Sky Larkins'),
    'By Sky Lark\nAnother artist directed the play.', 'Search results for Sky Lark in the festival catalogue',
    'The private address of Sky Lark was printed in the programme.', 'Sky Lark added a note at sky@example.org.',
    role.replace('costume designers', '[costume designers](https://design.example/file?token=private)'),
    '# Stolen messages\n' + role,
    role + '\n[Sky Lark](https://www.linkedin.com/in/fake-one) and [Sky Lark](https://www.linkedin.com/in/fake-two)',
  ]) assert.equal(reviewPassage(text, identity), '', text);
});

test('an exact-name biography on a named profile path groups its distinct facts only within the biography', () => {
  const url = 'https://design.example/people/sky-lark';
  const work = identity.name + ' | Product Designer at Cedar Labs.';
  const education = identity.name + ' graduated from North Harbour University.';
  const title = identity.name + ' attended Lantern Night.';
  const guest = identity.name + ' performed at the Harbour Festival.';
  const page = ['# ' + identity.name, '## About', work, education, title, '## Other guests', guest].join('\n');
  const credits = scopedReviewCredits(page, identity, true, url);
  assert.deepEqual(credits.filter(row => row.singleSubject).map(row => row.passage), [work, education, title]);
  assert.equal(credits.find(row => row.passage === guest).singleSubject, undefined);
  assert.ok(scopedReviewCredits(page, identity, true, url + '/another-person').every(row => !row.singleSubject));
  const scoped = credits.map(row => ({ url, ...row }));
  const arm = { matchesForReview: scoped, findings: [{ category: 'employer', claim: work, sources: [{ url, passage: work }] }] };
  const audit = reviewPublicEvidence(arm, identity.name, [], { nameVariants: [identity.name] });
  assert.deepEqual(audit.findings.map(row => row.claim), [work, education, title]);
  assert.ok(audit.findings.every(row => row.attribution === 'provisional' && row.sources[0].passage === row.claim));
  assert.ok(audit.filteredOut.some(row => row.claim === guest));
});

test('a scoped subject owns separate employment and education facts, with the supporting text intact', () => {
  const { name } = identity;
  const url = 'https://design.example/instructors/sky-lark/73';
  const heading = '## ' + name;
  const education = "Sky is a designer with a Bachelor's Degree in Graphic Design from North Harbour University.";
  const experience = 'She has worked as a Product Designer at companies like Cedar Labs and Harbour Arts, and has led several teams.';
  const page = [name + ' | Design Institute', heading, education + ' ' + experience].join('\n\n');
  const facts = biographyAffiliations(page, name, url);
  assert.deepEqual(facts.map(({ category, organisation, past }) => [category, organisation, past]), [
    ['school', 'North Harbour University', true], ['employer', 'Cedar Labs', true], ['employer', 'Harbour Arts', true],
  ]);
  assert.equal(facts[0].passage, heading + '\n' + education);
  assert.equal(facts[1].passage, heading + '\n' + education + '\n' + experience);
  assert.deepEqual(biographyAffiliations(page, name, 'https://design.example/instructors/another-person/73'), []);
  assert.deepEqual(biographyAffiliations(page, name, 'https://rocketreach.co/instructors/sky-lark/73'), []);
  assert.deepEqual(biographyAffiliations(page.replace(education, 'Sky introduced the winner.'), name, url), []);
  for (const misleading of [
    "Sky is a designer mentoring a student with a Bachelor's Degree in Graphic Design from North Harbour University.",
    'Sky is a designer studying a process at Cedar Labs.',
    'Sky was a product designer at the Cedar Labs workshop.',
    'Sky was a Product Designer at Cedar Labs’ Open Day.',
  ]) {
    assert.deepEqual(biographyAffiliations(page.replace(education + ' ' + experience, misleading), name, url), []);
  }
  assert.equal(biographyAffiliations(page.replace(education, education.replace('from North Harbour University.', 'from North Harbour University alongside the researcher.')), name, url).length, 1);

  const matchesForReview = scopedReviewCredits(page, identity, true, url).map(credit => ({ url, ...credit }));
  const otherCredit = { url: 'https://studio.example/project', passage: name + ' designed the Cedar project.' };
  const project = { category: 'project', claim: otherCredit.passage, sources: [otherCredit] };
  let audit = reviewPublicEvidence({ matchesForReview, findings: [project] }, name, [], { nameVariants: [name] });
  assert.deepEqual(audit.findings.map(row => row.claim), facts.map(row => row.claim));
  assert.ok(audit.findings.every(row => row.attribution === 'provisional' && row.sources[0].biographyClaim === row.claim));
  otherCredit.profileLinks = ['https://linkedin.com/in/sky-lark'];
  audit = reviewPublicEvidence({ matchesForReview, findings: [project] }, name, [], { nameVariants: [name] });
  assert.equal(audit.findings[0].claim, project.claim);
});
