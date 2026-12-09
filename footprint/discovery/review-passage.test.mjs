import test from 'node:test';
import assert from 'node:assert/strict';
import { reviewPassage } from './review-passage.mjs';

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
