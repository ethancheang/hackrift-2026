// Prepared fictional profile. All links and evidence below are illustrative.
const first = name => String(name ?? '').trim().split(/\s+/)[0] || 'friend';
export const FINDINGS = [
  {
    id: 'home-block', category: 'home_area', fact: 'Lives near Block 123 in Sengkang (fictional)',
    source: 'Instagram story highlight showing a block number', url: 'https://www.instagram.com/sample-profile/',
    sourceUrl: 'https://www.instagram.com/sample-profile/',
    evidence: 'Home again · Block 123, Sengkang · playground downstairs',
    harm: 9, confidence: 0.9,
    why: 'A visible block number narrows down where someone can find you at home.',
    fix: 'Remove or crop the block number from public highlights and limit who can see home photos.',
    line: n => `Eh ${first(n)}, you stay near Block 123 in Sengkang ah? Saw the playground in your story.`
  },
  {
    id: 'run-routine', category: 'routine', fact: 'Runs 5 km from home most mornings around 6:30',
    source: 'Strava public activities', url: 'https://www.strava.com/athletes/sample-profile',
    sourceUrl: 'https://www.strava.com/athletes/sample-profile',
    evidence: 'Morning Run · 5.02 km · 6:31 AM · Sengkang',
    harm: 8, confidence: 0.6,
    why: 'Repeated routes and start times can reveal where you will be and where you live.',
    fix: 'Hide the start and end of your routes and make activities followers-only in Strava.',
    clarify: n => `Eh ${first(n)}, you the one who runs along Punggol Waterway in the morning or not?`,
    line: n => `Morning ${first(n)}! You run five km from home around six thirty most mornings ah?`
  },
  {
    id: 'birthday', category: 'dob', fact: 'Birthday is 14 March',
    source: 'Facebook public About section and birthday wishes', url: 'https://www.facebook.com/sample-profile',
    sourceUrl: 'https://www.facebook.com/sample-profile',
    evidence: 'Birthday: 14 March · Happy birthday! Hope you enjoy today.',
    harm: 7, confidence: 0.95,
    why: 'A birthday adds a personal detail that can make impersonation more convincing.',
    fix: 'Hide your birthday in About and review the audience for birthday posts on your profile.',
    line: n => `${first(n)}, fourteen March your birthday right? Got any plans or not?`
  },
  {
    id: 'bank-internship', category: 'employer', fact: "Interned in a bank's payments team",
    source: 'LinkedIn experience', url: 'https://www.linkedin.com/in/sample-profile',
    sourceUrl: 'https://www.linkedin.com/in/sample-profile',
    evidence: 'Payments Team Intern · Sample Bank · Summer internship',
    harm: 5, confidence: 0.95,
    why: 'Scammers can use your team details to impersonate HR or IT with a believable request.',
    fix: 'Keep the role public if useful, but remove internal team details and verify HR or IT requests separately.',
    line: n => `${first(n)} ah, how was your internship in the bank payments team? Busy or not?`
  },
  {
    id: 'futsal', category: 'routine', fact: 'Plays futsal Thursday nights in Punggol',
    source: 'Instagram post with location tag', url: 'https://www.instagram.com/p/sample-profile/',
    sourceUrl: 'https://www.instagram.com/p/sample-profile/',
    evidence: 'Thursday night futsal again! · Location: Punggol',
    harm: 4, confidence: 0.9,
    why: 'A regular activity and location give strangers a recurring place to look for you.',
    fix: 'Remove recurring location tags or share these posts with close friends.',
    line: n => `Eh ${first(n)}, Thursday night futsal at Punggol again ah? You all play every week?`
  },
  {
    id: 'studies', category: 'course', fact: 'Studies Year 2 Computer Science at SIT',
    source: 'LinkedIn public profile', url: 'https://www.linkedin.com/in/sample-profile',
    sourceUrl: 'https://www.linkedin.com/in/sample-profile',
    evidence: 'Singapore Institute of Technology · Computer Science · Year 2',
    harm: 2, confidence: 0.95,
    why: 'Course details offer broad context, with less precision than a home location or routine.',
    fix: 'Review your public profile visibility and choose whether to show your course and year.',
    line: n => `Eh ${first(n)}, you Year 2 comp sci at SIT right? How is the course so far?`
  }
];
