import assert from 'node:assert/strict';
import test from 'node:test';
import { containsFullName, findingNamesSubject } from './full-name.mjs';

test('the full name is a literal, contiguous phrase in visible text', () => {
  const name = 'Zoë A. O’Reed';
  for (const source of ['By ZOË A. O’REED.', 'By Zoe\u0308\u00a0A.\tO’Reed, speaker.',
    '[Zoë A. O’Reed](https://theatre.example/credits) performed.']) assert.ok(containsFullName(source, name));
  for (const source of ['Zoë performed.', 'O’Reed, Zoë A.', 'Zoë Alice O’Reed', 'Zoë A O’Reed',
    'Zoë Ax O’Reed', 'Zoë A. O’Reeder', 'McZoë A. O’Reed', '_Zoë A. O’Reed', 'Zoë A. O’Reed_mark',
    'Zoë A. O’Reed\u0301', '[Another Artist](https://example.org/Zo%C3%AB%20A.%20O%E2%80%99Reed)',
    'Zoë [credits](https://other.example/) A. O’Reed']) assert.equal(containsFullName(source, name), false, source);
  assert.equal(containsFullName('Contact River Brook@example.org', 'River Brook'), false);
  assert.equal(containsFullName('https://example.org/Brook', 'Brook'), false);
  assert.equal(containsFullName('<a title="River Brook">Programme</a>', 'River Brook'), false);
  assert.equal(containsFullName('<!-- River Brook --><script>let author = "River Brook";</script>', 'River Brook'), false);
  assert.equal(containsFullName('By <strong>River Brook</strong>', 'River Brook'), true);
});

test('the claim and every original passage have to contain the name', () => {
  const name = 'Sky Lark';
  const claim = 'Sky Lark directed the show.';
  const named = { passage: '[Sky Lark](https://theatre.example/sky) directed the show.' };
  const unnamed = { passage: 'I directed the show.', attribution: name, source: name };
  assert.equal(findingNamesSubject({ claim, sources: [named] }, name), true);
  for (const finding of [null, { claim, sources: [] }, { claim, sources: [named, unnamed] },
    { claim: 'I directed the show.', sources: [named] }]) assert.equal(findingNamesSubject(finding, name), false);
});
