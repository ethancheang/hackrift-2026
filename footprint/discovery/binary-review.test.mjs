import assert from 'node:assert/strict';
import test from 'node:test';
import { binaryAnswer, nextIdentityQuestion, reviewPublicEvidence, supportsProposition } from './binary-review.mjs';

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
  assert.ok(first.question.includes(name));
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
  assert.ok([...audit.findings, ...audit.filteredOut].every(row => row.line.includes(name) && row.sources[0].passage === row.claim));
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
  assert.match(question, /Mira \(Jo\) Vale/u);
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
  assert.equal(q.question, 'Mira Vale, you worked with Lantern House ah?');
  assert.ok(supportsProposition(groups, q.proposition, name));
  assert.equal(supportsProposition(groups.slice(1), q.proposition, name), false);
  const report = reviewPublicEvidence({}, name, [{ ...q, answer: 'yes' }], options);
  assert.equal(report.findings[0].sources[0].passage, quote);
  assert.equal(report.findings[0].line, 'Mira Vale, this source says you are listed as Director of Creative Services at Lantern House leh.');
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
  assert.equal(q.question, 'Mira Vale, you played drums at Winter House ah?');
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
