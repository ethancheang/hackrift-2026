import { rateLimitDelay } from './retry-delay.mjs';
import { instagramPostUrl } from './public-source.mjs';
import { setTimeout as delay } from 'node:timers/promises';

const endpoint = 'https://mcp.exa.ai/mcp';
const retryIntervals = [1000, 2000];
const maxRetryWait = 5000;
const accountErrors = { 401: 'exa-access-denied', 402: 'exa-payment-required', 403: 'exa-access-denied', 429: 'exa-rate-limited' };

export function exaAccountFailure(error) {
  return Object.values(accountErrors).includes(error?.code) ? error.code : null;
}

function rpcMessage(body, contentType) {
  if (contentType.includes('application/json')) return JSON.parse(body);
  for (const event of body.split(/\r?\n\r?\n/)) {
    const data = event.split(/\r?\n/)
      .filter(line => line.startsWith('data:'))
      .map(line => line.slice(5).trimStart()).join('\n');
    if (!data) continue;
    const message = JSON.parse(data);
    if (message.id === 1) return message;
  }
  throw new Error('Exa did not return a response.');
}

async function callExa(name, args, { signal, fetchImpl = fetch, now = Date.now, wait = delay }) {
  const deadline = AbortSignal.timeout(25000);
  const request = {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
    signal: signal ? AbortSignal.any([signal, deadline]) : deadline,
    redirect: 'error',
  };
  const key = process.env.EXA_API_KEY?.trim();
  if (key) request.headers['x-api-key'] = key;
  let message, status;
  for (let attempt = 0; attempt <= retryIntervals.length; attempt++) {
    request.signal.throwIfAborted();
    const response = await fetchImpl(endpoint, request);
    status = response.status;
    if (response.ok) {
      message = rpcMessage(await response.text(), response.headers.get('content-type') ?? '');
      if (!message.error && !message.result?.isError) break;
      // Hosted MCP can return HTTP 200 even when Exa rejects the credentials.
      const detail = message.error?.message ?? message.result?.content?.[0]?.text;
      const match = typeof detail === 'string' && /^\w+_exa error \((\d{3})\):/u.exec(detail);
      if (!match) throw new Error(`Exa could not complete ${name}.`);
      status = Number(match[1]);
    } else {
      await response.body?.cancel();
    }
    if (status !== 429 || attempt === retryIntervals.length) break;
    const ms = rateLimitDelay(response.headers.get('retry-after'), now, retryIntervals[attempt]);
    if (ms > maxRetryWait) break;
    await wait(ms, undefined, { signal: request.signal });
  }
  if (!message || message.error || message.result?.isError || status >= 400) {
    const error = new Error(`Exa failed (HTTP ${status}).`);
    if (accountErrors[status]) error.code = accountErrors[status];
    throw error;
  }
  const content = message.result?.content;
  if (!Array.isArray(content)) throw new Error('Missing Exa result.');
  return content.filter(item => item.type === 'text').map(item => item.text);
}

function pagesFromText(text) {
  if (!text.trim() || /^no (?:search )?results\b/i.test(text.trim())) return [];
  return text.trim().split(/\r?\n(?:---\r?\n)?\s*(?=Title: [^\n]*\r?\nURL: )/).map(block => {
    const header = /^Title: ([^\r\n]*)\r?\nURL: (https?:\/\/[^\s]+)[^\n]*\n?/i.exec(block);
    if (!header) throw new Error('Exa returned an unrecognised search result.');
    const detail = block.slice(header[0].length);
    const passage = /^(?:Highlights|Text|Content):[ \t]*\r?\n?([\s\S]*)/m.exec(detail);
    return { url: header[2], title: header[1].trim(), text: (passage?.[1] ?? '').trim() };
  });
}

export async function searchExa(query, { numResults = 5, objective, onRelaxedQuery, ...options } = {}) {
  if (typeof query !== 'string' || !query.trim() || query.length > 2000) throw new Error('Invalid Exa query.');
  if (!Number.isInteger(numResults) || numResults < 1 || numResults > 10) throw new Error('Invalid Exa result limit.');
  const args = { query, numResults };
  if (objective !== undefined) {
    if (typeof objective !== 'string' || !objective.trim() || objective.length > 4096) throw new Error('Invalid Exa objective.');
    args.objective = objective;
  }
  const content = await callExa('web_search_exa', args, options);
  // The hosted service can return other pages after dropping a quoted name
  // or site restriction. These are zero hits for the actual query.
  if (content.some(text => /^\s*Note: No results matched [^\r\n]+in the query[.;]\s*these results come from a search with/iu.test(text))) {
    onRelaxedQuery?.();
    return [];
  }
  return content.flatMap(pagesFromText).slice(0, numResults);
}

function pageUrl(value) {
  const input = new URL(value);
  const url = instagramPostUrl(input) ?? input;
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) {
    throw new Error('Exa needs a public HTTP or HTTPS URL.');
  }
  url.hash = '';
  return url.href;
}

export async function fetchExaPage(url, options = {}) {
  const requested = pageUrl(url);
  const [page] = await callExa('web_fetch_exa', { urls: [requested], maxCharacters: 10000 }, options);
  // The hosted tool includes its own title, URL, and optional metadata before
  // the first blank line. Only the original page body can support a claim.
  const boundary = /\r?\n\r?\n/.exec(page ?? '');
  const header = boundary && page.slice(0, boundary.index);
  const returned = header && /^URL: (https?:\/\/\S+)[ \t]*\r?$/mi.exec(header)?.[1];
  if (!returned || pageUrl(returned) !== requested) throw new Error('Exa did not return the requested page.');
  const text = page.slice(boundary.index + boundary[0].length).trim();
  if (!text) throw new Error('Exa returned an empty page.');
  return text;
}
