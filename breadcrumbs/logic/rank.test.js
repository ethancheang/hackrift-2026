import assert from 'node:assert/strict';
import { test } from 'node:test';
import { exposureScore, revealQueue } from '../client/ui/flow.js';
import { FINDINGS } from '../data/persona.js';
import { CATEGORIES, validateFinding } from '../shared/findings.js';
import { COMBOS, FULL_SCORE_POINTS, SEVERITY, TIPS, rank } from './rank.js';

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

function personaFinding(entry) {
  return {
    id: entry.id,
    category: entry.category,
    claim: entry.fact,
    sourceUrl: entry.sourceUrl,
    sourceType: entry.source,
    confidence: entry.confidence,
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

test('ranks the six persona fixtures', () => {
  const fixtures = FINDINGS.map(personaFinding);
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
  assert.equal(exposureScore(FINDINGS), 66);

  const reversed = rank([...fixtures].reverse());
  assert.deepEqual(
    reversed.ranked.map(item => [item.finding.id, item.vulnerability]),
    result.ranked.map(item => [item.finding.id, item.vulnerability]),
  );
});

test('the exposure meter counts delivered findings only and starts at 0', () => {
  const queue = revealQueue(FINDINGS);
  assert.equal(exposureScore(queue.slice(0, 0)), 0);
  const afterOne = exposureScore(queue.slice(0, 1));
  const afterTwo = exposureScore(queue.slice(0, 2));
  const afterQueue = exposureScore(queue.slice(0, queue.length));
  assert.ok(afterOne > 0);
  assert.ok(afterTwo >= afterOne);
  assert.ok(afterQueue >= afterTwo);
  assert.ok(exposureScore(FINDINGS) >= afterQueue);
  assert.ok(exposureScore(FINDINGS, { 'run-routine': 'no' }) < exposureScore(FINDINGS));
  assert.ok(exposureScore(FINDINGS, {}, ['studies']) < exposureScore(FINDINGS));
  assert.ok(exposureScore(FINDINGS, {}, ['home-block']) < exposureScore(FINDINGS));
});
