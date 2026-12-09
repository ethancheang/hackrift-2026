import assert from 'node:assert/strict';
import test from 'node:test';
import { discoverySearchNames } from './full-name.mjs';
import { createGuidedDiscovery } from './guided.mjs';
import { personalSearchQueries } from './personal-search.mjs';
import { createRetrieval } from './retrieval.mjs';
import { createSearchSession } from './workflow.mjs';
import { publicMemberUrl, scopedReviewCredit } from './review-passage.mjs';

test('only a named link to a specific social account can join separate original credits', () => {
  for (const url of ['https://www.instagram.com/Mira.Vale/', 'https://facebook.com/Mira.Vale',
    'https://www.youtube.com/@Mira.Vale', 'https://www.tiktok.com/@Mira.Vale']) {
    const credit = scopedReviewCredit('[Mira Vale](' + url + ') played chess at the winter tournament.', { name: 'Mira Vale' });
    assert.deepEqual(credit.profileLinks, [publicMemberUrl(url)]);
    assert.ok(publicMemberUrl(url)?.includes('mira.vale'));
  }
  for (const url of ['https://instagram.com/reels', 'https://instagram.com/p/example', 'https://facebook.com/groups',
    'https://www.facebook.com/profile.php?id=11', 'https://youtube.com/watch?v=example', 'https://tiktok.com/@mira/video/123']) {
    assert.equal(publicMemberUrl(url), null);
  }
  assert.notEqual(publicMemberUrl('https://instagram.com/sam.lee'), publicMemberUrl('https://facebook.com/sam.lee'));
});

test('a tagged account at a social event supplies no activity credit on its own', () => {
  const label = '[Mira Vale](https://www.instagram.com/mira.vale/)';
  const identity = { name: 'Mira Vale' };
  const tags = 'People tagged: ' + label + ', Riverside Chess Club';
  const caption = label + ' won the Riverside Chess tournament.';
  assert.equal(scopedReviewCredit(tags, identity), null);
  assert.equal(scopedReviewCredit(tags + '\n' + caption, identity).passage, 'Mira Vale won the Riverside Chess tournament.');
});

test('personal channels use both name orders and shorter leads only when a middle name is supplied', () => {
  const names = discoverySearchNames({ firstName: 'Mira', middleName: 'Jade', lastName: 'Vale' });
  const publicPlan = personalSearchQueries(names.full[0], names);
  for (const name of [names.full[0], names.full[1], ...names.leads]) {
    const queries = publicPlan.filter(row => row.searchedName === name);
    assert.deepEqual(queries.map(row => row.query), [' LinkedIn', ' Instagram', ' Facebook', ' YouTube', ' TikTok', ' blog', '']
      .map(suffix => '"' + name + '"' + suffix));
    assert.ok(queries.every(row => row.leadOnly === names.leads.includes(name)));
    assert.deepEqual(queries.map(row => row.includeDomains),
      [['linkedin.com'], ['instagram.com'], ['facebook.com'], ['youtube.com', 'youtu.be'], ['tiktok.com'], undefined, undefined]);
  }
  assert.ok(names.full.every(form => publicPlan.some(row => row.searchedName === form)));
  assert.ok(publicPlan.every(row => !/birthday|family|email|Singapore/iu.test(row.query)));
});

test('personal retrieval spends up to twenty original reads after merging LinkedIn URL aliases', async () => {
  const member = 'https://www.linkedin.com/in/mira-vale';
  const localMember = 'https://sg.linkedin.com/in/mira-vale/';
  const post = 'https://linkedin.com/posts/fixture-post-activity-123456789-a';
  const feed = 'https://www.linkedin.com/feed/update/urn:li:activity:123456789';
  const reads = [];
  let web = 0;
  const session = createGuidedDiscovery({ firstName: 'Mira', lastName: 'Vale' }, {
    identityMode: 'name-only', reviewFocus: 'personal', requiredCountry: 'SG', shouldClarify: () => false,
    async search(query, options) {
      if (options.includeDomains?.includes('linkedin.com')) {
        const forward = query.startsWith('"Mira Vale"');
        const title = forward ? 'Mira Vale' : 'Vale Mira';
        return [{ url: forward ? member : localMember, title }, { url: forward ? post : feed, title }];
      }
      if (options.includeDomains) return [];
      assert.equal(options.numResults, 10);
      if (query.endsWith('"Paper Lanterns"')) return [];
      return Array.from({ length: 10 }, () => ({ url: `https://page${++web}.example/report`, title: 'Mira Vale' }));
    },
    async read(url) {
      reads.push(url);
      return 'Mira Vale presented Paper Lanterns at the public arts festival.';
    },
    ask: async () => ({ selections: [], supportedIds: [] }),
  });
  const result = await session.start();
  assert.equal(reads.length, 20);
  assert.equal(reads.filter(url => url === member || url === localMember).length, 1);
  assert.equal(reads.filter(url => url === post || url === feed).length, 1);
  assert.ok(result.matchesForReview.some(row => row.url === reads[19]));
  assert.ok(result.searches.some(row => row.label === 'Instagram' && row.includeDomains.includes('instagram.com')));
  assert.ok(result.candidates.some(row => row.status === 'deferred'));
});

test('a full original-page budget still checks exact previews across all six complete name orders', async () => {
  const identity = { firstName: 'Mira', middleName: 'Jade', lastName: 'Vale', name: 'Mira Jade Vale' };
  const namePlan = discoverySearchNames(identity);
  const named = namePlan.full.map((form, index) => ({ title: form, url: `https://named${index}.example/original` }));
  const references = Array.from({ length: 3 }, (_, index) => `https://reference${index}.example/original`);
  let count = 0;
  const retrieval = createRetrieval({ identity, namePlan, reviewFocus: 'personal', now: () => 0, referenceSourceUrls: references,
    async search(query) {
      const generic = { url: `https://generic${++count}.example/search` };
      const exact = named.find(item => query === `"${item.title}"`);
      return exact ? [generic, exact] : [generic];
    },
  });
  const originals = await retrieval.retrieve(null, { signal: new AbortController().signal });
  assert.equal(count, 32);
  assert.equal(originals.length, 20);
  for (const url of [...references, ...named.map(item => item.url)]) assert.ok(originals.some(item => item.url === url), url);
});

test('the personal notebook checks a signed disclosure locally and excludes people directories before reading', async () => {
  const url = 'https://journals.example/author-note';
  const address = 'mira@example.org';
  const queries = [], reads = [], modelInputs = [];
  const session = createSearchSession({ firstName: 'Mira', lastName: 'Vale', consent: true, reviewFocus: 'personal',
    confirmedSourceUrls: ['https://www.spokeo.com/example'],
    ask: async (...args) => { modelInputs.push(args); return {}; },
    createDiscovery: (identity, options) => createGuidedDiscovery(identity, { ...options,
      search: async query => {
        queries.push(query);
        return [{ url: 'https://www.spokeo.com/example' }, { url, title: 'Vale Mira | Blog' }];
      },
      read: async source => { reads.push(source); return 'By Vale Mira\nMy email is ' + address + '.\nI am based in Singapore.'; },
    }),
  });
  try {
    session.start();
    const result = await session.waitForInput();
    assert.equal(result.status, 'complete');
    assert.deepEqual(reads, [url]);
    assert.ok(queries.includes('"Vale Mira" Instagram'));
    const audit = session.reviewEvidence();
    assert.deepEqual(audit.selfExposures, [{ kind: 'email', matchedName: 'Vale Mira', url, playerConfirmedSource: false }]);
    assert.deepEqual(result.findings, []);
    assert.ok(!JSON.stringify([audit, result, modelInputs]).includes(address));
  } finally { session.end(); }
});
