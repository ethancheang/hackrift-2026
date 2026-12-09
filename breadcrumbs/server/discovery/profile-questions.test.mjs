import assert from 'node:assert/strict';
import test from 'node:test';
import { nextIdentityQuestion, reviewPublicEvidence } from './binary-review.mjs';
import { profileProposition } from './profile-questions.mjs';
import { linkedInStatements } from './linkedin-fallback.mjs';
import { createGuidedDiscovery } from './guided.mjs';
import { createSearchSession } from './workflow.mjs';

const name = 'Mira Vale';
const person = (id, ...passages) => {
  const profile = 'https://www.linkedin.com/in/mira-' + id;
  return { profile, rows: passages.map(passage => ({
    passage, matchedName: name, category: 'community', verified: true, memberUrl: profile,
    sources: [{ passage, matchedName: name, url: profile }],
  })) };
};
const student = person('student', name + ' studies at SIT.', name + ' presented Lantern Loom.');
const athlete = person('athlete', name + ' is part of Team SG.', name + ' plays badminton.');
const incomplete = person('unknown', name + ' took part in a workshop at SIT.');
const former = person('former', name + ' studied at SIT.');
const profileQuestions = { profileQuestions: true, firstName: 'Mira', groups: [student, athlete, incomplete] };

test('Gemma sees the candidate matrix and returns bounded Singlish wording for a public affiliation', async () => {
  const next = await nextIdentityQuestion({}, name, [], { ...profileQuestions,
    ask: async (instruction, data) => {
      assert.match(instruction, /missing fact means unknown/u);
      assert.equal(data.profiles.length, 3);
      assert.equal(data.profiles.find(profile => !profile.affiliations.length).findingCount, 1);
      assert.equal(data.options.length, 2);
      assert.doesNotMatch(JSON.stringify(data), /Lantern Loom|workshop/u);
      const chosen = data.options.find(option => option.text === 'Team SG');
      return { option: chosen.id, wording: 1 };
    },
  });
  assert.equal(next.question, 'Mira, you part of Team SG is it?');
  assert.equal(next.origin, 'model');
  const decision = { ...next, answer: 'yes' };
  assert.equal(await nextIdentityQuestion({}, name, [decision], profileQuestions), null);
  const audit = reviewPublicEvidence({}, name, [decision], profileQuestions);
  assert.ok(audit.filteredOut.some(row => row.sources[0].url === incomplete.profile && /ranked higher/u.test(row.reason)));
  assert.ok(audit.findings.some(row => row.claim.includes('badminton') && row.attribution === 'direct'));
  assert.ok(audit.findings.some(row => row.claim.includes('Team SG') && row.identityQuestionNumber === 1 && !row.line));
  assert.equal(audit.questions[0].question, next.question);
});

test('no removes affirmative evidence, a second question can resolve the rest, and the model cannot invent a question', async () => {
  const first = await nextIdentityQuestion({}, name, [], { ...profileQuestions,
    ask: async () => ({ option: 0, wording: 'Do you know your birthday?' }),
  });
  assert.equal(first.origin, 'fallback');
  assert.equal(first.question, 'Eh Mira, you study at SIT ah?');
  const firstAnswer = { ...first, answer: 'no' };
  const second = await nextIdentityQuestion({}, name, [firstAnswer], profileQuestions);
  assert.equal(second.question, 'Eh Mira, you part of Team SG ah?');
  const answers = [firstAnswer, { ...second, answer: 'no' }];
  assert.equal(await nextIdentityQuestion({}, name, answers, profileQuestions), null);
  const review = reviewPublicEvidence({}, name, answers, profileQuestions);
  assert.deepEqual(review.findings.map(row => row.sources[0].url), [incomplete.profile]);
  assert.equal(review.findings[0].attribution, 'provisional');
  assert.equal(review.filteredOut.length, 4);
});

test('the second encounter offers a different validated rhythm and preserves it in the audit', async () => {
  const first = await nextIdentityQuestion({}, name, [], profileQuestions);
  const decision = { ...first, answer: 'no' };
  const second = await nextIdentityQuestion({}, name, [decision], { ...profileQuestions,
    ask: async (instruction, data) => {
      assert.match(instruction, /Singapore campus/u);
      assert.equal(data.turn, 2);
      assert.equal(data.previousAnswers[0].wording, first.question);
      const option = data.options.find(option => option.text === 'Team SG');
      assert.equal(option.wording[2], 'Mira, you’re part of Team SG right?');
      return { option: option.id, wording: 2, question: 'Where do you live?' };
    },
  });
  assert.equal(second.question, 'Mira, you’re part of Team SG right?');
  assert.equal(second.origin, 'model');
  const answers = [decision, { ...second, answer: 'yes' }];
  assert.equal(await nextIdentityQuestion({}, name, answers, profileQuestions), null);
  assert.equal(reviewPublicEvidence({}, name, answers, profileQuestions).questions[1].question, second.question);
});

test('no question for a shared affiliation, attendance alone, or one profile', async () => {
  const sameSchool = person('other-student', name + ' is a student at SIT.');
  assert.equal(await nextIdentityQuestion({}, name, [], { ...profileQuestions, groups: [student, sameSchool] }), null);
  assert.equal(await nextIdentityQuestion({}, name, [], { ...profileQuestions, groups: [incomplete] }), null);
  assert.equal(await nextIdentityQuestion({}, name, [], { ...profileQuestions,
    groups: [incomplete, person('guest', name + ' presented at an event hosted by Team SG.')] }), null);
  assert.equal(profileProposition({ passage: name + ' is not a member of Team SG.' }, name), null);
  assert.equal(profileProposition({ passage: name + ' studied at a workshop at SIT.' }, name), null);
});

test('a historical affiliation cannot establish current membership, while the current one supports an earlier-experience question', async () => {
  const next = await nextIdentityQuestion({}, name, [], { ...profileQuestions, groups: [student, former] });
  assert.equal(next.question, 'Eh Mira, you study at SIT ah?');
  const before = await nextIdentityQuestion({}, name, [], { ...profileQuestions, groups: [former, incomplete] });
  assert.match(before.question, /ever studied at SIT before ah\?/u);
  const no = { ...before, answer: 'no' };
  assert.equal(reviewPublicEvidence({}, name, [no], { ...profileQuestions, groups: [student, former, incomplete] }).filteredOut
    .filter(row => /denied/u.test(row.reason)).length, 3);
});

test('first-person profile statements can corroborate an affiliation without using comments or adjacent names', () => {
  const url = 'https://www.linkedin.com/in/mira-student';
  const source = '# Mira Vale | LinkedIn\nAbout\nI study at SIT.\nComments\nI work at Other Studio.';
  const [finding] = linkedInStatements(source, name, url);
  assert.ok(finding);
  assert.deepEqual(profileProposition({ ...finding, passage: finding.claim }, name),
    { kind: 'profile', relation: 'study', text: 'SIT', past: false });
  assert.equal(linkedInStatements(source, name, url).length, 1);
});

test('the notebook workflow asks a broad profile question, searches the confirmed clue, and keeps independent findings', async () => {
  const originals = new Map([
    [student.profile, '# Mira Vale | LinkedIn\nAbout\nI study at SIT. I enjoy playing chess as a hobby.'],
    [athlete.profile, '# Mira Vale | LinkedIn\nAbout\nI am part of Team SG. I play badminton in my spare time.'],
  ]);
  const searches = [];
  const ask = async (_instruction, data) => {
    if (data.options) return { option: data.options.find(option => option.text === 'SIT').id, wording: 0 };
    return { selections: [], supportedIds: [] };
  };
  const session = createSearchSession({ firstName: 'Mira', lastName: 'Vale', consent: true, ask,
    createDiscovery(identity, options) {
      return createGuidedDiscovery(identity, { ...options,
        search: async query => {
          searches.push(query);
          return query === '"Mira Vale" LinkedIn' ? [...originals.keys()].map(url => ({ url, title: name })) : [];
        },
        read: async url => originals.get(url),
      });
    },
  });
  try {
    session.start();
    const { prompt } = await session.waitForInput();
    assert.equal(prompt.question, 'Eh Mira, you study at SIT ah?');
    assert.equal(prompt.origin, 'model');
    assert.ok(session.answer(prompt.id, 'yes'));
    const state = await session.waitForInput();
    assert.equal(state.status, 'complete');
    assert.equal(searches.length, 15);
    assert.equal(searches.at(-1), '"Mira Vale" "SIT"');
    assert.ok(searches.every(query => !query.includes('Singapore')));
    assert.ok(state.findings.some(row => row.claim.includes('chess') && row.sources[0].url === student.profile));
    assert.ok(state.findings.every(row => !row.claim.includes('SIT')));
    assert.deepEqual(session.reviewEvidence().questions.map(question => question.answer), ['yes']);
  } finally {
    session.end();
  }
});

test('the live workflow can distinguish namesakes from validated employer cards', async () => {
  const originals = new Map([
    ['https://cedar.example/speakers', name + ', Senior Software Engineer at Cedar Labs'],
    ['https://copper.example/speakers', name + ', Lead Software Engineer at Copper Studios'],
  ]);
  const session = createSearchSession({ firstName: 'Mira', lastName: 'Vale', consent: true,
    ask: async (_instruction, data) => data.options ? { option: data.options.find(option => option.text === 'Cedar Labs').id, wording: 0 }
      : { selections: [], supportedIds: [] },
    createDiscovery(identity, options) {
      return createGuidedDiscovery(identity, { ...options,
        search: async query => query === '"Mira Vale"' ? [...originals.keys()].map(url => ({ url, title: name })) : [],
        read: async url => originals.get(url),
      });
    },
  });
  try {
    session.start();
    const { prompt } = await session.waitForInput();
    assert.equal(prompt?.question, 'Eh Mira, you work at Cedar Labs ah?');
    assert.ok(session.answer(prompt.id, 'yes'));
    assert.equal((await session.waitForInput()).status, 'complete');
    const audit = session.reviewEvidence();
    assert.equal(audit.findings.find(row => row.claim.includes('Cedar Labs'))?.identityQuestionNumber, 1);
    assert.ok(audit.filteredOut.some(row => row.claim.includes('Copper Studios')));
  } finally {
    session.end();
  }
});
