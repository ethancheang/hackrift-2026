import assert from 'node:assert/strict';
import test from 'node:test';
import { createGuidedDiscovery } from './guided.mjs';
import { extractSingaporeEvidence, linkedCountryProof, mergeSingaporeGroups } from './singapore-evidence.mjs';
import { ownedSocialLinks, socialOriginalBody, socialOriginalStatus } from './social-links.mjs';
import { createSearchSession } from './workflow.mjs';

const name = 'Mira Vale', bio = 'https://arts.example/mira';
const post = 'https://www.instagram.com/p/Test_Story/', blocked = 'https://facebook.com/mira.vale';
const unrelated = 'https://instagram.com/riverside.club';
const heading = '# Mira Vale\nMira Vale is based in Singapore.';
const page = [heading, 'My [Instagram post](' + post + ')', '[My Facebook](' + blocked + ')',
  'My favourite club uses [Instagram](' + unrelated + ').'].join('\n');

test('a Singapore original must explicitly name its subject’s own account or post', () => {
  const text = page + '\nMy sister’s [Instagram](https://instagram.com/another.person)\n' +
    '## Comments\n[My Instagram](https://instagram.com/commenter.one)';
  const anchors = extractSingaporeEvidence(text, [name], bio);
  assert.deepEqual(ownedSocialLinks(text, anchors).map(row => row.targetUrl), [post, blocked]);
  assert.deepEqual(ownedSocialLinks(text, []), []);
  assert.deepEqual(ownedSocialLinks(text, [...anchors, { ...anchors[0], state: 'conflicting' }]), []);
  const labelled = heading + '\nInstagram: [Mira Vale](https://instagram.com/mira.vale)\nFacebook: [Another Person](' + blocked + ')';
  assert.deepEqual(ownedSocialLinks(labelled, extractSingaporeEvidence(labelled, [name], bio)).map(row => row.targetUrl),
    ['https://instagram.com/mira.vale']);
  const guest = '# Mira Vale\nMira Vale attended an event in Singapore.\n[My Instagram](' + unrelated + ')';
  assert.deepEqual(ownedSocialLinks(guest, extractSingaporeEvidence(guest, [name], bio)), []);
});

test('a full author byline is required on the destination, and unrelated comments provide no material', () => {
  assert.equal(socialOriginalStatus('By Other Person\nMira Vale attended my concert.', name, post), 'unresolved');
  assert.equal(socialOriginalStatus('# Mira Vale\nBy Other Person\nI attended the concert.', name, post), 'unresolved');
  assert.equal(socialOriginalStatus('# Mira Vale\nI attended the concert.', name, post), 'unresolved');
  assert.equal(socialOriginalStatus('Mira Vale on Instagram: “I finished my first marathon.”', name, post), 'matched');
  assert.equal(socialOriginalStatus('# Mira Vale\nI attended the concert.', name, blocked), 'matched');
  assert.equal(socialOriginalStatus('Tags: Mira Vale\nMy concert', name, post), 'unresolved');
  assert.equal(socialOriginalStatus('# Mira Vale\nThis account is private.', name, blocked), 'unavailable');
  const body = 'By Mira Vale\nI enjoy playing chess.';
  assert.equal(socialOriginalBody(body + '\n## Comments\nMira Vale won a tournament.').trim(), body);
});

test('an explicitly owned social link on a named original with unknown geography can join the same author’s credits', () => {
  const text = '# Mira Vale\nMy [Instagram post](' + post + ')';
  const proofs = extractSingaporeEvidence(text, [name], bio);
  const [link] = ownedSocialLinks(text, proofs, [name], bio);
  assert.deepEqual(proofs, []);
  assert.equal(link.sourceUrl, bio);
  assert.equal(link.targetUrl, post);
  const credit = (url, passage) => ({ profile: null, rows: [{ passage, sources: [{ url, matchedName: name, passage }] }] });
  const groups = [credit(bio, 'Mira Vale presented the Paper Lantern showcase.'),
    credit(post, 'Mira Vale wrote about learning to play chess.'), credit(unrelated, 'Mira Vale assembled a chess table.')];
  const merged = mergeSingaporeGroups(groups, { requiredCountry: 'SG', regionEvidence: [],
    socialLinks: [{ ...link, status: 'matched' }] });
  assert.deepEqual(merged.map(group => group.rows.length), [2, 1]);
  assert.equal(mergeSingaporeGroups(groups, { requiredCountry: 'SG', socialLinks: [{ ...link, status: 'unresolved' }] }).length, 3);
  for (const original of ['# Art club\nMy [Instagram post](' + post + ')',
    '# Mira Vale\nBy Avery Vale\nMy [Instagram post](' + post + ')',
    '# Mira Vale\n## Comments\n[My Instagram](' + post + ')']) {
    assert.deepEqual(ownedSocialLinks(original, [], [name], bio), []);
  }
  const foreign = '# Mira Vale\nMira Vale lives in Malaysia.\nMy [Instagram post](' + post + ')';
  assert.deepEqual(ownedSocialLinks(foreign, extractSingaporeEvidence(foreign, [name], bio), [name], bio), []);
  const [away] = extractSingaporeEvidence('By Mira Vale\nI live in Malaysia.', [name], post);
  const source = groups[0].rows[0].sources[0];
  const evidence = { socialLinks: [{ ...link, status: 'matched' }] };
  assert.equal(linkedCountryProof(source, null, away, evidence), true);
  assert.equal(linkedCountryProof(groups[2].rows[0].sources[0], null, away, evidence), false);
  assert.equal(linkedCountryProof(source, null, away, { socialLinks: [{ ...link, status: 'unresolved' }] }), false);
  assert.equal(linkedCountryProof(source, null, away, { socialLinks: [...evidence.socialLinks,
    { ...link, sourceUrl: unrelated, status: 'matched' }] }), false);
});

test('name-only playtest follows a bounded pair of owned originals, and reveals a signed hobby with its Singapore source', async () => {
  const pages = new Map([[bio, page + '\n[My TikTok](https://tiktok.com/@third.choice)'],
    [post, 'By Mira Vale\nI enjoy playing chess.\n## Comments\nMira Vale won the Pacific Championship.']]);
  const reads = [], searches = [];
  const session = createSearchSession({
    firstName: 'Mira', lastName: 'Vale', consent: true, reviewFocus: 'personal',
    ask: async () => ({}),
    createDiscovery: (identity, options) => createGuidedDiscovery(identity, { ...options,
      search: async query => { searches.push(query); return [{ url: bio, title: name }]; },
      read: async url => {
        reads.push(url);
        if (url === blocked) throw new Error('Source unavailable');
        assert.ok(pages.has(url), 'unexpected original ' + url);
        return pages.get(url);
      },
      ask: async (_instruction, data) => data.pages ? { selections: [] } : data.findings ? { supportedIds: [] } : {},
    }),
  });
  try {
    session.start();
    const state = await session.waitForInput();
    assert.deepEqual(reads, [bio, post, blocked]);
    assert.ok(searches.every(query => !query.includes('Singapore')));
    assert.equal(state.status, 'incomplete');
    assert.ok(state.findings.some(row => row.sources.some(source => source.url === post) && row.claim.includes('playing chess')));
    assert.ok(!JSON.stringify(state.findings).includes('Pacific Championship'));
    const audit = session.reviewEvidence();
    assert.deepEqual(audit.socialLinks.map(({ sourceUrl, targetUrl, status }) => ({ sourceUrl, targetUrl, status })), [
      { sourceUrl: bio, targetUrl: post, status: 'matched' }, { sourceUrl: bio, targetUrl: blocked, status: 'unavailable' },
    ]);
  } finally { session.end(); }
});

test('name-only playtest follows an unknown-country author and respects a foreign base stated only at the destination', async () => {
  const origin = '# Mira Vale\nMira Vale presented Paper Lanterns at the Harbour Showcase.\nMy [Instagram post](' + post + ')';
  for (const [caption, status] of [['I enjoy playing chess.', 'unverified'], ['I live in Malaysia.', 'excluded']]) {
    const calls = [];
    const session = createSearchSession({ firstName: 'Mira', lastName: 'Vale', consent: true, ask: async () => ({}),
      createDiscovery: (identity, options) => createGuidedDiscovery(identity, { ...options, shouldClarify: () => false,
        search: async () => [{ url: bio, title: name }],
        read: async url => {
          calls.push(url);
          assert.ok(url === bio || url === post);
          return url === bio ? origin : 'By Mira Vale\n' + caption;
        },
        ask: async () => ({ selections: [], supportedIds: [] }),
      }) });
    try {
      session.start();
      const state = await session.waitForInput();
      const audit = session.reviewEvidence();
      assert.ok(calls.includes(post));
      assert.equal(audit.socialLinks[0].status, 'matched');
      assert.equal(audit.region.status, status);
      if (status === 'unverified') assert.ok(state.findings.some(row => row.claim.includes('playing chess')));
      else assert.equal(state.findings.length, 0);
    } finally { session.end(); }
  }
});
