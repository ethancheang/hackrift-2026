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
    { url: member, matchedName: name, state: 'supported', country: 'Singapore', basis: 'current-base',
      passage: 'Mira Vale · Location: Singapore', singleSubject: true, memberUrl: member });
  assert.deepEqual(extractSingaporeEvidence(account, [name], 'https://spokeo.com/person'), []);
});

test('a named member’s profile location accepts matching country codes and retains only country-level evidence', () => {
  const header = '# Mira Vale\nIllustrator\n';
  for (const [field, state, country] of [
    ['Singapore (SG)', 'supported', 'Singapore'], ['Singapore, Singapore (SG)', 'supported', 'Singapore'],
    ['Malaysia (MY)', 'conflicting', 'Malaysia'], ['Location: Example District, Malaysia (MY)', 'conflicting', 'Malaysia'],
    ['France (FR)', 'conflicting', 'France'], ['United Kingdom (GB)', 'conflicting', 'United Kingdom'],
  ]) {
    const [proof] = extractSingaporeEvidence(header + field + '\nPublic profile\n## About', [name], member);
    assert.equal(proof?.state, state);
    assert.equal(proof.country, country);
    assert.ok(proof.passage.includes(name) && proof.passage.includes(country));
    assert.doesNotMatch(proof.passage, /Example District/u);
  }
  for (const field of ['Malaysia (SG)', 'Singapore (MY)', 'Singapore (ZZ)', 'Singapore (SING)',
    'Conference in Singapore (SG)', 'Experience\nSingapore (SG)']) {
    assert.deepEqual(extractSingaporeEvidence(header + field, [name], member), []);
  }
  assert.deepEqual(extractSingaporeEvidence(header + 'Singapore (SG)', [name], 'https://www.linkedin.com/posts/a-post'), []);
  assert.equal(extractSingaporeEvidence('By Mira Vale\nI am based in Malaysia (MY).', [name], source)[0]?.passage,
    'Mira Vale · I am based in Malaysia (MY)');
});

test('a competition region belongs to the named WCA ID holder and differs from a venue or a current base', () => {
  const url = 'https://www.worldcubeassociation.org/persons/2022TEST01';
  const fields = 'Results\n# Mira Vale\nWCA ID\n2022TEST01\nMembership\nActive\n';
  for (const label of ['Region', 'Country/Region']) {
    const [proof] = extractSingaporeEvidence(fields + label + '\nAustralia\nCompetitions\nSingapore', [name], url);
    assert.equal(proof?.country, 'Australia');
    assert.equal(proof.state, 'conflicting');
    assert.equal(proof.basis, 'competition-region');
    assert.equal(proof.passage, name + ' · ' + label + ' · Australia');
  }
  for (const [text, page] of [[fields + 'Venue\nRegion\nAustralia', url], [fields + 'Competitions\nRegion\nAustralia', url],
    [fields + 'Region\nAustralia', url.replace('TEST01', 'DEMO01')], [fields.replace(name, 'Other Author') + 'Region\nAustralia', url],
    [fields + 'Region\nAustralia', 'https://www.worldcubeassociation.org/competitions/Example']]) {
    assert.deepEqual(extractSingaporeEvidence(text, [name], page), []);
  }
});

test('explicit origin statements preserve their basis and keep past journeys, event countries, and nationality adjectives separate', () => {
  for (const [text, passage] of [
    ['Mira Vale is from Australia.', 'Mira Vale is from Australia'],
    ['By Mira Vale\nI am from Australia.', 'Mira Vale · I am from Australia'],
    ['# Mira Vale\nCountry of origin: Australia', 'Mira Vale · Country of origin: Australia'],
  ]) {
    const [proof] = extractSingaporeEvidence(text, [name], member);
    assert.equal(proof?.basis, 'stated-origin');
    assert.equal(proof.country, 'Australia');
    assert.equal(proof.state, 'conflicting');
    assert.equal(proof.passage, passage);
  }
  for (const text of ['Mira Vale is Australian.', 'Mira Vale returned from Australia.',
    'Mira Vale is from Australia?', 'Mira Vale is from Australia Club.', 'Mira Vale was from Australia.',
    '# Mira Vale\n## Conference\nCountry of origin: Australia', 'Other Author\nI am from Australia.\nMira Vale',
    '# Mira Vale\nCompetition results\nCountry of origin: Australia']) {
    assert.deepEqual(extractSingaporeEvidence(text, [name], member), []);
  }
});

test('only an attributable foreign country excludes a namesake from questions and reveals', async () => {
  const credit = (memberUrl, title) => ({
    url: source, matchedName: name, profileLinks: [memberUrl], passage: name + ' presented ' + title + ' at the annual conference.',
  });
  const foreign = extractSingaporeEvidence('# Mira Vale | LinkedIn\nLocation: Malaysia', [name], namesake);
  const result = { requiredCountry: 'SG', regionEvidence: [...proof(), ...foreign], matchesForReview: [
    credit(namesake, 'Ocean Colours'), credit(member, 'Paper Lanterns'),
  ] };
  const audit = reviewPublicEvidence(result, name, [], { nameVariants: [name] });
  assert.equal(audit.region.status, 'supported');
  assert.match(audit.findings[0].claim, /Paper Lanterns/u);
  assert.equal(audit.filteredOut.length, 1);
  assert.match(audit.filteredOut[0].claim, /Ocean Colours/u);
  assert.match(audit.filteredOut[0].reason, /Malaysia/u);
  assert.equal(audit.filteredOut[0].regionEvidence[0].url, namesake);
  assert.equal(await nextIdentityQuestion(result, name, [], { nameVariants: [name] }), null);

  const conflicting = extractSingaporeEvidence('# Mira Vale | LinkedIn\nLocation: Malaysia', [name], member);
  const disputed = reviewPublicEvidence({ ...result, regionEvidence: [...proof(), ...foreign, ...conflicting] }, name, [], { nameVariants: [name] });
  assert.equal(disputed.region.status, 'excluded');
  assert.equal(disputed.findings.length, 0);
  assert.ok(await nextIdentityQuestion({ ...result, regionEvidence: proof() }, name, [], { nameVariants: [name] }));
});

test('a country sentence on a mixed programme cannot transfer to a separate same-name paragraph', () => {
  const document = '# Award recipients\nMira Vale is based in Singapore.\nMira Vale presented Paper Lanterns.';
  const regionEvidence = extractSingaporeEvidence(document, [name], source);
  const result = { requiredCountry: 'SG', regionEvidence, matchesForReview: [{ url: source, passage: name + ' presented Paper Lanterns.' }] };
  assert.equal(reviewPublicEvidence(result, name).region.status, 'unverified');
  assert.equal(reviewPublicEvidence(result, name).findings.length, 1);
  const exposure = { url: source, matchedName: name };
  assert.equal(singaporeExposureEvidence(exposure, result), false);
  assert.equal(singaporeExposureEvidence(exposure, { regionEvidence: extractSingaporeEvidence('# Mira Vale\nI am based in Singapore.', [name], source) }), true);
});

test('an overseas competitor record excludes its own credit while an identical namesake credit stays eligible', async () => {
  const url = 'https://www.worldcubeassociation.org/persons/2022TEST01';
  const passage = name + ' presented Paper Lanterns at the annual festival.';
  const regionEvidence = extractSingaporeEvidence('# ' + name + '\nWCA ID\n2022TEST01\nRegion\nAustralia', [name], url);
  const result = { requiredCountry: 'SG', regionEvidence, matchesForReview: [{ url, passage }, { url: source, passage }] };
  const audit = reviewPublicEvidence(result, name, [], { nameVariants: [name] });
  assert.equal(audit.region.status, 'unverified');
  assert.deepEqual(audit.findings.map(row => row.sources.map(item => item.url)), [[source]]);
  assert.equal(audit.filteredOut.length, 1);
  assert.equal(audit.filteredOut[0].reason, 'The competitor record lists Australia as its region.');
  assert.equal(audit.filteredOut[0].regionEvidence[0].url, url);
  assert.equal(await nextIdentityQuestion(result, name, [], { nameVariants: [name] }), null);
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
