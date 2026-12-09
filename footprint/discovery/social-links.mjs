import { matchedFullName, visibleText } from './full-name.mjs';
import { instagramPostUrl, isPeopleDirectory, publicSourceUrl } from './public-source.mjs';
import { hasSeparateProfiles, publicMemberUrl } from './review-passage.mjs';

const markdownLink = /\[([^\]\n]+)\]\((https:\/\/[^\s)]+)\)/gu;
const channel = /^(?:Instagram|Facebook|YouTube|TikTok)(?: (?:account|profile|channel|post|reel|video))?$/iu;
const sectionEnd = /^(?:#{1,6}\s+|(?:comments?|related (?:posts|accounts)|tagged people|people tagged|suggested accounts|other contributors|more from)\b)/iu;
const plain = value => value.normalize('NFC').trim().replace(/\s+/gu, ' ').toLowerCase();

export function socialTarget(raw) {
  if (!publicSourceUrl(raw)) return null;
  const url = new URL(raw), host = url.hostname.replace(/^www\./u, '');
  if (!['instagram.com', 'facebook.com', 'youtube.com', 'tiktok.com'].includes(host) || url.port) return null;
  const post = instagramPostUrl(url);
  if (post) {
    if ([...post.searchParams.keys()].some(key => key !== 'img_index')) return null;
    post.hash = '';
    return post.href;
  }
  return publicMemberUrl(url.href);
}

// A named byline beside a link, an explicit possessive label, or an
// author's own social link in the introduction can establish ownership.
// A site footer, tag, handle resemblance, or link to a friend cannot.
export function ownedSocialLinks(text, proofs, names = [], url) {
  if (proofs.some(proof => proof.state === 'conflicting')) return [];
  text = text.replace(/<!--[\s\S]*?-->|<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/giu, '\n');
  const lines = text.split(/\r?\n/u).map(line => line.trim()).filter(Boolean);
  const owners = proofs.filter(item => item.singleSubject && item.state === 'supported');
  if (!owners.length && publicSourceUrl(url) && !isPeopleDirectory(url)) {
    const clean = line => visibleText(line).trim().replace(/^#{1,6}\s+|\*\*/gu, '').trim();
    const header = clean(lines[0] ?? '').replace(/^By\s+/iu, '').split(/\s+[-|·]\s+/u)[0];
    const signed = lines.slice(0, 2).map(clean).find(line => /^By\s+/iu.test(line))?.slice(3).trim();
    // A different author may be writing about someone with the searched name.
    const matches = names.filter(name => plain(signed ?? header) === plain(name) && !hasSeparateProfiles(text, { name }));
    if (matches.length === 1) owners.push({ url, matchedName: matches[0] });
  }
  const found = new Map();
  for (const owner of owners) {
    const name = owner.matchedName;
    for (const [index, line] of lines.entries()) {
      if (index && (index > 7 || (sectionEnd.test(line) && !/^#{1,6}\s+Social(?: media| links)?$/iu.test(line)) ||
          /^By\s+/iu.test(line) && !matchedFullName(line, name))) break;
      const sameStatement = owner.passage && plain(visibleText(line)).replace(/^#+\s*/u, '').startsWith(plain(owner.passage));
      for (const link of line.matchAll(markdownLink)) {
        const targetUrl = socialTarget(link[2]);
        if (!targetUrl) continue;
        const label = link[1], prefix = line.slice(0, link.index).trim().replace(/^[-*]\s+/u, '');
        const labelledChannel = /\b(Instagram|Facebook|YouTube|TikTok)\b/iu.exec(prefix + ' ' + label)?.[1];
        if (labelledChannel && !new URL(targetUrl).hostname.endsWith(labelledChannel.toLowerCase() + '.com')) continue;
        const subjectLabel = label.replace(/^my\s+/iu, '');
        const named = plain(label) === plain(name) && (sameStatement && !prefix || channel.test(prefix.replace(/:$/u, '')) && prefix.endsWith(':'));
        const ownLabel = plain(label).startsWith(plain(name) + "'s ") || plain(label).startsWith(plain(name) + '’s ');
        const explicit = ownLabel && channel.test(label.slice(name.length + 3)) && !prefix ||
          (plain(prefix) === plain(name) + "'s" || plain(prefix) === plain(name) + '’s') && channel.test(label);
        const author = !prefix && /^my\s+/iu.test(label) && channel.test(subjectLabel) ||
          /^(?:my|find me on|follow me on|my account on)$/iu.test(prefix) && channel.test(label) ||
          /^my (?:instagram|facebook|youtube|tiktok)(?: (?:account|profile|channel|post|reel|video))?\s*[:|]$/iu.test(prefix) &&
          (plain(label) === plain(name) || channel.test(label) || /^@[\w.-]+$/u.test(label));
        if (!named && !explicit && !author) continue;
        // Only the ownership words are needed, even if the line contains other details.
        const linkPassage = [prefix, label].filter(Boolean).join(' ');
        found.set(targetUrl, { sourceUrl: owner.url, targetUrl, matchedName: name, linkPassage });
      }
    }
  }
  return [...found.values()];
}

export function socialOriginalStatus(text, name, url) {
  const lines = text.split(/\r?\n/u).map(line => visibleText(line).trim().replace(/^#{1,6}\s+|\*\*/gu, '')).filter(Boolean);
  if (lines.slice(0, 5).some(line => /^(?:log in to (?:see|view|continue)|sorry,? this page (?:isn['’]t|is not) available|this (?:account|profile) is private)\b/iu.test(line))) return 'unavailable';
  if (lines.slice(0, 4).some(line => /^By\s+/iu.test(line) && plain(line.slice(3)) !== plain(name))) return 'unresolved';
  const account = publicMemberUrl(url);
  for (const [index, line] of lines.slice(0, 4).entries()) {
    if (/^(?:comments?|tags?|people tagged|tagged people|other profiles|suggested accounts|posted by someone else)\b/iu.test(line)) break;
    const byline = line.replace(/^by\s+/iu, '');
    const matched = matchedFullName(byline, name);
    if (matched && plain(byline).startsWith(plain(matched))) {
      const suffix = byline.slice(matched.length).trim();
      if (!index && instagramPostUrl(new URL(url)) && /^(?:\(@[\w.]+\)\s+)?on Instagram:\s*["“]\S/iu.test(suffix)) return 'matched';
      const platform = /[|·•]\s*(Instagram|Facebook|YouTube|TikTok)$/iu.exec(suffix)?.[1];
      if (platform && !new URL(url).hostname.endsWith(platform.toLowerCase() + '.com')) continue;
      const handle = /^(?:\(@[\w.]+\))?(?:\s*[|·•]\s*(?:Instagram|Facebook|YouTube|TikTok))?$/iu.test(suffix);
      const signed = byline !== line || Boolean(account) || /^\(@[\w.]+\)/u.test(suffix);
      if (handle && signed && (!index || byline !== line || /^(?:Instagram|Facebook|YouTube|TikTok)$/iu.test(lines[index - 1]))) return 'matched';
    }
  }
  if (/\b(?:log in to (?:see|view|continue|instagram)|page (?:isn['’]t|is not) available)\b/iu.test(lines.join(' '))) return 'unavailable';
  return 'unresolved';
}

export function socialOriginalBody(text) {
  return text.split(/^\s*(?:#{1,6}\s*)?(?:comments?|view (?:all )?(?:\d+ )?comments?|related (?:posts|accounts)|suggested accounts|more posts from|people you may know)\s*[:(\d)]*\s*$/imu, 1)[0];
}
