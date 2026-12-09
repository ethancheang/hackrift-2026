import test from 'node:test';
import assert from 'node:assert/strict';
import { academicProjectCredits } from './academic-project-credit.mjs';

const url = 'https://education.example.edu/students/projects/lantern-loop';
const name = 'Mira Vale';
const head = 'Lantern Loop | Harbour Graduate School of Education\n\n# Lantern Loop\n\nProject by Mira Vale';
const middle = '\n\nProject year 2025\n\nProject description.\n\n## LDT Student(s)\n\n';
const student = 'Mira Vale\n\nClass: 2025\n\nAreas of interest: Design, Storytelling, and Education';
const page = head + middle + student;

test('an academic project page credits the named work and preserves distinct student details', () => {
  const credits = academicProjectCredits(page + '\n\nStudent contact details.', name, url);
  assert.deepEqual(credits.map(({ category, claim }) => [category, claim]), [
    ['project', 'Mira Vale is credited for the project Lantern Loop.'],
    ['school', 'Mira Vale was listed in the class of 2025 at Harbour Graduate School of Education.'],
    ['interest', 'Mira Vale is listed as interested in Design, Storytelling, and Education.'],
  ]);
  assert.equal(credits[0].passage, head);
  assert.equal(credits[2].passage, page);
  for (const credit of credits) {
    assert.ok(academicProjectCredits(credit.passage, name, url).some(row => row.claim === credit.claim));
  }
});

test('student details require an adjacent named record, and the project needs an exact byline', () => {
  const neighbour = head + middle + 'Alex Vale\n\n' + student;
  assert.deepEqual(academicProjectCredits(neighbour, name, url).map(row => row.category), ['project']);
  assert.deepEqual(academicProjectCredits(page.replace('Project by Mira Vale', 'Project by Mira Vale and Alex Hale'), name, url), []);
  assert.deepEqual(academicProjectCredits(page.replace('Project by Mira Vale', 'Project about Mira Vale'), name, url), []);
  assert.deepEqual(academicProjectCredits(page.replace('Class: 2025', '## Other students\n\nClass: 2025'), name, url).map(row => row.category), ['project']);
  assert.deepEqual(academicProjectCredits(page + '\n\n' + name + '\n\nClass: 2024', name, url).map(row => row.category), ['project']);
  assert.deepEqual(academicProjectCredits(page, name, url.replace('.edu/', '.com/')), []);
  assert.deepEqual(academicProjectCredits(page, name, url.replace('/lantern-loop', '/other-project')), []);
});
