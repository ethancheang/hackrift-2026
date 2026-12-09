import assert from 'node:assert/strict';
import test from 'node:test';
import { nextIdentityQuestion, reviewPublicEvidence } from './binary-review.mjs';
import { extractSingaporeEvidence, singaporeExposureEvidence } from './singapore-evidence.mjs';

const name = 'Mira Vale';
const member = 'https://www.linkedin.com/in/mira-vale';
const namesake = 'https://www.linkedin.com/in/other-mira';
const source = 'https://original.example/programme';
const account = '# Mira Vale | LinkedIn\nLocation: Singapore';
const proof = () => extractSingaporeEvidence(account, [name], member);

test('a current named or signed country statement is distinct from an event, an employer, or citizenship', () => {
  for (const line of ['Mira Vale is based in Singapore.', 'Mira Vale currently resides in Singapore.',
    'Mira Vale is a Singapore-based artist.', 'By Mira Vale\nI am now based in Singapore.']) {
    const [result] = extractSingaporeEvidence(line, [name], source);
    assert.equal(result?.state, 'supported');
  }
  for (const line of ['Mira Vale is Singaporean.', 'Mira Vale was based in Singapore.', 'Mira Vale lives in Singapore?',
    'Mira Vale is based in Singapore Polytechnic.', 'Mira Vale competed in Singapore.',
    'Mira Vale works for Singapore Labs.', 'Mira Vale is based in Singapore and Malaysia.',
    '# Conference speakers\nMira Vale\nLocation: Singapore',
    '# Mira Vale | LinkedIn\n# Experience\nLocation: Singapore',
    '# Mira Vale | LinkedIn\nEvent: A showcase\nLocation: Singapore',
    '# Mira Vale | LinkedIn\nComments\nMira Vale is based in Singapore.',
    '# Mira Vale\n<!--\nMira Vale is based in Singapore.\n-->']) {
    assert.deepEqual(extractSingaporeEvidence(line, [name], member), []);
  }
  assert.deepEqual(extractSingaporeEvidence(account, [name], member)[0],
    { url: member, matchedName: name, state: 'supported', passage: 'Mira Vale · Location: Singapore', singleSubject: true, memberUrl: member });
  assert.deepEqual(extractSingaporeEvidence(account, [name], 'https://spokeo.com/person'), []);
});

test('region evidence follows a linked member, and namesakes remain in the audit without generating questions', async () => {
  const credit = (memberUrl, title) => ({
    url: source, matchedName: name, profileLinks: [memberUrl], passage: name + ' presented ' + title + ' at the annual conference.',
  });
  const result = { requiredCountry: 'SG', regionEvidence: proof(), matchesForReview: [
    credit(namesake, 'Ocean Colours'), credit(member, 'Paper Lanterns'),
  ] };
  const audit = reviewPublicEvidence(result, name, [], { nameVariants: [name] });
  assert.equal(audit.region.status, 'supported');
  assert.match(audit.findings[0].claim, /Paper Lanterns/u);
  assert.equal(audit.filteredOut.length, 1);
  assert.match(audit.filteredOut[0].claim, /Ocean Colours/u);
  assert.match(audit.filteredOut[0].reason, /Singapore/u);
  assert.equal(await nextIdentityQuestion(result, name, [], { nameVariants: [name] }), null);

  const conflicting = extractSingaporeEvidence('# Mira Vale | LinkedIn\nLocation: Malaysia', [name], member);
  const disputed = reviewPublicEvidence({ ...result, regionEvidence: [...proof(), ...conflicting] }, name, [], { nameVariants: [name] });
  assert.equal(disputed.region.status, 'unverified');
  assert.equal(disputed.findings.length, 0);
});

test('a country sentence on a mixed programme cannot transfer to a separate same-name paragraph', () => {
  const document = '# Award recipients\nMira Vale is based in Singapore.\nMira Vale presented Paper Lanterns.';
  const regionEvidence = extractSingaporeEvidence(document, [name], source);
  const result = { requiredCountry: 'SG', regionEvidence, matchesForReview: [{ url: source, passage: name + ' presented Paper Lanterns.' }] };
  assert.equal(reviewPublicEvidence(result, name).findings.length, 0);
  const exposure = { url: source, matchedName: name };
  assert.equal(singaporeExposureEvidence(exposure, result), false);
  assert.equal(singaporeExposureEvidence(exposure, { regionEvidence: extractSingaporeEvidence('# Mira Vale\nI am based in Singapore.', [name], source) }), true);
});

test('an owned account can use the original Singapore citation while incomplete and disputed links cannot join profiles', () => {
  const hobby = 'https://instagram.com/miravale';
  const link = { sourceUrl: member, targetUrl: hobby, matchedName: name, status: 'matched' };
  const matchesForReview = [{ url: member, passage: 'Mira Vale presented Paper Lanterns.' },
    { url: hobby, passage: 'Mira Vale organised a pottery workshop.' }];
  function review(socialLinks) {
    return reviewPublicEvidence({ requiredCountry: 'SG', regionEvidence: proof(), socialLinks, matchesForReview }, name, [], { nameVariants: [name] });
  }
  const audit = review([link]);
  assert.equal(audit.findings.length, 2);
  assert.deepEqual(audit.region.sources.map(item => item.url), [member]);
  const foreign = extractSingaporeEvidence('# Mira Vale\nLocation: Kenya', [name], hobby);
  const disputed = reviewPublicEvidence({ requiredCountry: 'SG', regionEvidence: [...proof(), ...foreign],
    socialLinks: [link], matchesForReview }, name, [], { nameVariants: [name] });
  assert.equal(disputed.findings.length, 0);
  for (const links of [[{ ...link, status: 'unresolved' }], [link, { ...link, sourceUrl: namesake }]]) {
    const unlinked = review(links);
    assert.equal(unlinked.findings.length, 1);
    assert.equal(unlinked.filteredOut.length, 1);
  }
});
