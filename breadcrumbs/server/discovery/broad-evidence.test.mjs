import test from 'node:test';
import assert from 'node:assert/strict';
import { createFixedProvider } from './provider.mjs';

const name = 'Alex Sample';
const identity = { name, profileUrl: 'https://www.linkedin.com/in/fictional-alex-sample' };
const linked = `[${name}](${identity.profileUrl})`;
const url = 'https://festival.example/programme';

async function evaluate(text, { choice = 'yes', title = '', category = 'creative', broad = true } = {}) {
  const findings = [], prompts = [], excerpts = [];
  const provider = createFixedProvider({
    broad, search: async () => [{ url, title }], read: async () => text,
    ask: async (_instruction, data) => {
      if (!data.pages) return { supportedIds: data.findings.map(f => f.id) };
      excerpts.push(...data.pages[0].excerpts);
      return { selections: data.pages[0].excerpts.map((_, excerpt) => ({ page: 0, excerpt, category })) };
    },
  });
  await provider(identity, { signal: new AbortController().signal,
    clarify: async prompt => { prompts.push(prompt); return choice; }, onFinding: f => findings.push(f) });
  return { findings, prompts, excerpts };
}

test('a festival programme can credit a performance mid-sentence with an exact linked identity and original', async () => {
  const original = `At the lantern festival, ${linked} played the musical saw for the opening number.`;
  const { findings, prompts } = await evaluate(original);
  assert.equal(prompts.length, 0);
  assert.equal(findings[0]?.category, 'creative');
  assert.equal(findings[0].claim, original.replace(linked, name));
  assert.equal(findings[0].sources[0].passage, original);
  assert.equal((await evaluate(original, { broad: false })).findings.length, 0);
});

test('a signed retrospective can recall a mishap and an interview can quote an interest', async () => {
  const first = 'I once forgot the final line of my first pantomime.';
  const blog = `By ${name}\n\n${first}\n\nComments\nBy Other Writer\nI was the lead singer in a punk band.`;
  const quote = `${name}: “My favourite part of the open mic is improvising bird calls.”`;
  for (const [text, expected, category] of [[blog, name + ': ' + first, 'anecdote'], [quote, quote, 'interest']]) {
    const { findings, prompts, excerpts } = await evaluate(text, { category });
    assert.equal(prompts.length, 1);
    assert.deepEqual(excerpts, [expected]);
    assert.deepEqual(findings.map(f => f.claim), [expected]);
    assert.ok(text.includes(findings[0].sources[0].passage));
    assert.ok(findings[0].sources[0].passage.includes(name));
    assert.deepEqual((await evaluate(text, { category, choice: 'skip' })).findings, []);
  }
});

test('a club credit needs a confirmed identity; another speaker or sensitive details cannot supply an excerpt', async () => {
  const role = `${name} is the costume volunteer for the street theatre club.`;
  const text = [role, 'Interview with Alex Sample', 'Other Singer: I wore a lobster suit for the finale.',
    'By Alex Sample', 'Other Singer: I once forgot the guitar solo.',
    'Alex Sample lives at 12 Example Road and plays the oboe.'].join('\n');
  const { findings, excerpts } = await evaluate(text, { category: 'community' });
  assert.deepEqual(excerpts, [role]);
  assert.equal(findings[0].sources[0].passage, role);
  const different = text.replace(name, `[${name}](https://www.linkedin.com/in/fictional-different)`);
  assert.deepEqual((await evaluate(different)).findings, []);
});

test('the caller can ask the provider to verify beyond its first five hits within a bounded page limit', async () => {
  const hits = Array.from({ length: 11 }, (_, i) => ({ url: 'https://festival.example/' + i }));
  const reads = [];
  const run = createFixedProvider({ broad: true, pageLimit: 8, search: async () => hits,
    read: async url => { reads.push(url); return 'Empty programme'; } });
  await run(identity, { signal: new AbortController().signal, onFinding: () => {} });
  assert.equal(reads.length, 8);
  for (const limit of [0, -1, 41, 1.5]) assert.throws(() => createFixedProvider({ pageLimit: limit }));
});

test('a name-only run with an explicit profile link still needs the volunteer to confirm that particular original', async () => {
  const credit = `${linked} played the musical saw at the lantern festival.`;
  for (const answer of ['yes', 'no', 'skip', true, undefined]) {
    const reads = [], findings = [], questions = [];
    const provider = createFixedProvider({ broad: true, identityMode: 'name-only',
      search: async () => [{ url, text: credit }],
      read: async u => { reads.push(u); return credit; },
      ask: async (_instruction, data) => data.pages ? { selections: [{ page: 0, excerpt: 0, category: 'creative' }] }
        : { supportedIds: data.findings.map(f => f.id) } });
    const clarify = answer === undefined ? undefined : async (question, source) => { questions.push(source); return answer; };
    await provider({ name, profileUrl: '' }, { signal: new AbortController().signal, clarify, onFinding: f => findings.push(f) });
    if (clarify) assert.deepEqual(questions, [url]);
    assert.deepEqual(reads, answer === 'yes' ? [url] : []);
    assert.equal(findings.length, answer === 'yes' ? 1 : 0);
    if (findings.length) assert.match(findings[0].sources[0].attribution, /volunteer confirmed/i);
  }
});

test('a byline and date can support a candid paragraph, and an interview can identify its speaker after the quote', async () => {
  const paragraph = 'When I stepped onto the stage, I was still wearing the lobster costume.';
  const dated = `# An old programme\nBy ${name}\n17 March 2015\n\n${paragraph}\n\nOther Writer: I was there as well.`;
  const quote = `“My first instrument was a bicycle bell,” recalled ${name}.`;
  for (const [text, claim] of [[dated, name + ': ' + paragraph], [quote, quote]]) {
    const { findings } = await evaluate(text, { category: 'anecdote' });
    assert.deepEqual(findings.map(f => f.claim), [claim]);
    assert.ok(text.includes(findings[0].sources[0].passage));
    assert.ok(findings[0].sources[0].passage.includes(name));
  }
});

test('one page naming two people with competing profile links cannot resolve a name-only credit', async () => {
  const second = '[' + name + '](https://www.linkedin.com/in/fictional-namesake)';
  const body = linked + ' painted the backdrop.\n' + second + ' played the accordion.';
  const found = [];
  const provider = createFixedProvider({ broad: true, identityMode: 'name-only',
    search: async () => [{ url }], read: async () => body,
    ask: async (_instruction, data) => data.pages ? { selections: [{ page: 0, excerpt: 0, category: 'creative' }] }
      : { supportedIds: data.findings.map(f => f.id) } });
  await provider({ name, profileUrl: '' }, { signal: new AbortController().signal,
    clarify: async () => 'yes', onFinding: f => found.push(f) });
  assert.deepEqual(found, []);
});

test('reports an explicitly self-published reflection in the author’s words and rejects another speaker’s regret', async () => {
  const reflection = 'I regret sharing my rehearsal video before I had learnt the words.';
  const original = `By ${name}\n2013-09-28\n${reflection}\n\nComments\nOther Performer: I wish I had never shared my juggling clip.`;
  const { excerpts, findings } = await evaluate(original, { category: 'anecdote' });
  assert.deepEqual(excerpts, [name + ': ' + reflection]);
  assert.equal(findings[0].claim, name + ': ' + reflection);
  assert.ok(original.includes(findings[0].sources[0].passage));
  for (const text of [`By ${name}\n    Interview with Other Performer\n${reflection}`,
    `${name}: “I appeared in a leaked private recording of the rehearsal.”`,
    `# Leaked private messages\nBy ${name}\n${reflection}`,
    `Interview with ${name}\nOther Performer: “I regret sharing my first video.”`]) {
    assert.deepEqual((await evaluate(text, { category: 'anecdote' })).excerpts, []);
  }
});

test('a readable credit with a private destination in its original Markdown is withheld', async () => {
  const raw = `${linked} played at the [lantern concert](https://festival.example/programme?email=private%40example.org).`;
  const { findings, excerpts } = await evaluate(raw);
  assert.deepEqual(excerpts, []);
  assert.deepEqual(findings, []);
});

test('one public answer can corroborate a name-only credit locally without asking about individual pages', async () => {
  const club = 'Lantern Makers Club';
  const role = 'Alex Sample volunteered with the Lantern Makers Club at the arts festival.';
  const firstPerson = 'I wish I had rehearsed my opening line before uploading the clip.';
  const signed = '# Lantern Makers Club\nBy Alex Sample\n12 April 2011\n' + firstPerson;
  const run = async (body, clue = club) => {
    const found = [], statuses = [], questions = [];
    const provider = createFixedProvider({ broad: true, identityMode: 'name-only', matchContext: () => clue,
      search: async () => [{ url, title: name + ' · ' + club }], read: async () => body,
      ask: async (_instruction, data) => {
        if (data.pages) return { selections: data.pages[0].excerpts.map((_, excerpt) => ({ page: 0, excerpt, category: 'community' })) };
        assert.equal(data.matchClue, club.toLowerCase());
        return { supportedIds: data.findings.map(f => f.id) };
      } });
    await provider({ name, profileUrl: '' }, { signal: new AbortController().signal,
      clarify: async question => { questions.push(question); return 'skip'; }, onCandidate: x => statuses.push(x.status), onFinding: f => found.push(f) });
    assert.deepEqual(questions, []);
    return { found, statuses };
  };
  const signedClaim = name + ': ' + firstPerson;
  for (const [body, claim] of [[role, role], [signed, signedClaim], ['By Alex Sample | Lantern Makers Club\n' + firstPerson, signedClaim],
    ['By Alex Sample, Lantern Makers Club\n' + firstPerson, signedClaim]]) {
    const { found } = await run(body);
    assert.deepEqual(found.map(f => f.claim), [claim]);
    assert.match(found[0].sources[0].attribution, /answer/i);
    assert.ok(found[0].sources[0].passage.includes(club));
    assert.ok(found[0].sources[0].passage.includes(name));
  }
  for (const [body, clue] of [[role, 'Origami Guild'], [role, ''], [role, 'no'], [role, name],
    [role + '\nBy Other Volunteer\nI played the guitar.', 'guitar'],
    ['Alex Sample directed the orchestra.\nHarper Other: I joined the Lantern Makers Club.', club],
    ['Alex Sample volunteered for another club, while Harper Other joined the Lantern Makers Club.', club],
    ['Alex Sample interviewed Harper Other about the Lantern Makers Club.', club]]) {
    const { found, statuses } = await run(body, clue);
    assert.deepEqual(found, []);
    assert.deepEqual(statuses, ['unresolved']);
  }
});

test('two people with the same name and different public answers cannot share project evidence', async () => {
  const project = 'https://festival.example/lantern-robot';
  const evidence = new Map();
  const run = async (context, location, original) => {
    const found = [];
    const provider = createFixedProvider({ broad: true, evidence, identityMode: 'name-only', matchContext: () => context,
      search: async () => [{ url: location }], read: async () => original,
      ask: async (_instruction, data) => data.pages ? { selections: [{ page: 0, excerpt: 0, category: 'project' }] }
        : { supportedIds: data.findings.map(f => f.id) } });
    await provider({ name, profileUrl: '' }, { signal: new AbortController().signal, onFinding: f => found.push(f) });
    return found;
  };
  const credit = await run('Lantern Robot', url, `${name} built [Lantern Robot](${project}).`);
  assert.equal(credit.length, 1);
  const title = 'Lantern Robot won the student showcase award.';
  assert.deepEqual(await run('Other Festival', project, title), []);
  assert.deepEqual(await run('Lantern Robot', project, title), []);
  const namedAward = 'Lantern Robot won the student showcase award for its designer, Alex Sample.';
  assert.deepEqual(await run('Other Festival', project, namedAward), []);
  const [combined] = await run('Lantern Robot', project, title + '\n' + namedAward);
  assert.deepEqual(combined.sources.map(source => source.passage), [credit[0].sources[0].passage, namedAward]);
});

test('an exact-name snippet, host reference, or adjacent namesake cannot promote an unnamed original passage', async () => {
  const bare = 'I built the lantern robot for the festival.';
  const findings = [], statuses = [], inputs = [];
  const sources = [
    [url + '/given', 'Alex built the lantern robot for the festival.'],
    [url + '/surname', 'Sample built the lantern robot for the festival.'],
    [url + '/reversed', 'Sample Alex built the lantern robot for the festival.'],
    [url + '/inserted', 'Alex Other Sample built the lantern robot for the festival.'],
    [url + '/prefix', 'Alex Sampleton built the lantern robot for the festival.'],
    [url + '/host', 'Guest list: Alex Sample.\nBy Another Artist\n' + bare],
  ];
  const provider = createFixedProvider({ broad: true, pageLimit: sources.length,
    search: async () => sources.map(([url]) => ({ url, title: name })),
    read: async url => new Map(sources).get(url),
    reviewedSources: sources.map(([url]) => ({ ...identity, url, passages: [bare] })),
    ask: async (_instruction, input) => { inputs.push(input); return { selections: [] }; },
  });
  await provider(identity, { signal: new AbortController().signal, onFinding: f => findings.push(f),
    onCandidate: candidate => statuses.push(candidate.status) });
  assert.deepEqual(inputs, []);
  assert.deepEqual(findings, []);
  assert.deepEqual(statuses, ['name-mismatch', 'name-mismatch', 'name-mismatch', 'name-mismatch', 'name-mismatch', 'checked']);
});
