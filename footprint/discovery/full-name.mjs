const invalidPhrase = /[\u0000-\u001f\u007f-\u009f\u2028\u2029"]/u;

function namePhrase(value, label) {
  if (typeof value !== 'string' || value.length > 120 || !/\p{L}/u.test(value) || invalidPhrase.test(value)) {
    throw new TypeError('Enter a ' + label + ' of up to 120 characters without quotation marks or line breaks.');
  }
  return value.normalize('NFC').trim().replace(/\p{Zs}+/gu, ' ');
}

// Components stay whole, including compound family names and initials.
function nameParts(input, defaultName) {
  const { name, firstName, middleName, lastName, givenName, familyName } = input;
  const structured = [firstName, middleName, lastName].some(value => value !== undefined);
  const legacyParts = givenName !== undefined || familyName !== undefined;
  if (!structured && !legacyParts) {
    return { canonical: namePhrase(defaultName ?? name, 'name') };
  }
  if (structured && legacyParts) throw new TypeError('Use one set of name fields for this search.');
  const first = namePhrase(structured ? firstName : givenName, structured ? 'first name' : 'given name');
  const middle = middleName === undefined || middleName === '' ? '' : namePhrase(middleName, 'middle name');
  const rawLast = structured ? lastName : familyName;
  const last = rawLast === '' ? '' : namePhrase(rawLast, structured ? 'last name' : 'family name');
  const canonical = namePhrase([first, middle, last].filter(Boolean).join(' '), 'name');
  if (name !== undefined && namePhrase(name, 'name') !== canonical) {
    throw new TypeError('The full name must match the first, middle, and last name fields.');
  }
  return { canonical, first, middle, last, structured };
}

export function discoveryName(input, defaultName) {
  return nameParts(input, defaultName).canonical;
}

// A literal full name has no component boundaries. Use its first word only
// for NPC speech. The original full name still binds every search and credit.
export function discoveryFirstName(input, defaultName) {
  const { canonical, first } = nameParts(input, defaultName);
  return first ?? canonical.split(/\s/u, 1)[0];
}

export function discoverySearchNames(input) {
  const { canonical, first, middle, last, structured } = nameParts(input);
  const full = [canonical], leads = [];
  const seen = new Set([canonical.toLowerCase()]);
  function add(target, parts) {
    const phrase = parts.filter(Boolean).join(' ');
    const key = phrase.toLowerCase();
    if (phrase && !seen.has(key)) { seen.add(key); target.push(phrase); }
  }
  if (structured) {
    for (const parts of [[first, middle, last], [last, first, middle], [first, last, middle],
      [middle, first, last], [last, middle, first], [middle, last, first]]) add(full, parts);
    if (middle && last) {
      add(leads, [first, last]);
      add(leads, [last, first]);
    }
  }
  return { full, leads };
}

export function discoveryNameVariants(input) {
  return discoverySearchNames(input).full;
}

// Search providers may return partial matches even when given a quoted name.
// Only the visible words in the evidence count towards a quoted-phrase match.
export function visibleText(text) {
  return text.replace(/<!--[\s\S]*?-->|<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/giu, '\u0000')
    .replace(/<br\b[^<>]*>/giu, '\n')
    .replace(/<\/?(?:article|aside|blockquote|caption|dd|div|dt|figcaption|footer|h[1-6]|header|hr|li|main|nav|p|pre|section|td|th|tr)\b[^<>]*>/giu, '\n\n')
    .replace(/<\/?[a-z][^<>]*>/giu, '').replace(/\[([^\]\n]*)\]\(https?:\/\/[^\s)]+\)/giu, '$1')
    .replace(/(?:https?:\/\/|www\.)[^\s<>]+|[\w.+%-]+@[\w.-]+\.[a-z]{2,}/giu, '\u0000');
}

export function matchedFullName(text, name) {
  if (typeof text !== 'string' || typeof name !== 'string') return null;
  const phrase = name.normalize('NFC').trim().replace(/\s+/gu, ' ');
  if (!phrase) return null;
  const visible = visibleText(text).normalize('NFC').replace(/\r\n?/gu, '\n')
    .replace(/\n[^\S\n]*\n|\u2029/gu, '\u0000').replace(/\s+/gu, ' ');
  const escaped = phrase.replace(/[.*+?^$(){}|[\]\\]/gu, '\\$&');
  return new RegExp('(?<![\\p{L}\\p{M}\\p{N}\\p{Pc}])' + escaped + '(?![\\p{L}\\p{M}\\p{N}\\p{Pc}])', 'iu').exec(visible)?.[0] ?? null;
}

export function containsFullName(text, name) {
  return matchedFullName(text, name) !== null;
}

export function findingNamesSubject(finding, name) {
  return containsFullName(finding?.claim, name) && Array.isArray(finding.sources) && finding.sources.length > 0 &&
    finding.sources.every(source => containsFullName(source?.passage, name));
}
