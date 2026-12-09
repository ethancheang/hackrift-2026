async function request(action, sessionId, data, { keepalive = false } = {}) {
  const headers = {};
  if (sessionId) headers['x-campus-session'] = sessionId;
  if (data !== undefined) headers['content-type'] = 'application/json';
  const response = await fetch('/api/campus/' + action, {
    method: data === undefined ? 'GET' : 'POST',
    headers,
    body: data === undefined ? undefined : JSON.stringify(data),
    cache: 'no-store',
    signal: AbortSignal.timeout(12000),
    keepalive,
  });
  const result = await response.json();
  if (!response.ok) {
    const error = new Error(result.error || 'The campus search is temporarily unavailable.');
    error.status = response.status;
    throw error;
  }
  return result;
}

export function startCampusSession(input) {
  return request('start', undefined, input);
}

export function pollCampusSession(sessionId) {
  return request('state', sessionId);
}

export function answerCampusQuestion(sessionId, promptId, answer) {
  return request('answer', sessionId, { promptId, answer });
}

export function endCampusSession(sessionId, options) {
  return request('end', sessionId, {}, options);
}

export async function fetchCampusSpeech(sessionId, text, voice, signal) {
  const response = await fetch('/api/tts', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-campus-session': sessionId },
    body: JSON.stringify({ text, voice }),
    signal: AbortSignal.any([signal, AbortSignal.timeout(18000)]),
    cache: 'no-store',
  });
  if (!response.ok) throw new Error('NPC voice could not load.');
  return response.blob();
}

export async function campusVoiceIds() {
  const response = await fetch('/api/voices', { cache: 'no-store', signal: AbortSignal.timeout(5000) });
  if (!response.ok) return [];
  const { voices } = await response.json();
  return Array.isArray(voices) ? voices : [];
}
