// Retain shareable original pages only. Private link parameters are unnecessary
// for source attribution and must never enter the local evidence history.
export function publicSourceUrl(value) {
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase();
    if (url.protocol !== 'https:' || url.username || url.password || !host.includes('.') ||
        /^(?:\d+\.){3}\d+$/.test(host) || host.startsWith('[') || /\.(?:local|localhost|internal)\.?$/.test(host)) return false;
    const contact = /[\w.+%-]+@[\w.-]+\.[a-z]{2,}/i;
    if (contact.test(decodeURIComponent(url.pathname + url.search + url.hash))) return false;
    for (const key of url.searchParams.keys()) {
      if (/(?:token|secret|signature|credential|password|passcode|phone|mobile|email|address|api[_-]?key|^sig$|^auth$|^code$)/i.test(key)) return false;
    }
    return !/(?:token|signature|password|access_token)=/i.test(url.hash);
  } catch { return false; }
}
