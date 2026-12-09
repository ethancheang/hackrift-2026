import assert from 'node:assert/strict';
import test from 'node:test';
import { collectCandidates } from './evidence-ranking.mjs';
import { linkedInStatements, selectNpcFindings } from './linkedin-fallback.mjs';

const name = 'Mira Vale', member = 'https://sg.linkedin.com/in/mira-vale';
const post = 'https://www.linkedin.com/posts/mira-vale_lantern-activity-123-example';
const feed = 'https://www.linkedin.com/feed/update/urn:li:activity:123/';
const intro = '# Mira Vale | LinkedIn\nSingapore\nAbout\n';
const text = intro + 'I developed paper sensors for the Harbour project. I presented the Beacon prototype. I published the final report.';
const actions = linkedInStatements(text + '\nRecommendations\nI founded Another Studio.', name, member);
const review = items => items.map(item => ({ ...item, personalReview: { eligible: false } }));

test('self-stated profile facts keep a reproducible byline and About excerpt, stopping before other people’s comments', () => {
  assert.equal(actions.length, 3);
  assert.equal(actions[0].sources[0].passage, 'Mira Vale\nAbout\nI developed paper sensors for the Harbour project.');
  assert.ok(actions.every(row => !row.claim.includes('Another Studio')));
  const groups = collectCandidates({ findings: actions }, name, 'live', [name, 'Vale Mira']);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].profile, 'https://www.linkedin.com/in/mira-vale');
  assert.equal(groups[0].rows.length, 3);
  const changed = { ...actions[0], claim: name + ' won a prize.' };
  assert.deepEqual(collectCandidates({ findings: [changed] }, name, 'live'), []);
});

test('a signed original public post can qualify with a single available source', () => {
  const original = 'I launched the Harbour project. | Mira Vale\n[Mira Vale](' + member + ')';
  for (const url of [post, feed]) {
    const rows = linkedInStatements(original, name, url);
    assert.equal(rows.length, 1, url);
    const result = selectNpcFindings(review(rows), name);
    assert.equal(result.pathway, 'linkedin-fallback');
    assert.equal(result.findings[0].revealBasis, result.pathway);
    assert.deepEqual(result.findings.map(row => row.sources[0].url), [url]);
  }
});

test('personal evidence takes precedence and fallback omits answered, repeated, and rejected facts', () => {
  const rows = review(actions);
  const personal = { ...rows[0], id: 'different-hobby', personalReview: { eligible: true } };
  const mixed = selectNpcFindings([...rows, personal], name);
  assert.equal(mixed.pathway, 'mixed');
  assert.deepEqual(mixed.findings.map(row => row.id), [personal.id, rows[1].id, rows[2].id]);
  const answer = { ...rows[0], identityQuestionNumber: 1 };
  const fallback = selectNpcFindings([answer, rows[1], rows[1], rows[2]], name);
  assert.deepEqual(fallback.findings.map(row => row.id), [rows[1].id, rows[2].id]);
  assert.equal(selectNpcFindings([answer, { ...rows[1], reason: 'different person' }], name).pathway, 'none');
  assert.equal(selectNpcFindings(rows, name).findings.length, 3);
  const sameProject = review(linkedInStatements(intro + 'I built the Harbour prototype. I developed the Harbour prototype.', name, member));
  assert.equal(selectNpcFindings(sameProject, name).findings.length, 1);
});

test('a similar URL or quoted third-party mention, profile headline, region statement, or job advertisement cannot stand in for a self-statement', () => {
  for (const [original, url] of [
    [text, 'https://linkedin.com.invalid.example/in/mira-vale'],
    [text, 'https://linkedin.com/company/mira-vale'],
    [text, 'https://www.linkedin.com/jobs/view/project'],
    ['# Avery Foo | LinkedIn\nAbout\nI founded a workshop with Mira Vale.', member],
    ['# Mira Vale | LinkedIn\nEngineer at Harbour Labs\nRecent activity\nI worked on Lantern Loop.', member],
    ['# Mira Vale | LinkedIn\nPeople also viewed\nAbout\nI worked on Lantern Loop.', member],
    ['I presented Lantern Loop with Mira Vale. | Avery Foo', post],
    ['Mira Vale is a director at Harbour Studios. | Mira Vale', post],
    [intro + 'I work in Singapore.', member],
  ]) assert.deepEqual(linkedInStatements(original, name, url), []);
});

test('accepted profile and work credits fill open slots without reusing an answer or a rejected namesake', () => {
  const source = { url: 'https://harbour.example/team', passage: 'Mira Vale worked at Harbour Studio.' };
  const work = { id: 'work', category: 'employer', claim: source.passage, sources: [source] };
  const school = { ...work, id: 'school', category: 'school', claim: 'Mira Vale studied at Cedar Institute.' };
  const used = { ...school, id: 'used', identityQuestionNumber: 1 };
  const other = { ...school, id: 'other', reason: 'A different namesake.' };
  const link = review(actions)[0];
  const mixed = selectNpcFindings([work, used, link, other, school], name);
  assert.equal(mixed.pathway, 'mixed');
  assert.deepEqual(mixed.findings.map(row => [row.id, row.revealBasis]), [
    [link.id, 'linkedin-fallback'], ['work', 'public-fallback'], ['school', 'public-fallback'],
  ]);
});
