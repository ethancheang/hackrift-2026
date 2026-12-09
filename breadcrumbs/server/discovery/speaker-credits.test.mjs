import assert from 'node:assert/strict';
import test from 'node:test';
import { speakerCredits } from './speaker-credits.mjs';
import { answeredQuestionNumber } from './answered-credit.mjs';

const name = 'Mira Vale';
const url = 'https://guild.example/events/civic-technology-forum';
const event = 'Civic Technology Forum';
const title = '## ' + event;
const marker = 'SPEAKERS';
const current = 'Mira Vale Director, Innovation, Northshore Group';
const opening = current + ' As a technology leader, Ms Mira Vale leads community research.';
const action = 'collaborates with various departments and stakeholders to minimise the environmental footprint of business operations';
const joining = 'She ' + action + ', while improving service delivery.';
const previous = 'Prior to Northshore Group, she was Deputy Director of Digital Office in Harbour Corporation.';
const card = [opening, joining, previous].join(' ');
const proof = [title, marker, card].join('\n\n');
const original = '# Guild\n\n' + title + '\n\nRegistration opens on Monday.\n\n' +
  marker + '\n\n' + card + '\n\nTheo Dale Manager, Operations, Cedar Labs As a researcher, Mr Theo Dale studies logistics.';

test('recovers a listing, two roles, and a stated responsibility from an exact named programme card', () => {
  const facts = speakerCredits(original, name, url);
  assert.deepEqual(facts, [
    { category: 'talk', claim: 'Mira Vale is listed as a speaker at Civic Technology Forum.', passage: proof, kind: 'listed-speaker', event },
    { category: 'employer', claim: 'Mira Vale was listed as Director, Innovation at Northshore Group.', passage: proof, kind: 'listed-role',
      organisation: 'Northshore Group', title: 'Director, Innovation', past: true },
    { category: 'employer', claim: 'Mira Vale worked as Deputy Director of Digital Office at Harbour Corporation.', passage: proof, kind: 'role',
      organisation: 'Harbour Corporation', title: 'Deputy Director of Digital Office', past: true },
    { category: 'contribution', claim: 'Mira Vale is described in the speaker bio as ' + action.replace('collaborates', 'collaborating') + '.', passage: proof, kind: 'responsibility', action },
  ]);
  assert.deepEqual(speakerCredits(proof, name, url), facts);
  assert.ok(!facts.some(fact => /spoke|attended|presented|Theo Dale/i.test(fact.claim + fact.passage)));
  const decision = { answer: 'yes', proposition: { kind: 'profile', relation: 'work', text: 'Northshore Group' } };
  assert.equal(answeredQuestionNumber(facts.at(-1).claim, [decision]), null);
});

test('requires a labelled event, a uniquely named speaker card, and a public event page', () => {
  assert.deepEqual(speakerCredits(original.replace(marker, 'REGISTRATION'), name, url), []);
  assert.deepEqual(speakerCredits(original.replace(title, '## About'), name, url), []);
  assert.deepEqual(speakerCredits(original + '\n\n' + card, name, url), []);
  assert.deepEqual(speakerCredits(original + '\n\n' + 'Other presenter biographies.\n\n'.repeat(30) + card, name, url), []);
  assert.deepEqual(speakerCredits(original.replace(card, 'Theo Dale mentions Mira Vale in a welcome speech.'), name, url), []);
  assert.deepEqual(speakerCredits(original, name, 'https://guild.example/people-directory'), []);
});

test('keeps a confirmed programme card but rejects history after a change of actor, negation, or conditional wording', () => {
  for (const body of [
    'She introduced Natalie Reed to the audience. ' + previous,
    'She collaborated with Natalie Reed on research. ' + previous,
    'Natalie Reed managed the programme. ' + previous,
    'She was interviewed by Natalie Reed. ' + previous,
    'She managed delivery projects. ' + previous.replace('she was', 'she was never'),
    'She managed delivery projects. ' + previous.replace('she was', 'she might have been'),
    'She managed delivery projects. ' + previous.replace('Prior to Northshore Group', 'Prior to Cedar Labs'),
    'He managed delivery projects. ' + previous,
    'He managed delivery projects. ' + previous.replace('she was', 'he was'),
    'She managed delivery projects. ' + previous.replace('Harbour Corporation', 'Harbour Corporation and Cedar Labs'),
  ]) {
    const facts = speakerCredits(original.replace(card, opening + ' ' + body), name, url);
    assert.deepEqual(facts.map(fact => [fact.kind, fact.past]), [['listed-speaker', undefined], ['listed-role', true]], body);
  }
});

test('rejects a card that repeats another subject in its opening and keeps evidence free of sensitive material', () => {
  assert.deepEqual(speakerCredits(original.replace('Ms Mira Vale leads', 'Ms Natalie Reed leads'), name, url), []);
  assert.deepEqual(speakerCredits(original.replace(joining, 'Her phone number was posted publicly.'), name, url), []);
});

test('a responsibility describes the same person’s stated purpose without suggesting a measured outcome', () => {
  for (const alternative of [
    joining.replace('She', 'He'),
    joining.replace('She', 'Natalie Reed'),
    joining.replace('She collaborates', 'She does not collaborate'),
    joining.replace('She collaborates', 'She plans to collaborate'),
    joining.replace(action, 'already minimised the environmental footprint of business operations'),
    'She introduced Natalie Reed to the group. ' + joining,
    joining.replace('the environmental footprint', 'the team’s environmental footprint'),
    joining.replace(', while improving service delivery.', ', if the programme receives funding.'),
  ]) {
    const facts = speakerCredits(original.replace(joining, alternative), name, url);
    assert.ok(facts.every(fact => fact.kind !== 'responsibility'), alternative);
  }
});
