// Retain shareable original pages only. Private link parameters are unnecessary
// for source attribution and must never enter the local evidence history.
const privateKey = /token|secret|signature|credential|password|passcode|phone|mobile|email|address|api[_-]?key|^(?:sig|auth|code|tel|sms|dob|birthdate|postcode)$/i;

// An Instagram shortcode is case-sensitive. Sharing the same post via the
// app can change the host and add tracking without changing its contents.
export function instagramPostUrl(url) {
  if (url.protocol !== 'https:' || url.port || url.username || url.password ||
      !['instagram.com', 'www.instagram.com'].includes(url.hostname)) return null;
  const post = /^\/(p|reel)\/([A-Za-z0-9_-]+)\/?$/u.exec(url.pathname);
  if (!post) return null;
  const canonical = new URL(url);
  canonical.hostname = 'www.instagram.com';
  canonical.pathname = '/' + post[1] + '/' + post[2] + '/';
  for (const key of [...canonical.searchParams.keys()]) {
    if (key.startsWith('utm_') || key === 'igsh' || key === 'igshid') canonical.searchParams.delete(key);
  }
  return canonical;
}

export function isPeopleDirectory(url) {
  const host = new URL(url).hostname.toLowerCase().replace(/\.$/u, '');
  return /(?:^|\.)(?:aeroleads\.com|rocketreach\.co|signalhire\.com|contactout\.com|hunter\.io|apollo\.io|zoominfo\.com|leadiq\.com|lusha\.com|wiza\.co|spokeo\.com|whitepages\.com|truepeoplesearch\.com|fastpeoplesearch\.com|thatsthem\.com|peekyou\.com|idcrawl\.com|radaris\.com|beenverified\.com|clustrmaps\.com|contactinfo\.com)$/u.test(host);
}

export function publicSourceUrl(value) {
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase().replace(/\.$/u, '');
    if (url.protocol !== 'https:' || url.username || url.password || !host.includes('.') ||
        /^(?:\d+\.){3}\d+$/.test(host) || host.startsWith('[') || /\.(?:local|localhost|internal)\.?$/.test(host)) return false;
    const contact = /[\w.+%-]+@[\w.-]+\.[a-z]{2,}/i;
    const location = decodeURIComponent(url.pathname + url.search + url.hash);
    if (contact.test(location) ||
        /\b(?:tel(?:ephone)?|sms|whatsapp|mobile|phone|dob|birthdate|postcode|passcode)[=/:_-]|\+\d(?:[ ().-]*\d){6,}/iu.test(location)) return false;
    if ([...url.searchParams.keys()].some(key => privateKey.test(key))) return false;
    const fragment = decodeURIComponent(url.hash);
    return ![...fragment.matchAll(/[#?&;]([^#?&;=]+)=/gu)].some(match => privateKey.test(match[1]));
  } catch { return false; }
}
