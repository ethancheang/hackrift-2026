import { claimId } from './discover.mjs';
import { matchedFullName } from './full-name.mjs';
import { publicSourceUrl } from './public-source.mjs';
import { profileKey } from './profile.mjs';

export function athleticsProfileUrl(value) {
  if (!publicSourceUrl(value)) return null;
  const url = new URL(value);
  return !url.port && /^(?:www\.)?worldathletics\.org$/iu.test(url.hostname) && /^\/athletes\/[^/]+\/[^/]+-\d+\/?$/iu.test(url.pathname)
    ? 'https://worldathletics.org' + url.pathname.replace(/\/$/u, '') : null;
}

// Only the byline and its immediately following discipline list are needed.
export function athleticsCredit(text, name, url) {
  if (!athleticsProfileUrl(url) || typeof text !== 'string') return null;
  const lines = text.split(/\r?\n/u);
  for (const [index, line] of lines.entries()) {
    const byline = line.trim().replace(/^#{1,6}\s+/u, '');
    if (matchedFullName(byline, name) !== byline) continue;
    let next = index + 1;
    while (next < lines.length && !lines[next].trim()) next++;
    const events = lines[next]?.trim();
    if (!events || !/^(?:\d{2,5}(?:m|km)(?: hurdles)?)(?:[, ]+\d{2,5}(?:m|km)(?: hurdles)?){0,11}$/iu.test(events)) continue;
    const passage = lines.slice(index, next + 1).join('\n').trim();
    const claim = byline + ' is listed for ' + events + ' by World Athletics.';
    return { id: claimId('athletics', url + ' ' + claim), claim, category: 'community',
      sources: [{ url, source: new URL(url).hostname, passage, matchedName: byline }] };
  }
  return null;
}

// A member headline is a clue only when the complete byline owns the role.
export function athleteBioCredit(text, name, url) {
  if (!profileKey(url) || !publicSourceUrl(url) || typeof text !== 'string') return null;
  const lines = text.trim().split(/\r?\n/u);
  const first = lines[0].replace(/^#{1,6}\s+/u, '').trim();
  const byline = matchedFullName(first, name);
  if (!byline || !first.startsWith(byline)) return null;
  const standalone = first === byline;
  const line = standalone ? lines.slice(1).find(line => line.trim())?.trim() : first.slice(byline.length);
  const words = line?.replace(/^\s*(?:[-|,\p{Pd}]\s*|is (?:an? )?)/iu, '').replace(/\s*\|\s*LinkedIn$/iu, '').trim();
  const role = /^(track(?: (?:and|&) field)? athlete|track runner|sprinter|distance runner)[.!]?$/iu.exec(words ?? '')?.[1];
  if (!role) return null;
  const passage = standalone ? byline + '\n' + line : first;
  const claim = byline + ' is listed as a ' + role.toLowerCase() + '.';
  return { id: claimId('athlete-bio', url + ' ' + claim), claim, category: 'community',
    sources: [{ url, source: new URL(url).hostname, passage, matchedName: byline }] };
}
