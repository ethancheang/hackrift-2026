const invalidPhrase = /[\u0000-\u001f\u007f-\u009f\u2028\u2029"]/u;

function namePhrase(value, label) {
  if (typeof value !== 'string' || value.length > 120 || !/\p{L}/u.test(value) || invalidPhrase.test(value)) {
    throw new TypeError('Enter a ' + label + ' of up to 120 characters without quotation marks or line breaks.');
  }
  return value.normalize('NFC').trim().replace(/\p{Zs}+/gu, ' ');
}

// Keep the quoted query, the original-page name match, and NPC dialogue on
// one spelling. A legacy full name cannot supply a missing structured part.
export function discoveryName({ name, givenName, familyName, nameOrder }, defaultName) {
  if (givenName === undefined && familyName === undefined && nameOrder === undefined) {
    return namePhrase(defaultName ?? name, 'name');
  }
  const given = namePhrase(givenName, 'given name');
  const family = familyName === '' ? '' : namePhrase(familyName, 'family name');
  if (nameOrder !== undefined && !['given-first', 'family-first'].includes(nameOrder)) {
    throw new TypeError('Choose given-first or family-first for the name order.');
  }
  const parts = nameOrder === 'family-first' ? [family, given] : [given, family];
  const phrase = namePhrase(parts.filter(Boolean).join(' '), 'name');
  if (name !== undefined && namePhrase(name, 'name') !== phrase) {
    throw new TypeError('The full name must match the given and family names in the selected order.');
  }
  return phrase;
}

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
