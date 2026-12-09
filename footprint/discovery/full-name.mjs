// Search providers may return partial matches even when given a quoted name.
// Only the visible words in the evidence count towards a quoted-phrase match.
export function visibleText(text) {
  return text.replace(/<!--[\s\S]*?-->|<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/giu, '\u0000')
    .replace(/<\/?[a-z][^<>]*>/giu, '').replace(/\[([^\]\n]*)\]\(https?:\/\/[^\s)]+\)/giu, '$1')
    .replace(/(?:https?:\/\/|www\.)[^\s<>]+|[\w.+%-]+@[\w.-]+\.[a-z]{2,}/giu, '\u0000');
}

export function containsFullName(text, name) {
  if (typeof text !== 'string' || typeof name !== 'string') return false;
  const phrase = name.normalize('NFC').trim().replace(/\s+/gu, ' ');
  if (!phrase) return false;
  const visible = visibleText(text).normalize('NFC').replace(/\s+/gu, ' ');
  const escaped = phrase.replace(/[.*+?^$(){}|[\]\\]/gu, '\\$&');
  return new RegExp('(?<![\\p{L}\\p{M}\\p{N}\\p{Pc}])' + escaped + '(?![\\p{L}\\p{M}\\p{N}\\p{Pc}])', 'iu').test(visible);
}

export function findingNamesSubject(finding, name) {
  return containsFullName(finding?.claim, name) && Array.isArray(finding.sources) && finding.sources.length > 0 &&
    finding.sources.every(source => containsFullName(source?.passage, name));
}
