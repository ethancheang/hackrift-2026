export function rateLimitDelay(header, now, fallback) {
  if (/^\d+$/u.test(header ?? '')) return Number(header) * 1000;
  // Restrict date parsing to HTTP dates. Date.parse also accepts bare
  // numbers as dates, including invalid delay values such as "-1".
  if (/^(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)/iu.test(header ?? '')) {
    const expiry = Date.parse(header);
    if (Number.isFinite(expiry)) return Math.max(0, expiry - now());
  }
  return fallback;
}
