import test from 'node:test';
import assert from 'node:assert/strict';
import { discover } from './discover.mjs';
import { createGuidedDiscovery } from './guided.mjs';

const page = {
  url: 'https://example.org/project', source: 'Programme', attribution: 'Credits the confirmed public speaker.',
  text: 'Sam built the carousel project. Sam presented the carousel workshop. Sam published a paper on it. Sam lives in London and built software.',
};
const pick = (page, excerpt) => ({ page, excerpt, category: 'project' });

test('Adaption can select new professional passages, but cannot generate claim text', async () => {
  let calls = 0;
  const found = await discover([page, { ...page, url: 'https://example.org/again' }], async (_, { pages }) => {
    calls++;
    assert.deepEqual(pages[0].excerpts, ['Sam built the carousel project.', 'Sam presented the carousel workshop.', 'Sam published a paper on it.']);
    return JSON.stringify({ selections: [pick(0, 0), pick(0, 0), pick(0, 1), pick(0, 2), pick(1, 0)] });
  });
  assert.equal(calls, 1);
  assert.equal(found.length, 2);
  assert.equal(found[0].sources.length, 2);
  assert.equal(found[0].sources[0].attribution, page.attribution);
  assert.ok(page.text.includes(found[0].sources[0].passage));
  assert.equal(found[0].claim, found[0].sources[0].passage);
  const rerun = await discover([page], async () => ({ selections: [pick(0, 0)] }));
  assert.equal(rerun[0].id, found[0].id);
});

test('only eligible public evidence reaches the bounded prompt', async () => {
  const inputs = Array.from({ length: 150 }, (_, i) => ({ ...page, url: page.url + i }));
  const found = await discover(inputs, async (_, data) => {
    assert.ok(Buffer.byteLength(JSON.stringify(data)) < 11_000);
    return { selections: [] };
  });
  assert.deepEqual(found, []);
  const never = () => { throw new Error('Unexpected model call'); };
  assert.deepEqual(await discover([{ ...page, attribution: '' }, { ...page, text: 'Sam was born on Monday and developed software.' }], never), []);
});

test('entirely unusable selections and malformed results fail closed', async () => {
  for (const reply of [{ selections: [pick(1, 0)] }, { selections: [{ ...pick(0, 0), category: 'contact' }] },
    { selections: [pick(0, 0), { ...pick(0, 0), category: 'talk' }] }, { selections: {} }, {}, '<error>']) {
    await assert.rejects(discover([page], async () => reply));
  }
});

test('conflicting nominations withhold only that passage, including when a category repeats', async () => {
  const selections = [pick(0, 0), pick(0, 1), { ...pick(0, 0), category: 'talk' }, pick(0, 0), pick(0, 1)];
  const findings = await discover([page], async () => ({ selections }));
  assert.deepEqual(findings.map(finding => [finding.claim, finding.category]), [
    ['Sam presented the carousel workshop.', 'project'],
  ]);
});

test('the evidence provider independently checks the valid nomination in a mixed selector array', async () => {
  const name = 'Mira Vale';
  const passage = name + ' presented Lantern Loop at the Harbour Showcase.';
  for (const approved of [true, false]) {
    const checks = [];
    const run = createGuidedDiscovery({ name, profileUrl: '' }, {
      identityMode: 'name-only',
      shouldClarify: () => false,
      search: async () => [{ url: page.url, title: name }],
      read: async () => passage,
      ask: async (_instruction, data) => {
        if (data.pages) return { selections: [pick(0, 99), pick(0, 0), null] };
        checks.push(...data.findings);
        return { supportedIds: approved ? data.findings.map(finding => finding.id) : [] };
      },
    });
    const result = await run.start();
    assert.equal(result.status, 'complete');
    assert.deepEqual(checks.map(finding => finding.claim), [passage]);
    assert.deepEqual(result.findings.map(finding => finding.claim), approved ? [passage] : []);
  }
});
