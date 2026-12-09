export const programmes = {
  'lantern-programme': {
    title: 'Lantern Loop at the Harbour Showcase',
    credits: [
      ['project', 'Mira Vale built Lantern Loop for the Harbour Showcase.'],
      ['project', 'Mira Vale designed paper switches for Lantern Loop at the Harbour Showcase.'],
      ['project', 'Mira Vale demonstrated a light-up map for Lantern Loop at the Harbour Showcase.'],
      ['interest', 'Mira Vale designed a hand-painted chess set for Lantern Loop at the Harbour Showcase as a hobby.'],
    ],
  },
  'atlas-programme': {
    title: 'Paper Atlas at the Harbour Showcase',
    credits: [['project', 'Mira Vale presented Paper Atlas at the Harbour Showcase.']],
  },
};

export function fictionalSource(slug) {
  if (!Object.hasOwn(programmes, slug)) return null;
  const { title, credits } = programmes[slug];
  return { title, passage: credits.map(([, claim]) => claim).join('\n') };
}
