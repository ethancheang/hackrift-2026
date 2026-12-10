import { rateLimitDelay } from './retry-delay.mjs';

const endpoint = 'https://api.prod.adaptionlabs.ai/api/v1/responses';
export const maxAdaptionInputBytes = 12 * 1024;

export function assessmentRetryDelay(error) {
  if (error?.name === 'TimeoutError') return 0;
  const status = error?.status;
  if (status !== 429 && !(Number.isInteger(status) && status >= 500 && status <= 599)) return null;
  const ms = rateLimitDelay(error.retryAfter, Date.now, status === 429 ? 1000 : 0);
  return ms <= 5000 ? ms : null;
}

export async function askGemma(instruction, data, { signal, fetchImpl = fetch } = {}) {
  const input = typeof data === 'string' ? data : JSON.stringify(data);
  if (typeof instruction !== 'string' || !instruction.trim() || !input?.trim()) {
    throw new Error('An instruction and evidence are required for Adaption inference.');
  }
  if (Buffer.byteLength(instruction) + Buffer.byteLength(input) > maxAdaptionInputBytes) {
    throw new Error('Adaption prompt exceeds 12 KiB.');
  }
  const key = process.env.ADAPTION_API_KEY?.trim();
  if (!key) {
    const error = new Error('Set ADAPTION_API_KEY to use hosted inference.');
    error.code = 'adaption-not-configured';
    throw error;
  }
  const deadline = AbortSignal.timeout(20000);
  const response = await fetchImpl(endpoint, {
    method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: 'gemma-4-26b-a4b-it', instructions: instruction, input, max_output_tokens: 2048,
      temperature: 0, store: false, tools: [], tool_choice: 'none', agentic_memory: false,
    }),
    signal: signal ? AbortSignal.any([signal, deadline]) : deadline,
    redirect: 'error',
  });
  if (!response.ok) {
    const error = new Error(`Adaption request failed (HTTP ${response.status}).`);
    error.status = response.status;
    error.retryAfter = response.headers.get('retry-after');
    throw error;
  }
  const reply = await response.json();
  if (reply.status !== 'completed' || reply.error || typeof reply.output_text !== 'string' || !reply.output_text.trim()) {
    throw new Error('Adaption did not return a complete text response.');
  }
  const text = reply.output_text.trim();
  const fence = /^`{3}(?:json)?\s*\n([\s\S]*?)\n`{3}$/i.exec(text);
  return fence ? fence[1].trim() : text;
}
