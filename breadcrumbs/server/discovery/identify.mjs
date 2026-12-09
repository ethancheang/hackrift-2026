import { randomUUID } from 'node:crypto';
import { binaryAnswer, nextIdentityQuestion } from './binary-review.mjs';

export function createIdentification(name, onQuestion, mode = 'live', nameVariants, firstName, profileQuestions = false) {
  const decisions = [];
  let prompt = null, settle;

  async function askNext(result, ask, signal) {
    signal.throwIfAborted();
    const next = await nextIdentityQuestion(result, name, decisions, { mode, ask, signal, nameVariants, firstName, profileQuestions });
    signal.throwIfAborted();
    if (!next) return false;
    prompt = { kind: 'identity', promptId: randomUUID(), number: decisions.length + 1,
      question: next.question, origin: mode === 'fictional' ? 'fictional' : next.origin };
    const onAbort = () => settle(null);
    try {
      const reply = await new Promise(resolve => {
        settle = resolve;
        signal.addEventListener('abort', onAbort, { once: true });
        onQuestion?.({ ...prompt });
      });
      signal.throwIfAborted();
      decisions.push({ ...next, answer: reply });
      return true;
    } finally {
      signal.removeEventListener('abort', onAbort);
      prompt = null;
      settle = undefined;
    }
  }

  function answer(id, text) {
    const reply = binaryAnswer(text);
    if (!reply || !settle || prompt?.promptId !== id) return false;
    prompt = null;
    settle(reply);
    return true;
  }

  return {
    askNext, answer,
    get prompt() { return prompt && { ...prompt }; },
    get decisions() { return structuredClone(decisions); },
    get context() { return decisions.find(row => row.answer === 'yes' && row.proposition.kind === 'label')?.proposition.text ?? ''; },
  };
}
