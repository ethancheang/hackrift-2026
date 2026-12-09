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

const seasonHeading = /^(?:#{1,6}\s+)?Season[’']s bests \(((?:19|20)\d{2})\)$/iu;
const performanceHeading = /^\|\s*discipline\s*\|\s*performance\s*\|\s*top list\s*\|$/iu;

function profileHeader(text, name, url) {
  if (!athleticsProfileUrl(url) || typeof text !== 'string') return null;
  const lines = text.split(/\r?\n/u);
  for (const [index, line] of lines.entries()) {
    const byline = line.trim().replace(/^#{1,6}\s+/u, '');
    if (matchedFullName(byline, name) !== byline) continue;
    let next = index + 1;
    while (next < lines.length && !lines[next].trim()) next++;
    const events = lines[next]?.trim();
    if (!events || !/^(?:\d{2,5}(?:m|km)(?: hurdles)?)(?:[, ]+\d{2,5}(?:m|km)(?: hurdles)?){0,11}$/iu.test(events)) continue;
    return { byline, lines, index, next, events };
  }
  return null;
}

function credit(url, byline, passage, claim) {
  return { id: claimId('athletics', url + ' ' + claim), claim, category: 'community',
    sources: [{ url, source: new URL(url).hostname, passage, matchedName: byline }] };
}

function eventCredit({ byline, lines, index, next, events }, url) {
  const passage = lines.slice(index, next + 1).join('\n').trim();
  return credit(url, byline, passage, byline + ' is listed for ' + events + ' by World Athletics.');
}

// Only the byline and its immediately following discipline list are needed.
export function athleticsCredit(text, name, url) {
  const header = profileHeader(text, name, url);
  return header ? eventCredit(header, url) : null;
}

// Recheck the short original excerpt before using it as an attributed result.
export function athleticsPerformanceCredit(text, name, url) {
  if (!athleticsProfileUrl(url) || typeof text !== 'string') return null;
  const lines = text.trim().split(/\r?\n/u);
  if (lines.length !== 3) return null;
  const byline = lines[0].trim().replace(/^#{1,6}\s+/u, '');
  const season = seasonHeading.exec(lines[1].trim())?.[1];
  const cells = /^\|\s*([^|]+)\s*\|\s*([^|]+)\s*\|\s*\|$/u.exec(lines[2].trim());
  if (!season || !cells || matchedFullName(byline, name) !== byline) return null;
  const discipline = /^([1-9]\d{1,4}) (Metres|Kilometres)( Hurdles)?$/iu.exec(cells[1].trim());
  const mark = cells[2].trim();
  const seconds = /^([1-5]?\d)\.\d{2}$/u.test(mark) && Number(mark) > 0;
  if (!discipline || !seconds) return null;
  const event = discipline[1] + (/^k/iu.test(discipline[2]) ? 'km' : 'm') + (discipline[3] ? ' hurdles' : '');
  const claim = byline + "'s " + season + ' season best for the ' + event + ' was ' + mark + ' seconds.';
  return { ...credit(url, byline, lines.join('\n'), claim), performance: { season, event, mark } };
}

export function athleticsCredits(text, name, url) {
  const header = profileHeader(text, name, url);
  if (!header) return [];
  const { lines, index, next } = header;
  const results = [eventCredit(header, url)];
  const covered = new Set();
  // Take at most two different individual disciplines from named season tables.
  for (let i = next + 1; i < lines.length && covered.size < 2; i++) {
    if (!seasonHeading.test(lines[i].trim())) continue;
    let row = i + 1;
    while (row < lines.length && !lines[row].trim()) row++;
    if (!performanceHeading.test(lines[row]?.trim() ?? '')) continue;
    for (row++; row < lines.length && covered.size < 2 && lines[row].trim().startsWith('|'); row++) {
      const excerpt = [lines[index].trim(), lines[i].trim(), lines[row].trim()].join('\n');
      const finding = athleticsPerformanceCredit(excerpt, name, url);
      if (!finding || covered.has(finding.performance.event)) continue;
      covered.add(finding.performance.event);
      results.push(finding);
    }
  }
  return results;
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
