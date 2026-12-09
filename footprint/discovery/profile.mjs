// Compare public LinkedIn member profiles across localised LinkedIn domains.
export function profileKey(value) {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || url.port ||
        !/^(?:[a-z0-9-]+\.)*linkedin\.com$/i.test(url.hostname) ||
        !/^\/in\/[\w%-]+\/?$/i.test(url.pathname)) return null;
    return url.pathname.replace(/\/$/, '').toLowerCase();
  } catch {
    return null;
  }
}

export function linkedInActivityId(value) {
  const url = URL.parse(value);
  if (!url || url.protocol !== 'https:' || url.username || url.password || url.port ||
      !/^(?:[a-z0-9-]+\.)*linkedin\.com$/iu.test(url.hostname)) return null;
  return /^\/posts\/[^/]+-activity-(\d+)-[\w-]+\/?$/u.exec(url.pathname)?.[1] ??
    /^\/feed\/update\/urn:li:activity:(\d+)\/?$/u.exec(url.pathname)?.[1] ?? null;
}

export function validDiscoveryProfile(value, identityMode) {
  if (identityMode === 'name-only') return value == null || value === '';
  return identityMode === 'profile' && Boolean(profileKey(value));
}
