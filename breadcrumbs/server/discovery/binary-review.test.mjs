import assert from 'node:assert/strict';
import test from 'node:test';
import { binaryAnswer, nextIdentityQuestion, npcQuestion, reviewPublicEvidence, supportsProposition } from './binary-review.mjs';

const name = 'Mira Vale';
const programme = (slug, work) => {
  const passage = `${name} presented ${work} at the Harbour Showcase.`;
  return { category: 'project', claim: passage, sources: [{ passage, url: `https://arts.example/${slug}` }] };
};
const original = { findings: [programme('lamp', 'Lantern Loop'), programme('atlas', 'Paper Atlas'), programme('reed', 'Reed House')] };

test('a strict yes or no is required and the first two questions partition only plausible candidates', async () => {
  for (const invalid of ['', 'Not sure', 'yes, maybe', 'n', 0, true]) assert.equal(binaryAnswer(invalid), '');
  assert.equal(binaryAnswer(' YES '), 'yes');
  const first = await nextIdentityQuestion(original, name);
  assert.ok(first.question.startsWith('Mira, '));
  assert.equal(first.proposition.text, 'Lantern Loop');
  const decisions = [{ ...first, answer: 'no' }];
  const second = await nextIdentityQuestion(original, name, decisions);
  assert.equal(second.proposition.text, 'Paper Atlas');
  decisions.push({ ...second, answer: 'yes' });
  assert.equal(await nextIdentityQuestion(original, name, decisions), null);
  const audit = reviewPublicEvidence(original, name, decisions);
  assert.deepEqual(audit.questions, decisions.map(({ question, answer }) => ({ question, answer })));
  assert.deepEqual(audit.findings.map(row => row.claim), [original.findings[1].claim]);
  assert.equal(audit.findings[0].attribution, 'direct');
  assert.equal(audit.filteredOut.length, 2);
  assert.match(audit.filteredOut[0].reason, /reviewer denied/u);
  assert.equal(audit.findings[0].identityQuestionNumber, 2);
  assert.equal(audit.filteredOut[0].identityQuestionNumber, 1);
  for (const row of [...audit.findings, ...audit.filteredOut]) {
    assert.equal(row.sources[0].passage, row.claim);
    if (row.identityQuestionNumber) assert.equal(row.line, '');
    else assert.ok(row.line.startsWith('Mira, ') && !row.line.includes('Vale'));
  }
  assert.throws(() => reviewPublicEvidence(original, name, [{ ...first, answer: 'unsure' }]), /yes or no/u);
});

test('a model selects only a grounded, distinguishing proposition and cannot inject its own wording', async () => {
  const displayName = 'Mira (Jo) Vale';
  let calls = 0;
  const ask = (_instruction, input) => {
    calls++;
    assert.ok(input.options.includes('Paper Atlas'));
    return { option: input.options.indexOf('Paper Atlas'), question: 'What is your password?' };
  };
  const { question, origin } = await nextIdentityQuestion(original, name, [], { displayName, ask });
  assert.equal(calls, 1);
  assert.equal(origin, 'model');
  assert.match(question, /^Mira, /u);
  assert.doesNotMatch(question, /Jo|Vale/u);
  assert.match(question, /Paper Atlas/u);
  assert.doesNotMatch(question, /password/u);
  const clear = { findings: original.findings.slice(0, 1) };
  assert.equal(await nextIdentityQuestion(clear, name, [], { ask }), null);
  assert.equal(await nextIdentityQuestion({ findings: [] }, name, [], { ask }), null);
  assert.equal(calls, 1);
  assert.equal(reviewPublicEvidence(clear, name, [], { displayName }).findings[0].attribution, 'provisional');
});

test('questions use the credited employer, protect unrelated names, and preserve original quotes in the local audit', async () => {
  const claim = name + ' is listed as Director of Creative Services at Lantern House.';
  const quote = name + ', Director, Creative Services, Lantern House';
  const curated = passage => ({ profile: null, reviewedBiography: true, rows: [{
    passage, verified: true, category: 'project',
    sources: [{ url: 'https://arts.example/programme', passage: quote }],
  }] });
  const groups = [curated(claim), curated(name + ' built Paper Atlas alongside By Blue.')];
  const options = { groups };
  const q = await nextIdentityQuestion({}, name, [], options);
  assert.equal(q.question, 'Mira, you worked with Lantern House ah?');
  assert.ok(supportsProposition(groups, q.proposition, name));
  assert.equal(supportsProposition(groups.slice(1), q.proposition, name), false);
  const report = reviewPublicEvidence({}, name, [{ ...q, answer: 'yes' }], options);
  assert.equal(report.findings[0].sources[0].passage, quote);
  assert.equal(report.findings[0].line, 'Mira, you are listed as Director of Creative Services at Lantern House leh.');
  assert.ok(!report.findings[0].line.includes('“'));
  assert.equal(report.filteredOut.length, 1);
  assert.match(report.filteredOut[0].reason, /sources do not link/u);
});

test('labels in a heading or someone else’s credit cannot become the subject’s identity question', async () => {
  const groups = ['By Red Finch, ' + name + ' was in the audience.',
    name + ' introduced Red Finch, who presented Paper Atlas.'].map((passage, index) => ({
    profile: null, rows: [{ passage, verified: true, category: 'talk', sources: [{ url: 'https://arts.example/p-' + index, passage }] }],
  }));
  assert.equal(await nextIdentityQuestion({}, name, [], { groups }), null);
});

const namedCredit = (activity, host, subject = name) => {
  const passage = subject + ' ' + activity + '.';
  return { category: 'project', claim: passage, sources: [{ url: 'https://' + host + '/programme', passage }] };
};

test('a short, named performance credit can distinguish two namesakes with either binary answer', async () => {
  const result = { findings: [
    namedCredit('played drums at Winter House', 'winter.example'),
    namedCredit('performed music at Kite House', 'kite.example'),
  ] };
  const q = await nextIdentityQuestion(result, name);
  assert.equal(q.question, 'Mira, you played drums at Winter House ah?');
  for (const [answer, index] of [['yes', 0], ['no', 1]]) {
    const decisions = [{ ...q, answer }];
    assert.equal(await nextIdentityQuestion(result, name, decisions), null);
    const audit = reviewPublicEvidence(result, name, decisions);
    assert.deepEqual(audit.findings.map(row => row.claim), [result.findings[index].claim]);
    assert.deepEqual(audit.filteredOut.map(row => row.claim), [result.findings[1 - index].claim]);
  }
});

test('a repeat citation is retained without creating a candidate and stays unlinked between competing members', async () => {
  const activity = 'built Lantern Loop';
  const original = namedCredit(activity, 'winter.example');
  const copy = namedCredit(activity, 'kite.example');
  const single = { findings: [original, copy] };
  assert.equal(await nextIdentityQuestion(single, name), null);
  assert.deepEqual(reviewPublicEvidence(single, name).findings[0].sources.map(row => row.url),
    [original.sources[0].url, copy.sources[0].url]);
  const linked = (slug, host) => namedCredit(activity, host, '[' + name + '](https://github.com/' + slug + ')');
  const multiple = { findings: [linked('mira-winter', 'winter.example'), linked('mira-spring', 'spring.example'), copy] };
  const audit = reviewPublicEvidence(multiple, name);
  assert.ok(audit.findings.every(row => row.sources.length === 1));
  assert.ok(audit.filteredOut.some(row => row.reason.includes('several profiles') && row.sources[0].url === copy.sources[0].url));
});

const player = 'Mira Lee Vale';
const reversed = 'Vale Mira Lee';
const nameVariants = [player, reversed];

test('two questions separate three full-name credits across bylines and use the supplied first name', async () => {
  const credits = [
    namedCredit('built Lantern Loop', 'canonical.example', player),
    namedCredit('built Paper Atlas', 'alternate.example', 'VALE Mira Lee'),
    namedCredit('built Reed House', 'third.example', reversed),
  ];
  const result = { findings: [credits[1], credits[0], credits[2]] };
  const options = { nameVariants, firstName: 'Mira Lee' };
  const first = await nextIdentityQuestion(result, player, [], options);
  assert.equal(first.question, 'Mira Lee, you worked on Lantern Loop ah?');
  const decisions = [{ ...first, answer: 'no' }];
  const second = await nextIdentityQuestion(result, player, decisions, options);
  assert.equal(second.question, 'Mira Lee, you worked on Paper Atlas ah?');
  decisions.push({ ...second, answer: 'yes' });
  assert.equal(await nextIdentityQuestion(result, player, decisions, options), null);
  const review = reviewPublicEvidence(result, player, decisions, options);
  assert.equal(review.findings.length, 1);
  const [finding] = review.findings;
  assert.equal(finding.matchedName, 'VALE Mira Lee');
  assert.equal(finding.claim, credits[1].claim);
  assert.equal(finding.sources[0].passage, credits[1].claim);
  assert.equal(finding.sources[0].matchedName, 'VALE Mira Lee');
  assert.equal(finding.sources[0].url, credits[1].sources[0].url);
  assert.equal(finding.attribution, 'provisional');
  assert.equal(finding.identityQuestionNumber, 2);
  assert.equal(finding.line, '');
  assert.deepEqual(review.filteredOut.map(row => row.sources[0].url),
    [credits[0].sources[0].url, credits[2].sources[0].url]);
});

test('shortened-only names, untrusted variant labels, and a clause crediting two spellings cannot produce findings', async () => {
  const complete = namedCredit('published Cloud Map', 'original.example', reversed);
  const short = namedCredit('built Missing Middle', 'short.example', 'Mira Vale');
  short.sources[0].matchedName = reversed;
  const extra = namedCredit('built Invented Credit', 'invalid.example', 'Mira May Vale');
  const mixed = namedCredit('and ' + reversed + ' built a shared display', 'mixed.example', player);
  const result = { findings: [short, extra, mixed, complete], nameVariants: [player, 'Mira Vale', 'Mira May Vale'] };
  assert.deepEqual(reviewPublicEvidence({ ...result, findings: [short, extra, complete] }, player).findings, []);
  const options = { nameVariants: [...nameVariants, 'Mira Vale'] };
  assert.equal(await nextIdentityQuestion(result, player, [], options), null);
  const { findings, filteredOut } = reviewPublicEvidence(result, player, [], options);
  assert.deepEqual(findings.map(row => row.claim), [complete.claim]);
  assert.equal(filteredOut.length, 0);
});

test('explicitly linked bylines share their credits and identical activities alone cannot distinguish namesakes', async () => {
  const link = (byline, id) => '[' + byline + '](https://github.com/' + id + ')';
  const canonical = namedCredit('built Beacon Reef', 'one.example', link(player, 'mira-one'));
  const alternate = namedCredit('built Paper Atlas', 'two.example', link(reversed, 'mira-one'));
  const rival = namedCredit('built Beacon Reef', 'three.example', link(reversed, 'mira-other'));
  const options = { nameVariants };
  assert.equal(await nextIdentityQuestion({ findings: [canonical, alternate] }, player, [], options), null);
  const original = { findings: [canonical, alternate, rival] };
  const q = await nextIdentityQuestion(original, player, [], options);
  assert.equal(q.question, 'Mira, you worked on Paper Atlas ah?');
  const audit = reviewPublicEvidence(original, player, [{ ...q, answer: 'yes' }], options);
  assert.deepEqual(audit.findings.map(row => row.matchedName), [player, reversed]);
  assert.equal(audit.findings[1].attribution, 'direct');
  assert.equal(audit.filteredOut[0].sources[0].url, rival.sources[0].url);
  const same = { findings: [
    namedCredit('played drums at Liberty Hall', 'one.example', player),
    namedCredit('played drums at Liberty Hall', 'two.example', reversed),
  ] };
  assert.equal(await nextIdentityQuestion(same, player, [], options), null);
  assert.equal(reviewPublicEvidence(same, player, [], options).filteredOut.length, 1);
});
test('a multi-word first name never changes a cited name, an eponymous project, or an alias', async () => {
  const displayName = 'Siang Woo Siah';
  const supplied = { firstName: 'Siang Woo', displayName, nameVariants: [displayName, 'Siah Siang Woo', 'Jo Teoh'] };
  const personalTitle = namedCredit('built the Jo Teoh Archive', 'archive.example', 'Siah Siang Woo');
  const alternative = namedCredit('built Cloud Map', 'map.example', displayName);
  const original = { findings: [personalTitle, alternative] };
  const question = await nextIdentityQuestion(original, displayName, [], supplied);
  assert.equal(question.question, 'Siang Woo, you worked on Cloud Map ah?');
  const audit = reviewPublicEvidence(original, displayName, [{ ...question, answer: 'no' }], supplied);
  assert.equal(audit.findings[0].claim, personalTitle.claim);
  assert.equal(audit.findings[0].sources[0].passage, personalTitle.claim);
  assert.equal(audit.findings[0].matchedName, 'Siah Siang Woo');
  for (const f of [...audit.findings, ...audit.filteredOut]) {
    if (f.identityQuestionNumber) assert.equal(f.line, '');
    else assert.ok(f.line.startsWith('Siang Woo, '));
    assert.doesNotMatch(f.line, /Siah|Teoh|Archive/u);
  }
  const saved = { question: 'Siang Woo Siah, you worked on Jo Teoh Archive ah?', answer: 'yes',
    proposition: { kind: 'label', relation: 'project', text: 'Jo Teoh Archive' } };
  assert.equal(npcQuestion(saved.proposition, supplied), 'Siang Woo, you worked on the project in that source ah?');
  assert.deepEqual(reviewPublicEvidence(original, displayName, [saved], supplied).questions,
    [{ question: 'Siang Woo, you worked on the project in that source ah?', answer: 'yes' }]);
  assert.match(saved.question, /Siah/u);
});

test('third-party attributions, role cards, and signed posts preserve the specifics without reading the full byline', () => {
  function line(claim, category = 'community', byline = name) {
    const sources = [{ url: 'https://festival.example/programme', passage: claim }];
    const groups = [{ profile: null, rows: [{ passage: claim, verified: true, category, matchedName: byline, sources }] }];
    const finding = reviewPublicEvidence({}, name, [], { groups, firstName: 'Mira', displayName: name }).findings[0];
    assert.equal(finding.claim, claim);
    assert.equal(finding.sources[0].passage, claim);
    assert.doesNotMatch(finding.line, /Vale|Abdullah/u);
    return finding.line;
  }
  assert.match(line('World Athletics lists Mira Vale in the 400 m, 200 m, and 100 m.'), /World Athletics lists someone in the 400 m, 200 m, and 100 m/u);
  assert.match(line('The EDCON programme listed Vale Mira on a panel about campus clubs.', 'talk', 'Vale Mira'),
    /the EDCON programme listed someone on a panel about campus clubs/u);
  assert.match(line('Mira Vale previously served as Deputy Director at Harbour Arts.', 'employer'), /someone with your name who previously served as Deputy Director at Harbour Arts/u);
  assert.match(line('Mira Vale describes working as a programme manager at Harbour Arts.'), /someone with your name who describes working as a programme manager/u);
  const card = line('Mira Vale, Chief Operating Officer ASEAN at MISUMI.AI | TGB', 'employer');
  assert.match(card, /Chief Operating Officer ASEAN at MISUMI\.AI/u);
  assert.doesNotMatch(card, /at TGB/u);
  assert.match(line('Mira Vale - Co-Founder | Stackforce', 'project'), /Co-Founder \| Stackforce/u);
  assert.match(line('Mira Vale | AI Tinkerers Singapore Member'), /lists a member of AI Tinkerers Singapore/u);
  assert.match(line('Our team showcased a robot at Harbour Festival. | Mira Vale', 'project'), /Our team showcased a robot at Harbour Festival/u);
  assert.match(line('Mira Vale Bin Abdullah spoke at a workshop.', 'talk'), /page includes a speaking credit/u);
});
