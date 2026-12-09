// The model sees topic counts, never a list of candidate answers. Constrain
// generated wording to ordinary open questions about a public activity.
const topicWords = {
  project: 'project projects prototype prototypes work',
  publication: 'writing publication publications article articles piece pieces book books paper papers',
  performance: 'performance performances show shows exhibition exhibitions concert concerts',
  interview: 'talk talks interview interviews podcast podcasts presentation presentations',
  club: 'club clubs group groups team teams organisation organisations society societies',
  event: 'event events conference conferences festival festivals competition competitions programme programmes',
  activity: 'activity activities role roles',
};
const conversationalWords = new Set((
  'what which a an the is are was were have has had can could would do did you your yours ' +
  'name named called title titles come comes mind of at on in with for from to by through up as ' +
  'or and if any one another other public recent recently lately last latest lately ' +
  'made make making built building created worked working contributed joined part taken take ' +
  'taking went presented gave given attend attended attending participated helped helping been ' +
  'written wrote published performed spoken involved associated shared there that this it ' +
  'remember about would we see spot find tell me following along alongside most'
).split(' '));
const allowed = new Set([...conversationalWords, ...Object.values(topicWords).join(' ').split(' ')]);

export function openQuestion(text, topics) {
  if (typeof text !== 'string' || text.length > 150 ||
      !/^(?:what|which) [a-z ,]+\?$/iu.test(text)) return null;
  const words = text.slice(0, -1).toLowerCase().split(/[ ,]+/u).filter(Boolean);
  if (words.length < 4 || words.some(word => !allowed.has(word))) return null;
  if (!topics.some(topic => topicWords[topic]?.split(' ').some(word => words.includes(word)))) return null;
  return text;
}

export const questionInstructions = 'Write one conversational, open question in British English as a friendly NPC. Start with What or Which. Ask for a public activity by name or title. Omit names, places, examples, and suggested answers. Use a single question of at most 20 words.';

export async function secondQuestion(fallback, ask, signal) {
  const guideWords = new Set(fallback.toLowerCase().match(/[a-z]+/gu));
  const topics = Object.keys(topicWords).filter(topic => topicWords[topic].split(' ').some(word => guideWords.has(word)));
  try {
    const reply = await ask(questionInstructions + ' Return only JSON {"question":"...?"}.',
      { turn: 2, goal: 'Distinguish two people after the first clue', topics, wordingGuide: fallback }, { signal });
    signal.throwIfAborted();
    const question = openQuestion((typeof reply === 'string' ? JSON.parse(reply) : reply)?.question, topics);
    if (question) return { question, origin: 'model' };
  } catch { signal.throwIfAborted(); }
  return { question: fallback, origin: 'fallback' };
}
