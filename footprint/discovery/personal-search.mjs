// Keep each query broad. The objective guides retrieval, and the original
// still needs an attributable byline or credit.
const channels = [
  ['LinkedIn', 'Find the named member’s profile and signed posts.', ['linkedin.com']],
  ['Instagram', 'Find original public posts with an attributable byline.', ['instagram.com']],
  ['Facebook', 'Find public posts or pages that name the author or participant.', ['facebook.com']],
  ['YouTube', 'Find original videos, descriptions, or transcripts naming the person.', ['youtube.com', 'youtu.be']],
  ['TikTok', 'Find original public videos or captions that identify their author.', ['tiktok.com']],
  ['blog', 'Find signed personal writing or interviews.'],
  ['', 'Find original public profiles, writing, and records that name the person.'],
];

export function personalSearchQueries(name, namePlan) {
  const full = namePlan?.full ?? [name];
  function query(searchedName, [channel, objective, includeDomains], leadOnly = false) {
    return { label: channel || 'General web', searchedName, leadOnly,
      query: ['"' + searchedName + '"', channel].filter(Boolean).join(' '), objective,
      ...(includeDomains && { includeDomains }) };
  }
  return [
    ...full.slice(0, 2).flatMap(form => channels.map(channel => query(form, channel))),
    ...full.slice(2).map(form => query(form, channels.at(-1))),
    ...(namePlan?.leads ?? []).flatMap(form => channels.map(channel => query(form, channel, true))),
  ];
}
