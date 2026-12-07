// Fictional sample profile. The real version replaces this with findings from a
// public-web search of the consenting player; every item keeps its source.
// risk: 1 low, 2 medium, 3 high
export const FINDINGS = [
  {
    fact: 'Studies Computer Science (Year 2) at SIT',
    source: 'LinkedIn public profile', url: 'https://www.linkedin.com/in/sample-profile',
    risk: 1, line: n => `Eh ${n}! You're the Year 2 comp sci student at SIT, right? I think we were in the same lectorial.`,
    fix: 'In LinkedIn settings, set your public profile to show only your name and headline.'
  },
  {
    fact: 'Plays futsal on Thursday nights in Punggol',
    source: 'Instagram public post with location tag', url: 'https://www.instagram.com/sample.profile',
    risk: 2, line: n => `${n}! Thursday futsal in Punggol again this week? You scored twice last time.`,
    fix: 'Make your Instagram account private and stop tagging locations you visit every week.'
  },
  {
    fact: 'Interned at a bank in the payments team',
    source: 'LinkedIn experience section', url: 'https://www.linkedin.com/in/sample-profile',
    risk: 1, line: n => `How was the internship in the payments team, ${n}? The bank treat you well?`,
    fix: 'Scammers use employer details to impersonate HR or IT. Keep the team and manager names off public pages.'
  },
  {
    fact: 'Birthday is 14 March',
    source: 'Facebook public "About" section and birthday wishes', url: 'https://www.facebook.com/sample.profile',
    risk: 3, line: n => `Your birthday's coming up on 14 March, right ${n}? Any plans?`,
    fix: 'Hide your birth date on Facebook. Birthdays are used in security questions and to verify your identity.'
  },
  {
    fact: 'Lives near a specific block in Sengkang',
    source: 'Instagram story highlight showing a block number', url: 'https://www.instagram.com/sample.profile',
    risk: 3, line: n => `Hey ${n}, you stay near that block in Sengkang, right? The one with the playground in your story.`,
    fix: 'Delete posts where your block number, unit or street sign can be seen.'
  },
  {
    fact: 'Runs 5 km from home most mornings around 6:30',
    source: 'Strava public activities', url: 'https://www.strava.com/athletes/sample',
    risk: 3, line: n => `Morning ${n}! Still doing your 6:30 run from home? Same route every day, ah?`,
    fix: 'Turn on Strava privacy zones and make activities visible to followers only.'
  }
];

export const RISK = { 1: { label: 'Low', points: 8 }, 2: { label: 'Medium', points: 15 }, 3: { label: 'High', points: 22 } };
