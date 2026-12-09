import assert from 'node:assert/strict';
import test from 'node:test';
import { publicSourceUrl } from './public-source.mjs';
import { createFixedProvider } from './provider.mjs';

test('retained public source links exclude contact, secret, and local URLs', () => {
  assert.equal(publicSourceUrl('https://zine.example/watch?v=film'), true);
  assert.equal(publicSourceUrl('https://zine.example/programme#student-credits'), true);
  for (const url of ['https://127.0.0.1:9000', 'https://local.lan.local/', 'https://x.example/?sig=abc',
    'https://localhost./page', 'https://x.example/#/page?api_key=example', 'https://x.example/?tel=87650000',
    'https://x.example/#%73ig=example', 'https://x.example/%2B6587650000',
    'https://x.example/u/avery%40example.org', 'https://x.example/#access_token=abc']) assert.equal(publicSourceUrl(url), false);
});

test('a profile-linked first-person contact disclosure is masked locally and never reaches the model', async () => {
  const identity = { name: 'Avery Reed', profileUrl: 'https://www.linkedin.com/in/avery-reed-example' };
  const author = 'By [Avery Reed](' + identity.profileUrl + ')';
  const url = 'https://writing.example/public-letter';
  async function run(original, pair = identity, choice = 'yes') {
    const findings = [], inputs = [];
    const provider = createFixedProvider({ broad: true, identityMode: pair.profileUrl ? 'profile' : 'name-only',
      search: async () => [{ url, title: 'Public letter' }], read: async () => original,
      ask: async (_instruction, data) => { inputs.push(data); return data.pages ? { selections: [] } : { supportedIds: [] }; } });
    await provider(pair, { signal: new AbortController().signal, clarify: async () => choice, onFinding: value => findings.push(value) });
    assert.doesNotMatch(JSON.stringify({ findings, inputs }), /avery@example\.org|202.555.0101/);
    return findings;
  }
  const note = 'My personal email is avery@example.org, and my mobile number is 202-555-0101.';
  const [finding] = await run(author + '\n' + note);
  assert.equal(finding.category, 'public_contact');
  assert.ok(finding.claim.includes(identity.name));
  assert.ok(finding.sources[0].passage.startsWith('By ' + identity.name + '\n'));
  assert.equal(finding.sources[0].url, url);
  assert.match(finding.sources[0].passage, /\[email address hidden\]/);
  assert.match(finding.sources[0].passage, /\[phone number hidden\]/);
  assert.deepEqual(await run('By Someone Else\n' + note), []);
  assert.deepEqual(await run(author + '\nPlease book via the club office at avery@example.org.'), []);
  assert.deepEqual(await run(author + '\n' + note, { name: identity.name, profileUrl: '' }), []);
  assert.deepEqual(await run('By Avery Reed\n' + note, identity, 'skip'), []);
  assert.equal((await run('By Avery Reed\n' + note))[0].category, 'public_contact');
});
