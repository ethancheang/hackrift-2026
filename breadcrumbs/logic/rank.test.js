import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CATEGORIES, validateFinding } from '../shared/findings.js';
import { COMBOS, FULL_SCORE_POINTS, SEVERITY, TIPS, rank } from './rank.js';

const personaFindings = [
  { id: 'home-block', category: 'home_area', claim: 'Lives near Block 123 in Sengkang (fictional)', sourceUrl: 'https://www.instagram.com/sample-profile/', sourceType: 'Instagram story highlight showing a block number', confidence: 0.9 },
  { id: 'run-routine', category: 'routine', claim: 'Runs 5 km from home most mornings around 6:30', sourceUrl: 'https://www.strava.com/athletes/sample-profile', sourceType: 'Strava public activities', confidence: 0.6 },
  { id: 'birthday', category: 'dob', claim: 'Birthday is 14 March', sourceUrl: 'https://www.facebook.com/sample-profile', sourceType: 'Facebook public About section and birthday wishes', confidence: 0.95 },
  { id: 'bank-internship', category: 'employer', claim: "Interned in a bank's payments team", sourceUrl: 'https://www.linkedin.com/in/sample-profile', sourceType: 'LinkedIn experience', confidence: 0.95 },
  { id: 'futsal', category: 'routine', claim: 'Plays futsal Thursday nights in Punggol', sourceUrl: 'https://www.instagram.com/p/sample-profile/', sourceType: 'Instagram post with location tag', confidence: 0.9 },
  { id: 'studies', category: 'course', claim: 'Studies Year 2 Computer Science at SIT', sourceUrl: 'https://www.linkedin.com/in/sample-profile', sourceType: 'LinkedIn public profile', confidence: 0.95 },
];

function finding(overrides = {}) {
  return {
    id: 'f',
    category: 'course',
    claim: 'Studies computing',
    sourceUrl: 'https://example.com/profile',
    sourceType: 'profile',
    confidence: 0.9,
    ...overrides,
  };
}

test('validateFinding accepts a complete finding and ignores extra fields', () => {
  const result = validateFinding(finding({ harm: 2, line() { return 'hi'; } }));
  assert.equal(result.ok, true);
  assert.deepEqual(result.errors, []);
});

test('rejects a finding with no source', () => {
  for (const sourceUrl of [undefined, '', '   ']) {
    const input = finding({ id: 'missing', sourceUrl });
    const result = rank([input]);
    assert.equal(result.ranked.length, 0);
    assert.equal(result.rejected.length, 1);
    assert.equal(result.rejected[0].finding, input);
    assert.match(result.rejected[0].reason, /sourceUrl/);
    assert.equal(result.score, 0);
  }
});

test('rejects a finding with a non-http URL', () => {
  for (const sourceUrl of ['not a url', 'ftp://files.example.com/a', 'javascript:alert(1)']) {
    const result = rank([finding({ sourceUrl })]);
    assert.equal(result.ranked.length, 0);
    assert.match(result.rejected[0].reason, /sourceUrl/);
  }
});

test('rejects an unknown category', () => {
  const result = rank([finding({ category: 'passport' })]);
  assert.equal(result.ranked.length, 0);
  assert.match(result.rejected[0].reason, /category/);
});

test('rejects confidence below the floor and keeps the floor itself', () => {
  const low = rank([finding({ confidence: 0.49 })]);
  assert.equal(low.ranked.length, 0);
  assert.match(low.rejected[0].reason, /0\.49/);
  assert.match(low.rejected[0].reason, /0\.5/);

  const atFloor = rank([finding({ confidence: 0.5 })]);
  assert.equal(atFloor.ranked.length, 1);
  assert.equal(atFloor.rejected.length, 0);

  const raised = rank([finding({ confidence: 0.8 })], { confidenceFloor: 0.9 });
  assert.equal(raised.ranked.length, 0);
  assert.match(raised.rejected[0].reason, /floor of 0\.9/);
});

test('orders categories by severity when confidence is equal and no combo applies', () => {
  const result = rank([
    finding({ id: 'course', category: 'course', confidence: 1 }),
    finding({ id: 'home', category: 'home_area', confidence: 1 }),
    finding({ id: 'school', category: 'school', confidence: 1 }),
    finding({ id: 'dob', category: 'dob', confidence: 1 }),
  ]);
  assert.deepEqual(result.ranked.map(item => item.finding.id), ['home', 'dob', 'school', 'course']);
  const scores = result.ranked.map(item => item.vulnerability);
  assert.deepEqual(scores, [90, 70, 40, 20]);
  assert.ok(scores.every((score, index) => index === 0 || scores[index - 1] > score));
});

test('weights the same category by confidence', () => {
  const result = rank([
    finding({ id: 'low', category: 'school', confidence: 0.5 }),
    finding({ id: 'high', category: 'school', confidence: 1 }),
  ]);
  assert.deepEqual(result.ranked.map(item => item.finding.id), ['high', 'low']);
  assert.equal(result.ranked[0].vulnerability, 40);
  assert.equal(result.ranked[1].vulnerability, 20);
});

test('combo bonus applies only when every category in the set is present', () => {
  const stalking = COMBOS.find(combo => combo.categories.includes('home_area') && combo.categories.includes('routine'));
  const home = finding({ id: 'home', category: 'home_area', confidence: 0.8 });
  const routine = finding({ id: 'run', category: 'routine', confidence: 0.8 });
  const alone = rank([home]);
  const pair = rank([home, routine]);
  const homeAlone = alone.ranked[0].vulnerability;
  const homeWithRoutine = pair.ranked.find(item => item.finding.id === 'home').vulnerability;
  assert.equal(homeWithRoutine, homeAlone + stalking.bonus);
  assert.ok(pair.ranked.find(item => item.finding.id === 'home').reasons.includes(stalking.reason));
  assert.ok(pair.ranked.find(item => item.finding.id === 'run').reasons.includes(stalking.reason));
  assert.ok(!alone.ranked[0].reasons.includes(stalking.reason));

  const routineOnly = rank([routine]);
  assert.ok(!routineOnly.ranked[0].reasons.includes(stalking.reason));
  assert.equal(routineOnly.ranked[0].vulnerability, pair.ranked.find(item => item.finding.id === 'run').vulnerability - stalking.bonus);

  const secondRoutine = finding({ id: 'futsal', category: 'routine', confidence: 0.8 });
  const doubled = rank([home, routine, secondRoutine]);
  assert.equal(
    doubled.ranked.find(item => item.finding.id === 'home').vulnerability,
    homeWithRoutine,
  );
});

test('a rejected partner does not complete a combo', () => {
  const home = finding({ id: 'home', category: 'home_area', confidence: 1 });
  const withRejectedRoutine = rank([
    home,
    finding({ id: 'run', category: 'routine', confidence: 0.2 }),
  ]);
  const alone = rank([home]);
  assert.equal(withRejectedRoutine.rejected.length, 1);
  assert.equal(withRejectedRoutine.ranked[0].vulnerability, alone.ranked[0].vulnerability);
  assert.equal(withRejectedRoutine.ranked[0].reasons.length, 1);
});

test('breaks equal vulnerability by id and is deterministic', () => {
  const input = [
    finding({ id: 'b', category: 'course', confidence: 0.8 }),
    finding({ id: 'a', category: 'course', confidence: 0.8 }),
    finding({ id: 'c', category: 'school', confidence: 1 }),
  ];
  const forward = rank(input);
  const backward = rank([...input].reverse());
  assert.deepEqual(forward.ranked.map(item => item.finding.id), ['c', 'a', 'b']);
  assert.deepEqual(
    forward.ranked.map(item => [item.finding.id, item.vulnerability, item.tier]),
    backward.ranked.map(item => [item.finding.id, item.vulnerability, item.tier]),
  );
  assert.equal(forward.score, backward.score);
  assert.equal(forward.band, backward.band);
  assert.deepEqual(rank(input).score, rank(input).score);
});

test('does not modify the findings it ranks', () => {
  const input = [finding({ id: 'a', confidence: 0.2 }), finding({ id: 'b' })];
  const snapshot = structuredClone(input);
  rank(input);
  assert.deepEqual(input, snapshot);
});

test('empty input scores 0', () => {
  assert.deepEqual(rank([]), { ranked: [], rejected: [], score: 0, band: 'low' });
  assert.equal(rank().score, 0);
});

test('score and vulnerability stay within 0 to 100', () => {
  const many = Array.from({ length: 30 }, (_, index) => finding({
    id: `f${String(index).padStart(2, '0')}`,
    category: index % 2 === 0 ? 'home_area' : 'routine',
    confidence: 1,
  }));
  const result = rank(many);
  assert.equal(result.rejected.length, 0);
  assert.ok(result.score >= 0 && result.score <= 100);
  assert.equal(result.score, 100);
  assert.ok(result.ranked.every(item => item.vulnerability >= 0 && item.vulnerability <= 100));
  assert.equal(result.band, 'high');
  const sum = result.ranked.reduce((total, item) => total + item.vulnerability, 0);
  assert.ok(sum > FULL_SCORE_POINTS);
});

test('every category has a severity and tips, and every combo is a real set', () => {
  for (const category of CATEGORIES) {
    assert.equal(Number.isInteger(SEVERITY[category].score), true);
    assert.ok(SEVERITY[category].score >= 1 && SEVERITY[category].score <= 10);
    assert.equal(typeof SEVERITY[category].rationale, 'string');
    assert.ok(SEVERITY[category].rationale.length > 0);
    assert.ok(TIPS[category].length > 0);
    assert.ok(TIPS[category].every(tip => typeof tip === 'string' && tip.length > 0));
  }
  for (const combo of COMBOS) {
    assert.ok(combo.categories.length >= 2);
    assert.equal(new Set(combo.categories).size, combo.categories.length);
    for (const category of combo.categories) assert.ok(CATEGORIES.includes(category));
    assert.ok(combo.bonus > 0);
    assert.equal(typeof combo.reason, 'string');
  }
});

test('ranks the six sample findings', () => {
  const fixtures = personaFindings;
  assert.equal(fixtures.length, 6);
  for (const fixture of fixtures) assert.equal(validateFinding(fixture).ok, true, fixture.id);

  const result = rank(fixtures);
  assert.equal(result.rejected.length, 0);
  assert.deepEqual(
    result.ranked.map(item => [item.finding.id, item.vulnerability, item.tier]),
    [
      ['home-block', 100, 'high'],
      ['futsal', 92, 'high'],
      ['run-routine', 68, 'medium'],
      ['birthday', 67, 'medium'],
      ['bank-internship', 48, 'medium'],
      ['studies', 19, 'low'],
    ],
  );
  const stalking = COMBOS.find(combo => combo.categories.includes('home_area'));
  for (const id of ['home-block', 'run-routine', 'futsal']) {
    assert.ok(result.ranked.find(item => item.finding.id === id).reasons.includes(stalking.reason));
  }
  for (const id of ['birthday', 'bank-internship', 'studies']) {
    assert.ok(!result.ranked.find(item => item.finding.id === id).reasons.includes(stalking.reason));
  }
  assert.ok(result.ranked.every(item => item.tips.length > 0));
  assert.equal(result.score, 66);
  assert.equal(result.band, 'high');

  const reversed = rank([...fixtures].reverse());
  assert.deepEqual(
    reversed.ranked.map(item => [item.finding.id, item.vulnerability]),
    result.ranked.map(item => [item.finding.id, item.vulnerability]),
  );
});

test('adding accepted findings never lowers the score and leaving one out never raises it', () => {
  assert.equal(rank([]).score, 0);
  let previous = 0;
  for (let count = 1; count <= personaFindings.length; count++) {
    const score = rank(personaFindings.slice(0, count)).score;
    assert.ok(score >= previous);
    previous = score;
  }
  const full = rank(personaFindings).score;
  assert.equal(full, 66);
  for (const id of ['run-routine', 'studies', 'home-block']) {
    assert.ok(rank(personaFindings.filter(finding => finding.id !== id)).score < full);
  }
});
