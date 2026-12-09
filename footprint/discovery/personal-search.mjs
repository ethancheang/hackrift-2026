// Use each channel with both principal name orders. The extra complete orders
// and shortened leads for a middle name widen the search for original accounts.
const publicTopics = [
  ['Instagram', 'Instagram', 'Look for original public captions describing the named author’s hobbies, sport, creative work outside their job, or pastimes.'],
  ['Facebook', 'Facebook', 'Find original public posts or club reports attributing a hobby, sport, or volunteering activity to the named person.'],
  ['Personal interests', 'hobbies sport music crafts volunteering personal blog', 'Find signed accounts of personal interests or original results naming the participant.'],
  ['Video channels', 'YouTube OR TikTok', 'Find an original public video description, caption, or transcript where the named person discusses a pastime.'],
  ['Personal memories', 'personal blog throwback old photo memories', 'Find signed public reflections or captions by the named author. Use the written account.'],
];
const selfTopics = [
  ['Signed personal memories', '("my birthday" OR "my family" OR "family photo") personal post', 'Find the named author’s own signed words about their birthday or family photos. Exclude directories and information about relatives.'],
  ['Signed contact disclosures', '"email" personal blog about me', 'Find a personal page signed by the named author. Exclude directories, contact lists, and enrichment services.'],
];

export function personalSearchQueries(name, namePlan, selfSearch = false) {
  const full = namePlan?.full ?? [name];
  const topics = selfSearch ? [...publicTopics, ...selfTopics] : publicTopics;
  function query(searchedName, [label, terms, objective], leadOnly = false) {
    return { label, searchedName, leadOnly, query: '"' + searchedName + '" ' + terms, objective };
  }
  return [
    ...full.slice(0, 2).flatMap(form => topics.map(topic => query(form, topic))),
    ...full.slice(2).map(form => query(form, publicTopics[2])),
    ...(namePlan?.leads ?? []).flatMap(form => topics.map(topic => query(form, topic, true))),
  ];
}
