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

test('a later explicit subject restores biography attribution after unrelated prose', () => {
  const url = 'https://design.example/instructors/sky-lark/73';
  const heading = '## Sky Lark';
  const first = 'Sky is a Product Designer at Cedar Labs.';
  const later = 'Sky Lark worked as a Software Engineer at Harbour Arts.';
  const final = 'She holds a Master’s Degree in Graphic Design from North Harbour University.';
  const paragraph = [
    first,
    'Sky introduced a colleague.',
    'She was a Software Engineer at Another Studio.',
    'Rowan Reed was a Product Designer at a Different Studio.',
    'She was a Product Designer at Maple Labs.',
    'Sky was a Product Designer at Juniper Labs.',
    'Sky Lark was not a Product Designer at Pine Labs.',
    'She was a Product Designer at Willow Labs.',
    later,
    final,
  ].join(' ');
  const facts = biographyAffiliations(heading + '\n\n' + paragraph, identity.name, url);
  assert.deepEqual(facts.map(fact => fact.organisation), ['Cedar Labs', 'Harbour Arts', 'North Harbour University']);
  assert.deepEqual(facts.map(fact => fact.passage), [heading + '\n' + first, heading + '\n' + later, heading + '\n' + later + '\n' + final]);
  const afterOpening = biographyAffiliations(heading + '\n\nRowan Reed was a Product Designer at Maple Labs. ' + first + ' ' + later, identity.name, url);
  assert.deepEqual(afterOpening.map(fact => fact.organisation), ['Harbour Arts']);
});

test('a professional action belongs to the same subject and employer as its scoped role', () => {
  const { name } = identity;
  const url = 'https://design.example/instructors/sky-lark/73';
  const heading = '## ' + name;
  const first = 'Sky is a Product Designer at Cedar Labs.';
  const role = 'Prior to that, she was the Director of the Harbour Research Board';
  const action = 'led and managed the rollout of digital services';
  const page = ending => [heading, first, role + ', where ' + ending + '.'].join('\n\n');
  const source = page('she ' + action);
  const facts = biographyAffiliations(source, name, url);
  assert.deepEqual(facts.map(fact => fact.category), ['employer', 'employer', 'contribution']);
  const [contribution] = facts.filter(fact => fact.category === 'contribution');
  assert.equal(contribution.claim, name + ' ' + action + '.');
  assert.equal(contribution.organisation, 'Harbour Research Board');
  assert.equal(contribution.passage, heading + '\n' + first + '\n' + role + ', where she ' + action + '.');
  const matchesForReview = scopedReviewCredits(source, identity, true, url).map(credit => ({ url, ...credit }));
  const audit = reviewPublicEvidence({ matchesForReview }, name, [], { nameVariants: [name] });
  const finding = audit.findings.find(row => row.category === 'contribution');
  assert.equal(finding?.claim, contribution.claim);
  assert.equal(finding?.sources[0].passage, contribution.passage);
  assert.equal(finding?.attribution, 'provisional');

  for (const unsafe of [
    page('he ' + action),
    page('Rowan Reed ' + action),
    page('she led the project while her colleague managed the rollout'),
    page('she led the operations and another employee developed the programme'),
    page('she "led the rollout of digital services"'),
    page('she would lead the rollout of digital services'),
    page('she led the rollout of digital services if funding allowed'),
    page('she led the rollout of digital services subject to funding'),
    source.replace('Harbour Research Board,', 'Harbour Research Board and Cedar Labs,'),
    [heading, first, 'Rowan Reed directed the platform team. Sky Lark was the Director of the Harbour Research Board, where he ' + action + '.'].join('\n\n'),
  ]) {
    assert.ok(biographyAffiliations(unsafe, name, url).every(fact => fact.category !== 'contribution'));
  }
});

test('nested generic excerpts from a validated speaker card do not create another identity', () => {
  const { name } = identity;
  const url = 'https://design.example/events/civic-technology-forum';
  const intro = name + ' Director, Innovation, Cedar Labs As a technology leader, Ms ' + name + ' leads public research.';
  const past = 'Prior to Cedar Labs, she was Deputy Director of Digital Office in Harbour Corporation.';
  const separate = name + ' organised a panel at Lantern Night.';
  const explicitLink = '[Sky Lark](https://www.linkedin.com/in/sky-lark) was a panellist at Lantern Night.';
  const page = ['## Civic Technology Forum', 'SPEAKERS', intro + ' ' + past, '## Other programmes', separate, explicitLink].join('\n\n');
  const credits = scopedReviewCredits(page, identity, true, url);
  assert.equal(credits.filter(row => row.cardClaim).length, 3);
  assert.ok(credits.every(row => row.cardClaim || row.passage !== intro));
  assert.ok(credits.some(row => row.passage === separate));
  assert.ok(credits.some(row => row.profileLinks?.[0] === 'https://www.linkedin.com/in/sky-lark'));
});
