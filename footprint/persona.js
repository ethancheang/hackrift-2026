// Fictional sample profile. The real version replaces this with findings from a
// public-web search of the consenting player; every item keeps its source.
// risk: 1 low, 2 medium, 3 high
export const FINDINGS = [
  {
    fact: 'Studies Computer Science (Year 2) at SIT',
    source: 'LinkedIn public profile', url: 'https://www.linkedin.com/in/sample-profile',
    risk: 1, line: n => `Eh ${n}! You Year 2 comp sci at SIT right? I think we same lectorial one leh.`,
    fix: 'In LinkedIn settings, set your public profile to show only your name and headline.'
  },
  {
    fact: 'Plays futsal on Thursday nights in Punggol',
    source: 'Instagram public post with location tag', url: 'https://www.instagram.com/sample.profile',
    risk: 2, line: n => `Oi ${n}! Thursday futsal at Punggol again ah? Last week you score two goal sia, power!`,
    fix: 'Make your Instagram account private and stop tagging locations you visit every week.'
  },
  {
    fact: 'Interned at a bank in the payments team',
    source: 'LinkedIn experience section', url: 'https://www.linkedin.com/in/sample-profile',
    risk: 1, line: n => `${n} ah, your internship at the bank how? Payments team very siong or not?`,
    fix: 'Scammers use employer details to impersonate HR or IT. Keep the team and manager names off public pages.'
  },
  {
    fact: 'Birthday is 14 March',
    source: 'Facebook public "About" section and birthday wishes', url: 'https://www.facebook.com/sample.profile',
    risk: 3, line: n => `Wah ${n}, fourteen March your birthday right? Coming soon already, got plan or not?`,
    fix: 'Hide your birth date on Facebook. Birthdays are used in security questions and to verify your identity.'
  },
  {
    fact: 'Lives near a specific block in Sengkang',
    source: 'Instagram story highlight showing a block number', url: 'https://www.instagram.com/sample.profile',
    risk: 3, line: n => `Eh ${n}, you stay Sengkang right? That block with the playground in your story, I know where one.`,
    fix: 'Delete posts where your block number, unit or street sign can be seen.'
  },
  {
    fact: 'Runs 5 km from home most mornings around 6:30',
    source: 'Strava public activities', url: 'https://www.strava.com/athletes/sample',
    risk: 3, line: n => `Morning ${n}! Still run from your house six thirty every day ah? Same route also, very steady leh.`,
    fix: 'Turn on Strava privacy zones and make activities visible to followers only.'
  }
];

export const RISK = { 1: { label: 'Low', points: 8 }, 2: { label: 'Medium', points: 15 }, 3: { label: 'High', points: 22 } };
