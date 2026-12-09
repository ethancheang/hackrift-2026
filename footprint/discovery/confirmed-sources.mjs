import { publicSourceUrl } from './public-source.mjs';
import { urlKey } from './provider.mjs';

function originalKey(url) {
  return publicSourceUrl(url) ? urlKey(url) + new URL(url).hash : null;
}

export function validateConfirmedSourceUrls(urls = []) {
  if (!Array.isArray(urls) || urls.length > 3 || urls.some(url => typeof url !== 'string' || !originalKey(url))) {
    throw new TypeError('Supply up to three public HTTPS source URLs that you recognise as yours.');
  }
  return [...new Set(urls.map(originalKey))];
}

export function isConfirmedSource(url, urls = []) {
  const key = originalKey(url);
  return Boolean(key) && urls.some(confirmed => originalKey(confirmed) === key);
}

export function confirmedCandidateGroups(groups, urls = []) {
  const confirmed = new Set();
  for (const url of urls) {
    const owners = groups.filter(group => group.rows.some(row => row.sources.some(source => isConfirmedSource(source.url, [url]))));
    if (owners.length === 1) confirmed.add(owners[0]);
  }
  return confirmed;
}
