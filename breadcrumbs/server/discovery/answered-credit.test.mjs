import assert from 'node:assert/strict';
import test from 'node:test';
import { answeredQuestionNumber, markAnsweredFindings } from './answered-credit.mjs';

const attendance = { kind: 'credit', text: 'Mira Vale wrote about attending Makers Summit and Solar Basecamp.',
  predicate: 'wrote about attending Makers Summit and Solar Basecamp' };
const project = { kind: 'label', relation: 'project', text: 'Lantern Loop' };
const sources = [{ url: 'https://festival.example/programme', passage: 'Mira Vale built Lantern Loop.' }];

test('attendance is already disclosed for either answer, including a signed title or reordered byline', () => {
  for (const answer of ['yes', 'no']) {
    const decisions = [{ proposition: project, answer: 'no' }, { proposition: attendance, answer }];
    for (const claim of ['Vale Mira took part in the Makers Summit and Solar Basecamp as a first-year student.',
      'Just wrapped up Makers Summit and Solar Basecamp | Vale Mira image',
      'Just wrapped up Solar Basecamp | Mira Vale image', 'Mira Vale joined the Makers Summit.',
      'Mira, the programme lists an attendee at Solar Basecamp.']) {
      assert.equal(answeredQuestionNumber(claim, decisions), 2, claim);
    }
    for (const claim of ['Mira Vale won Makers Summit.', 'Mira Vale taught robotics at Solar Basecamp.']) {
      assert.equal(answeredQuestionNumber(claim, decisions), null, claim);
    }
  }
  assert.equal(answeredQuestionNumber('Mira Vale went to Makers Summit.', [{ proposition: attendance }]), null);
});

test('an answered project keeps its original and cannot silence a separately evidenced detail on the same page', () => {
  const decisions = [{ proposition: project, answer: 'yes' }];
  const rows = ['Mira Vale created Lantern Loop at the festival.', 'Mira Vale designed a paper switch for Lantern Loop.',
    'Mira Vale worked on Lantern Loop Gardens.'].map((claim, id) => ({ claim, sources, id, line: 'Previously cached', dialogueModel: 'old' }));
  const result = markAnsweredFindings(rows, decisions);
  assert.deepEqual(result[0], { id: 0, claim: rows[0].claim, sources, identityQuestionNumber: 1,
    dialogueReason: 'identity-question', dialogueStatus: 'withheld', line: '' });
  assert.equal(rows[0].line, 'Previously cached');
  assert.deepEqual(result.slice(1), rows.slice(1));
  assert.deepEqual(markAnsweredFindings(result), result);
});
