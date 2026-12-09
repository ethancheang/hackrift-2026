import { claimId } from './discover.mjs';
import { profileKey } from './profile.mjs';
import { publicSourceUrl } from './public-source.mjs';

const email = /\b(?:my (?:personal )?e-?mail(?: address)? (?:is|was)|e-?mail me at)\s+([\w.+%-]+@[\w.-]+\.[a-z]{2,})/i;
const phone = /\b(?:my (?:personal )?(?:mobile|phone|telephone)(?: number)? (?:is|was)|call me (?:at|on))\s+(\+?\d(?:[\d() .-]*\d){7,14})(?![\d-])/i;

// Inspect a first-person contact line adjacent to an explicit author byline.
// Only the matched clauses, with their values already masked, can leave here.
export async function publicContactFinding(text, identity, url, clarify) {
  const expected = profileKey(identity.profileUrl);
  if (!expected || !publicSourceUrl(url)) return null;
  const lines = text.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
  for (let index = 0; index + 1 < lines.length; index++) {
    const byline = /^(?:#{1,6}\s+)?By\s+(.{1,450})$/i.exec(lines[index]);
    if (!byline) continue;
    const link = /^\[([^\]]+)\]\((https:\/\/[^\s)]+)\)$/.exec(byline[1]);
    const author = link?.[1] ?? byline[1];
    if (author.toLowerCase() !== identity.name.toLowerCase()) continue;
    if (link && profileKey(link[2]) !== expected) continue;
    const line = lines[index + 1];
    if (!/^(?:my |e-?mail me |call me )/i.test(line) || line.length > 450) continue;
    const pieces = [], kinds = [];
    for (const [pattern, label] of [[email, 'email address'], [phone, 'phone number']]) {
      const match = pattern.exec(line);
      if (match) {
        pieces.push(match[0].slice(0, -match[1].length) + '[' + label + ' hidden]');
        kinds.push(label);
      }
    }
    if (!pieces.length) continue;
    if (!link && await clarify?.('Did you write this public page, and does its first-person contact line refer to you?', url) !== 'yes') continue;
    const claim = 'A page authored by ' + author + ' publicly lists the author’s ' + kinds.join(' and ') + '.';
    return { id: claimId('self-disclosure', claim), claim, category: 'public_contact', sources: [{
      url, source: new URL(url).hostname, passage: 'By ' + author + '\n' + pieces.join(' […] '), attribution: link
        ? 'The author byline links to the confirmed profile. Contact values were masked locally.'
        : 'You confirmed authorship of the signed contact line. Contact values were masked locally.',
    }] };
  }
  return null;
}
