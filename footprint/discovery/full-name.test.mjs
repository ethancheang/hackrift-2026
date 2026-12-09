import assert from 'node:assert/strict';
import test from 'node:test';
import { containsFullName, discoveryFirstName, discoveryName, discoveryNameVariants, discoverySearchNames, findingNamesSubject, matchedFullName } from './full-name.mjs';

test('first, middle, and last fields generate complete permutations and separate shortened leads', () => {
  const input = { firstName: 'Mira Jo', middleName: 'K.', lastName: 'de O’Vale' };
  assert.equal(discoveryName(input), 'Mira Jo K. de O’Vale');
  const { full, leads } = discoverySearchNames(input);
  assert.equal(full[0], discoveryName(input));
  assert.deepEqual(new Set(full), new Set(['de O’Vale Mira Jo K.', 'de O’Vale K. Mira Jo', 'K. de O’Vale Mira Jo',
    'K. Mira Jo de O’Vale', 'Mira Jo K. de O’Vale', 'Mira Jo de O’Vale K.']));
  assert.deepEqual(leads, ['Mira Jo de O’Vale', 'de O’Vale Mira Jo']);
  assert.deepEqual(discoveryNameVariants({ firstName: 'Mira', middleName: '', lastName: 'Vale' }), ['Mira Vale', 'Vale Mira']);
  assert.deepEqual(discoveryNameVariants({ firstName: 'Mira', lastName: '' }), ['Mira']);
  assert.deepEqual(discoveryNameVariants({ firstName: 'Mira', middleName: 'K.', lastName: '' }), ['Mira K.', 'K. Mira']);
  assert.deepEqual(discoveryNameVariants({ firstName: 'Vale', lastName: 'VALE' }), ['Vale VALE']);
  assert.deepEqual(discoveryNameVariants({ givenName: 'Mira Jo', familyName: 'Vale' }), ['Mira Jo Vale']);
  assert.deepEqual(discoveryNameVariants({ name: 'Mira Jo Vale' }), ['Mira Jo Vale']);
  assert.throws(() => discoveryName({ ...input, givenName: 'Mira Jo' }), /one set/u);
  assert.throws(() => discoveryName({ ...input, middleName: 'K" or' }), /middle name/u);
  assert.equal(matchedFullName('A credit for DE O’VALE Mira Jo K.', 'de O’Vale Mira Jo K.'), 'DE O’VALE Mira Jo K.');
});

test('structured names retain every part and legacy full-name input still works', () => {
  const names = { givenName: 'Zoë Jean-Luc', familyName: 'de O’Reed' };
  assert.equal(discoveryName(names), 'Zoë Jean-Luc de O’Reed');
  assert.equal(discoveryName({ ...names, nameOrder: 'family-first' }), discoveryName(names));
  assert.equal(discoveryName({ ...names, name: ' Zoe\u0308   Jean-Luc de O’Reed ' }), 'Zoë Jean-Luc de O’Reed');
  assert.equal(discoveryName({ givenName: 'Kit (Mei Lin)', familyName: 'Vale' }), 'Kit (Mei Lin) Vale');
  assert.equal(discoveryName({ givenName: 'Mira', familyName: 'A/P Vale' }), 'Mira A/P Vale');
  assert.equal(discoveryName({ givenName: 'Moonlit', familyName: '' }), 'Moonlit');
  assert.equal(discoveryName({ name: '  Legacy Name  ' }), 'Legacy Name');
});

test('NPC speech preserves a whole entered first name and uses the first word for a literal name', () => {
  assert.equal(discoveryFirstName({ firstName: ' Mira Jo-Anne ', middleName: 'Fern', lastName: 'de O’Vale' }), 'Mira Jo-Anne');
  assert.equal(discoveryFirstName({ givenName: 'Mei Lin', familyName: 'Vale' }), 'Mei Lin');
  assert.equal(discoveryFirstName({ firstName: 'Sol', lastName: '' }), 'Sol');
  assert.equal(discoveryFirstName({ name: 'Mira Jade Vale' }), 'Mira');
  assert.equal(discoveryFirstName({}, 'Mira Vale'), 'Mira');
});

test('incomplete, contradictory, and unsafe name fields fail before search', () => {
  const fields = { givenName: 'Mira', familyName: 'Vale' };
  for (const input of [{ givenName: 'Mira' }, { familyName: 'Vale' },
    { ...fields, name: 'Vale Mira' }, { ...fields, givenName: '"Mira' },
    { ...fields, familyName: 'Va\nle' }, { ...fields, givenName: '1234' }, { ...fields, familyName: null },
    { ...fields, familyName: '   ' },
    { ...fields, familyName: 'a'.repeat(117) }]) {
    assert.throws(() => discoveryName({ name: 'Mira Vale', ...input }), /name/u);
  }
});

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

test('two bylines in different paragraphs cannot create a third name order', () => {
  for (const separator of ['\n\n', '\r\n  \r\n', '\u2029', '</p><p>', '</h2><div>', '<br><br>']) {
    const original = 'Mira Jade Vale' + separator + 'Mira Jade Vale';
    assert.equal(matchedFullName(original, 'Jade Vale Mira'), null);
    assert.equal(matchedFullName(original, 'Mira Jade Vale'), 'Mira Jade Vale');
  }
  for (const soft of ['\n', '\r\n', '<br/>', '</strong> <em>']) {
    assert.equal(matchedFullName('Mira Jade' + soft + 'Vale', 'Mira Jade Vale'), 'Mira Jade Vale');
  }
});
