import assert from 'node:assert/strict';
import test from 'node:test';
import { spokenCampusLine } from './spoken-line.js';

test('search notes are spoken exactly, including lines that do not start with Eh', () => {
  const notes = [
    'Eh, live search isn’t configured.',
    'Eh, I found fewer than three things I could trace to a source.',
    'Eh, the search was incomplete. I left what I found in your receipt.',
    'Eh, that’s everything I managed to find on this walk.',
    'Your receipt shows the pages I could check.',
    'You can open your receipt whenever you’re done walking, okay?',
  ];
  for (const line of notes) assert.equal(spokenCampusLine(line, { note: true }), line);
});

test('findings and questions gain Eh with a comma, and only ordinary opening words are lower-cased', () => {
  assert.equal(spokenCampusLine('Eh Mira, you study at SIT ah?'), 'Eh Mira, you study at SIT ah?');
  assert.equal(spokenCampusLine('Eh, that’s everything I managed to find.'), 'Eh, that’s everything I managed to find.');
  assert.equal(spokenCampusLine('Your receipt shows the pages I could check.'), 'Eh, your receipt shows the pages I could check.');
  assert.equal(spokenCampusLine('You can open your receipt whenever you’re done walking, okay?'),
    'Eh, you can open your receipt whenever you’re done walking, okay?');
  assert.equal(spokenCampusLine('I left a note in the receipt.'), 'Eh, i left a note in the receipt.');
  assert.equal(spokenCampusLine('The page lists a public project.'), 'Eh, the page lists a public project.');
  assert.equal(spokenCampusLine('Mira, you worked on Lantern Loop ah?'), 'Eh, Mira, you worked on Lantern Loop ah?');
  assert.equal(spokenCampusLine('Harbour Studio published the map.'), 'Eh, Harbour Studio published the map.');
});
