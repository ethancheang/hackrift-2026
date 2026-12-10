const lowerable = new Set(['a', 'an', 'i', 'it', 'my', 'our', 'that', 'the', 'they', 'this', 'we', 'you', 'your']);

// Search notes are already the line a stranger should say. Findings and
// questions gain "Eh, ", and only an ordinary opening word is lower-cased.
export function spokenCampusLine(line, { note = false } = {}) {
  if (typeof line !== 'string' || note || /^Eh\b/iu.test(line)) return line;
  const word = /^\p{L}+/u.exec(line)?.[0];
  if (word && lowerable.has(word.toLowerCase())) return 'Eh, ' + line[0].toLowerCase() + line.slice(1);
  return 'Eh, ' + line;
}
