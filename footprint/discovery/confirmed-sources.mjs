import { publicSourceUrl } from './public-source.mjs';
import { urlKey } from './provider.mjs';

function originalKey(url) {
  return publicSourceUrl(url) ? urlKey(url) + new URL(url).hash : null;
}

function validateSourceUrls(urls, message) {
  if (!Array.isArray(urls) || urls.length > 3 || urls.some(url => typeof url !== 'string' || !originalKey(url))) {
    throw new TypeError(message);
  }
  return [...new Set(urls.map(originalKey))];
}

export function validateConfirmedSourceUrls(urls = []) {
  return validateSourceUrls(urls, 'Supply up to three public HTTPS source URLs that you recognise as yours.');
}

export function validateReferenceSourceUrls(urls = []) {
  return validateSourceUrls(urls, 'Supply up to three public HTTPS original links as reviewer references.');
}

export function isConfirmedSource(url, urls = []) {
  const key = originalKey(url);
  return Boolean(key) && urls.some(confirmed => originalKey(confirmed) === key);
}

export function confirmedCandidateSources(groups, urls = []) {
  const confirmed = new Map();
  for (const url of urls) {
    const owners = groups.filter(group => group.rows.some(row => row.sources.some(source => isConfirmedSource(source.url, [url]))));
    if (owners.length !== 1) continue;
    const group = owners[0];
    if (!confirmed.has(group)) confirmed.set(group, []);
    confirmed.get(group).push(url);
  }
  return confirmed;
}

export function confirmedCandidateGroups(groups, urls) {
  return new Set(confirmedCandidateSources(groups, urls).keys());
}
