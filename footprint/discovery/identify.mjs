import { randomUUID } from 'node:crypto';
import { publicClueTitle } from './context-credit.mjs';
import { visibleText } from './full-name.mjs';
import { openQuestion, questionInstructions } from './question.mjs';

// Only topic counts reach the model. Sources and candidate names stay local.
const themes = {
  project: {
    pattern: /\b(project|prototype|application|software|developer|robot|repository|hackathon)s?\b/i,
    question: 'Which public project, if any, could you name to help identify your work?',
  },
  publication: {
    pattern: /\b(publication|paper|book|essay|newsletter|article|blog|journal|writer|author|magazine)s?\b/i,
    question: 'Which public piece of writing, if any, could you identify by title?',
  },
  performance: {
    pattern: /\b(performance|performer|exhibition|production|film|music|concert|theatre|dance|showcase)s?\b/i,
    question: 'Which performance or exhibition, if any, could you identify by title?',
  },
  interview: {
    pattern: /\b(interview|podcast|speaker|transcript|recording|talk)s?\b/i,
    question: 'Which public talk or interview, if any, could you identify by title?',
  },
  club: {
    pattern: /\b(club|society|community|volunteer|association)s?\b/i,
    question: 'Which public group, if any, could you name to help identify your activities?',
  },
  event: {
    pattern: /\b(event|festival|competition|tournament|programme|conference|award)s?\b/i,
    question: 'Which public event, if any, could you name to help identify your participation?',
  },
};
const genericQuestion = 'What public project, group, or event could help distinguish you from someone with the same name?';
const instruction = 'Choose one supplied topic that can distinguish between the original credits for people with the same name. ' +
  questionInstructions + ' Return only JSON {"topic":"one supplied key","question":"...?"}.';

async function chooseQuestion(originals, infer, signal, name) {
  signal.throwIfAborted();
  const escapedName = name.trim().split(/\s+/u).map(part => part.replace(/[.*+?^$(){}|[\]\\]/gu, '\\$&')).join('\\s+');
  const subject = escapedName && new RegExp(escapedName, 'giu');
  const credits = originals.map(original => {
    const text = visibleText(String(original.title ?? '').slice(0, 250) + '\n' + String(original.text ?? '').slice(0, 450));
    return subject ? text.replace(subject, '') : text;
  });
  const publicTopics = {};
  for (const [topic, { pattern }] of Object.entries(themes)) {
    const count = credits.filter(credit => pattern.test(credit)).length;
    if (count) publicTopics[topic] = count;
  }
  if (!Object.keys(publicTopics).length) return { mode: 'fallback', reason: 'no-topic-evidence' };
  let reply;
  try {
    reply = await infer(instruction, { publicTopics, creditCount: credits.length });
  } catch {
    signal.throwIfAborted();
    return { mode: 'fallback', reason: 'model-unavailable' };
  }
  signal.throwIfAborted();
  if (typeof reply === 'string') {
    try { reply = JSON.parse(reply); } catch { return { mode: 'fallback', reason: 'invalid-selection' }; }
  }
  if (typeof reply?.topic !== 'string' || !Object.hasOwn(publicTopics, reply.topic)) {
    return { mode: 'fallback', reason: 'invalid-selection' };
  }
  return { mode: 'tailored', topic: reply.topic, wording: openQuestion(reply.question, [reply.topic]) };
}

export function createIdentification(name = '', onQuestion) {
  let prompt = null, settle, context = '', summary = null, completion;

  async function ask(hits, infer, signal) {
    const { wording, ...selection } = await chooseQuestion(hits, infer, signal, name);
    signal.throwIfAborted();
    summary = { ...selection, outcome: 'awaiting-answer' };
    const question = wording ?? (selection.mode === 'tailored' ? themes[selection.topic].question : genericQuestion);
    prompt = { kind: 'identity', promptId: randomUUID(), question, mode: selection.mode, origin: wording ? 'model' : 'fallback' };
    const onAbort = () => {
      summary.outcome = 'interrupted';
      prompt = null;
      settle('');
    };
    try {
      context = await new Promise(resolve => {
        settle = resolve;
        signal.addEventListener('abort', onAbort, { once: true });
        onQuestion?.({ ...prompt }, { ...summary });
      });
    } finally {
      signal.removeEventListener('abort', onAbort);
      prompt = null;
      settle = undefined;
    }
    signal.throwIfAborted();
    return context;
  }

  function answer(id, choice, text) {
    if (!settle || !prompt || id !== prompt.promptId || !['context', 'skip'].includes(choice)) return false;
    if (choice === 'context' && (typeof text !== 'string' || !text.trim() || text.length > 120 ||
        !/^[\p{L}\p{M}\p{N} ,.()'’&+\-]+$/u.test(text))) return false;
    prompt = null;
    const clue = choice === 'context' ? publicClueTitle(text, name) : '';
    if (choice === 'skip') summary.outcome = 'skipped';
    else summary.outcome = clue ? 'answered' : 'inconclusive';
    settle(clue);
    return true;
  }
  return {
    askOnce(hits, infer, signal) { return completion ??= ask(hits, infer, signal); },
    answer,
    get prompt() { return prompt && { ...prompt }; },
    get summary() { return summary && { ...summary }; },
    get context() { return context; },
  };
}
