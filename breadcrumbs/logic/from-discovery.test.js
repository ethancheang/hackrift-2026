import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validateFinding } from '../shared/findings.js';
import { COMBOS, rank } from './rank.js';
import { fromDiscovery } from './from-discovery.js';

const journal = 'https://artist.example/journal';
const contactPage = 'https://artist.example/contact';

function source(url, passage, extra = {}) {
  return { url, source: new URL(url).hostname, passage, ...extra };
}

function finding(overrides = {}) {
  const claim = overrides.claim ?? 'Mira Vale presented Lantern Loop.';
  return {
    id: 'credit-1',
    category: 'talk',
    claim,
    attribution: 'provisional',
    review: 'unreviewed',
    eligibleForScoring: false,
    sources: [source('https://festival.example/programme', claim)],
    ...overrides,
  };
}

function exposure(kind, extra = {}) {
  return { kind, matchedName: 'Mira Vale', url: journal, playerConfirmedSource: false, ...extra };
}

function byCategory(result, category) {
  return result.findings.filter(item => item.category === category);
}

test('maps each discovery kind onto a ranker category', () => {
  const photo = finding({
    id: 'memory-photo',
    category: 'anecdote',
    claim: 'Mira Vale wrote that they shared an old photo from their first race.',
    sources: [source(journal, 'By Mira Vale\nI shared an old photo from my first race.', {
      selfDisclosure: true,
      exposure: 'The signed caption makes the existence and context of a personal photo discoverable by name.',
    })],
  });
  const familyPhoto = finding({
    id: 'memory-family-photo',
    category: 'anecdote',
    claim: 'Mira Vale wrote that they shared a family photo.',
    sources: [source(journal, 'By Mira Vale\nI shared a family photo […]', { selfDisclosure: true })],
  });
  const family = finding({
    id: 'memory-family',
    category: 'anecdote',
    claim: 'Mira Vale wrote that they learnt to bake bread with family.',
    sources: [source(journal, 'By Mira Vale\nI learnt to bake bread with my grandmother.', {
      selfDisclosure: true,
      exposure: 'The signed post connects a family relationship to a personal hobby.',
    })],
  });
  const pastime = finding({
    id: 'memory-pastime',
    category: 'anecdote',
    claim: 'Mira Vale wrote that they enjoy making pottery.',
    sources: [source(journal, 'By Mira Vale\nIn my spare time, I enjoy making pottery.', { selfDisclosure: true })],
  });
  const schedule = finding({
    id: 'futsal-thursday',
    category: 'community',
    claim: 'Mira Vale plays futsal on Thursday nights in Punggol.',
  });
  const athletics = finding({
    id: 'athletics-100',
    category: 'community',
    claim: 'Mira Vale is listed for 100m, 200m by World Athletics.',
    sources: [source('https://worldathletics.org/athletes/singapore/mira-vale-1', 'Mira Vale\n100m, 200m')],
  });
  const neighbourhood = finding({
    id: 'home-sengkang',
    category: 'anecdote',
    claim: 'Mira Vale lives near the Sengkang neighbourhood.',
  });
  const employer = finding({
    id: 'job-1',
    category: 'employer',
    claim: 'Mira Vale works at Lantern Studio.',
  });
  const role = finding({
    id: 'role-1',
    category: 'contribution',
    claim: 'Mira Vale wrote, “I interned at Lantern Studio.”',
  });
  const school = finding({
    id: 'school-1',
    category: 'school',
    claim: 'Mira Vale studied at Harbour University.',
  });
  const studied = finding({
    id: 'studied-1',
    category: 'contribution',
    claim: 'Mira Vale wrote, “I studied at Harbour University.”',
  });
  const course = finding({
    id: 'course-1',
    category: 'contribution',
    claim: 'Mira Vale wrote, “I studied a computer science course.”',
  });
  const disclosed = finding({
    id: 'self-disclosure-1',
    category: 'public_contact',
    claim: 'A page authored by Mira Vale publicly lists the author’s email address and phone number.',
    sources: [source(contactPage, 'By Mira Vale\nmy email is [email address hidden] […] call me at [phone number hidden]')],
  });
  const result = fromDiscovery({
    sessionId: 'test-run',
    mode: 'live',
    status: 'complete',
    reason: null,
    findings: [photo, familyPhoto, family, pastime, schedule, athletics, neighbourhood, employer, role, school, studied, course, disclosed,
      finding({ id: 'project-1', category: 'project', claim: 'Mira Vale built Lantern Loop for the Harbour Showcase.' }),
      finding({ id: 'talk-1', category: 'talk' }),
      finding({ id: 'publication-1', category: 'publication', claim: 'Mira Vale published a note on Lantern Loop.' }),
      finding({ id: 'creative-1', category: 'creative', claim: 'Mira Vale designed the Lantern Loop drawings.' })],
    selfExposures: [exposure('birthday'), exposure('email', { url: contactPage })],
    socialLinks: [{
      sourceUrl: journal,
      targetUrl: 'https://www.instagram.com/mira.vale/',
      matchedName: 'Mira Vale',
      linkPassage: 'my Instagram',
      status: 'matched',
    }],
  });

  assert.equal(byCategory(result, 'photo').length, 2);
  assert.equal(byCategory(result, 'family').length, 1);
  assert.equal(byCategory(result, 'family')[0].id, 'memory-family');
  assert.equal(byCategory(result, 'routine').length, 1);
  assert.equal(byCategory(result, 'routine')[0].id, 'futsal-thursday');
  assert.equal(byCategory(result, 'home_area').length, 1);
  assert.equal(byCategory(result, 'dob').length, 1);
  assert.equal(byCategory(result, 'contact').map(item => item.id).sort().join(), ['self-disclosure-1', `self-email-${contactPage}`].sort().join());
  assert.equal(byCategory(result, 'employer').map(item => item.id).sort().join(), 'job-1,role-1');
  assert.equal(byCategory(result, 'school').map(item => item.id).sort().join(), 'school-1,studied-1');
  assert.equal(byCategory(result, 'course').length, 1);
  assert.equal(byCategory(result, 'social_handle').length, 1);
  assert.equal(byCategory(result, 'social_handle')[0].claim, 'A public page links this social profile: my Instagram.');
  for (const id of ['memory-pastime', 'athletics-100', 'project-1', 'talk-1', 'publication-1', 'creative-1']) {
    assert.equal(result.findings.find(item => item.id === id).category, 'other', id);
  }
});

test('confidence follows player confirmation, pipeline verification, then unverified', () => {
  const mine = finding({ id: 'mine', review: 'mine', attribution: 'provisional' });
  const verified = finding({ id: 'verified', review: 'unreviewed', attribution: 'direct' });
  const open = finding({ id: 'open', review: 'unreviewed', attribution: 'provisional' });
  const unsure = finding({ id: 'unsure', review: 'unsure', attribution: 'direct' });
  const confirmedSource = finding({ id: 'source', review: undefined, playerConfirmedSource: true, attribution: 'provisional' });
  const result = fromDiscovery({
    mode: 'live',
    findings: [mine, verified, open, unsure, confirmedSource],
    selfExposures: [
      exposure('birthday', { playerConfirmedSource: true }),
      exposure('email', { url: contactPage, playerConfirmedSource: false }),
    ],
  });
  const confidence = id => result.findings.find(item => item.id === id).confidence;
  assert.equal(confidence('mine'), 1);
  assert.equal(confidence('verified'), 0.8);
  assert.equal(confidence('open'), 0.4);
  assert.equal(confidence('unsure'), 0.4);
  assert.equal(confidence('source'), 1);
  assert.equal(confidence(`self-birthday-${journal}`), 1);
  assert.equal(confidence(`self-email-${contactPage}`), 0.4);
  assert.equal(new Set(result.findings.map(item => item.confidence)).size, 3);
});

test('does not copy the flat confidence of 1 from a score input', () => {
  const talk = {
    id: 'credit-1',
    category: 'other',
    discoveryCategory: 'talk',
    claim: 'Mira Vale presented Lantern Loop.',
    sourceUrl: 'https://festival.example/programme',
    sourceType: 'Festival programme',
    confidence: 1,
    sources: [source('https://festival.example/programme', 'Mira Vale presented Lantern Loop.')],
  };
  const copied = fromDiscovery({ mode: 'live', scoreInputs: [talk] });
  assert.equal(copied.findings[0].category, 'other');
  assert.equal(copied.findings[0].confidence, 0.4);
  assert.equal(copied.findings[0].sourceType, 'Festival programme');

  const confirmed = fromDiscovery({
    mode: 'live',
    scoreInputs: [{ ...talk, confidenceBasis: 'player-confirmed' }, {
      ...talk,
      id: 'job-1',
      category: 'employer',
      discoveryCategory: 'employer',
      claim: 'Mira Vale works at Lantern Studio.',
      sourceUrl: 'https://studio.example/team',
      sourceType: 'studio.example',
      confidenceBasis: 'player-confirmed',
    }],
  });
  assert.equal(confirmed.findings.find(item => item.id === 'credit-1').confidence, 1);
  assert.equal(confirmed.findings.find(item => item.id === 'job-1').category, 'employer');

  const photoInput = {
    ...talk,
    id: 'memory-photo',
    category: 'other',
    discoveryCategory: 'anecdote',
    claim: 'Mira Vale wrote that they shared an old photo from their first race.',
    confidenceBasis: 'player-confirmed',
  };
  const reviewed = fromDiscovery({
    mode: 'live',
    findings: [finding({ ...photoInput, category: 'anecdote', review: 'mine', sources: photoInput.sources })],
    scoreInputs: [photoInput],
  });
  assert.equal(reviewed.findings.length, 1);
  assert.equal(reviewed.findings[0].category, 'photo');
  assert.equal(reviewed.findings[0].confidence, 1);
});

test('skips fictional fixtures and a player verdict of not me', () => {
  const live = finding({ id: 'live', review: 'mine', category: 'employer', claim: 'Mira Vale works at Lantern Studio.' });
  const rejected = finding({ id: 'rejected', review: 'wrong-person', category: 'project', claim: 'Mira Vale built Lantern Loop.' });
  const words = finding({ id: 'words', review: 'not me', category: 'talk' });
  const fixture = finding({
    id: 'fixture-lantern',
    review: 'mine',
    category: 'project',
    claim: 'Mira Vale built Lantern Loop for the Harbour Showcase.',
    sources: [{ url: 'fixture:lantern-programme', source: 'Lantern Loop at the Harbour Showcase', passage: 'Mira Vale built Lantern Loop for the Harbour Showcase.' }],
  });
  const offlineReason = finding({ id: 'offline', review: 'mine', dialogueReason: 'offline-fixture' });
  const result = fromDiscovery({
    sessionId: 'test-run',
    mode: 'live',
    status: 'complete',
    reason: null,
    findings: [live, rejected, words, fixture, offlineReason],
    socialLinks: [{ sourceUrl: journal, targetUrl: 'https://www.instagram.com/mira.vale/', status: 'unresolved' }],
    selfExposures: [{ kind: 'nickname', url: journal }],
  });
  assert.deepEqual(result.findings.map(item => item.id), ['live']);
  assert.equal(result.skipped.find(item => item.item.id === 'rejected').reason, 'not-me');
  assert.equal(result.skipped.find(item => item.item.id === 'words').reason, 'not-me');
  assert.equal(result.skipped.find(item => item.item.id === 'fixture-lantern').reason, 'offline-fixture');
  assert.equal(result.skipped.find(item => item.item.id === 'offline').reason, 'offline-fixture');
  assert.equal(result.skipped.find(item => item.item.status === 'unresolved').reason, 'unmatched-profile');
  assert.equal(result.skipped.find(item => item.item.kind === 'nickname').reason, 'unsupported-kind');

  const fictional = fromDiscovery({
    mode: 'fictional',
    status: 'complete',
    findings: [live],
    selfExposures: [exposure('birthday', { playerConfirmedSource: true })],
  });
  assert.equal(fictional.findings.length, 0);
  assert.ok(fictional.skipped.every(item => item.reason === 'offline-fixture'));

  const dismissed = fromDiscovery({ mode: 'live', reason: 'wrong-person', findings: [live] });
  assert.equal(dismissed.findings.length, 0);
  assert.equal(dismissed.skipped[0].reason, 'not-me');
});

test('keeps email and birthday masked', () => {
  const disclosed = finding({
    id: 'self-disclosure-1',
    category: 'public_contact',
    review: 'mine',
    claim: 'A page authored by Mira Vale publicly lists the author’s email address and phone number.',
    sources: [source(contactPage, 'By Mira Vale\nmy email is [email address hidden] […] call me at [phone number hidden]')],
  });
  const raw = finding({
    id: 'raw-contact',
    category: 'contribution',
    review: 'mine',
    claim: 'My email is mira.vale@example.com and call me at +65 9123 4567.',
  });
  const dated = finding({
    id: 'raw-birthday',
    category: 'anecdote',
    review: 'mine',
    claim: 'My birthday is on 14 March.',
  });
  const result = fromDiscovery({
    mode: 'live',
    findings: [disclosed, raw, dated],
    selfExposures: [
      { kind: 'email', matchedName: 'Mira Vale', url: contactPage, playerConfirmedSource: true, value: 'private@example.org' },
      { kind: 'birthday', matchedName: 'Mira Vale', url: journal, playerConfirmedSource: true, value: '14 March' },
    ],
  });
  const shown = JSON.stringify(result.findings);
  assert.equal(result.findings.find(item => item.id === 'self-disclosure-1').claim, disclosed.claim);
  assert.equal(result.findings.find(item => item.id === 'raw-contact').category, 'contact');
  assert.match(result.findings.find(item => item.id === 'raw-contact').claim, /\[email address hidden\]/);
  assert.match(result.findings.find(item => item.id === 'raw-contact').claim, /\[phone number hidden\]/);
  assert.equal(result.findings.find(item => item.id === 'raw-birthday').category, 'dob');
  assert.match(result.findings.find(item => item.id === 'raw-birthday').claim, /\[birthday hidden\]/);
  assert.doesNotMatch(result.findings.find(item => item.id === 'raw-birthday').claim, /14|March/);
  assert.equal(result.findings.find(item => item.id === `self-email-${contactPage}`).claim, 'A signed page discloses an email address.');
  assert.equal(result.findings.find(item => item.id === `self-birthday-${journal}`).claim, 'A signed page discloses a birthday.');
  assert.doesNotMatch(shown, /mira\.vale@example\.com|private@example\.org|9123|14 March/);
  assert.match(result.findings.find(item => item.id === 'self-disclosure-1').claim, /\[email address hidden\]|email address/);
});

test('emits only findings that validate, and does not modify the hand-off', () => {
  const good = finding({ id: 'job-1', category: 'employer', claim: 'Mira Vale works at Lantern Studio.', review: 'mine' });
  const broken = finding({ id: 'broken', sources: [{ url: 'not a url', source: 'notes', passage: 'Mira Vale works at Lantern Studio.' }] });
  const input = {
    sessionId: 'test-run',
    mode: 'live',
    status: 'complete',
    reason: null,
    findings: [good, broken],
    scoreInputs: [],
    selfExposures: [exposure('birthday', { playerConfirmedSource: true })],
  };
  const snapshot = structuredClone(input);
  const result = fromDiscovery(input);
  assert.deepEqual(input, snapshot);
  assert.equal(result.findings.length, 2);
  assert.equal(result.skipped.length, 1);
  assert.match(result.skipped[0].reason, /sourceUrl/);
  for (const item of result.findings) assert.equal(validateFinding(item).ok, true, item.id);
  assert.deepEqual(fromDiscovery(undefined), { findings: [], skipped: [] });
  assert.deepEqual(fromDiscovery(null), { findings: [], skipped: [] });
});

test('ranks adapted dob and contact as high and applies the stalking combo', () => {
  const home = finding({
    id: 'home-sengkang',
    category: 'anecdote',
    review: 'mine',
    attribution: 'direct',
    claim: 'Mira Vale lives near the Sengkang neighbourhood.',
    sources: [source('https://notes.example/sengkang', 'Mira Vale lives near the Sengkang neighbourhood.')],
  });
  const routine = finding({
    id: 'futsal-thursday',
    category: 'community',
    review: 'mine',
    attribution: 'direct',
    claim: 'Mira Vale plays futsal on Thursday nights in Punggol.',
    sources: [source('https://club.example/futsal', 'Mira Vale plays futsal on Thursday nights in Punggol.')],
  });
  const unverifiedRoutine = finding({
    id: 'open-run',
    category: 'interest',
    review: 'unreviewed',
    attribution: 'provisional',
    claim: 'Mira Vale runs on most mornings from home.',
  });
  const input = {
    sessionId: 'test-run',
    mode: 'live',
    status: 'complete',
    reason: null,
    findings: [
      home,
      routine,
      finding({ id: 'credit-1', review: 'unreviewed', attribution: 'provisional' }),
      finding({ id: 'rejected', review: 'wrong-person', category: 'project', claim: 'Mira Vale built Lantern Loop.' }),
      finding({
        id: 'fixture-lantern',
        review: 'mine',
        dialogueReason: 'offline-fixture',
        sources: [{ url: 'fixture:lantern-programme', passage: 'Mira Vale built Lantern Loop for the Harbour Showcase.' }],
      }),
    ],
    scoreInputs: [
      {
        id: 'home-sengkang', category: 'other', discoveryCategory: 'anecdote', claim: home.claim,
        sourceUrl: home.sources[0].url, sourceType: 'notes.example', confidence: 1, confidenceBasis: 'player-confirmed', sources: home.sources,
      },
      {
        id: 'futsal-thursday', category: 'other', discoveryCategory: 'community', claim: routine.claim,
        sourceUrl: routine.sources[0].url, sourceType: 'club.example', confidence: 1, confidenceBasis: 'player-confirmed', sources: routine.sources,
      },
    ],
    selfExposures: [
      { kind: 'birthday', matchedName: 'Mira Vale', url: journal, playerConfirmedSource: true },
      { kind: 'email', matchedName: 'Mira Vale', url: contactPage, playerConfirmedSource: true },
    ],
  };
  const adapted = fromDiscovery(input);
  for (const item of adapted.findings) assert.equal(validateFinding(item).ok, true, item.id);
  assert.ok(adapted.findings.some(item => item.category === 'dob' && item.confidence === 1));
  assert.ok(adapted.findings.some(item => item.category === 'contact' && item.confidence === 1));
  assert.equal(adapted.findings.find(item => item.id === 'home-sengkang').category, 'home_area');
  assert.equal(adapted.findings.find(item => item.id === 'futsal-thursday').category, 'routine');

  const scored = rank(adapted.findings);
  const row = category => scored.ranked.find(item => item.finding.category === category);
  assert.equal(row('dob').tier, 'high');
  assert.equal(row('dob').vulnerability, 70);
  assert.equal(row('contact').tier, 'high');
  assert.ok(row('contact').vulnerability >= 70);
  const stalking = COMBOS.find(combo => combo.categories.includes('home_area') && combo.categories.includes('routine'));
  assert.ok(row('home_area').reasons.includes(stalking.reason));
  assert.ok(row('routine').reasons.includes(stalking.reason));
  assert.equal(scored.rejected.map(item => item.finding.id).includes('credit-1'), true);
  assert.ok(scored.ranked.every(item => item.finding.id !== 'rejected' && item.finding.id !== 'fixture-lantern'));

  const withoutPartner = rank(fromDiscovery({
    mode: 'live',
    findings: [home, unverifiedRoutine],
  }).findings);
  assert.equal(withoutPartner.rejected.length, 1);
  assert.equal(withoutPartner.rejected[0].finding.id, 'open-run');
  assert.ok(!withoutPartner.ranked[0].reasons.includes(stalking.reason));
});
