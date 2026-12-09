import { eligiblePublicPassage } from './discover.mjs';
import { publicSourceUrl } from './public-source.mjs';

const educationHost = /\.(?:edu(?:\.[a-z]{2})?|ac\.[a-z]{2})$/iu;
const educationPublisher = /\b(?:university|school|college|institute|academy)\b/iu;
const projectPath = /\/projects?\/([\p{L}\p{N}-]+)\/?$/u;
const labelledStudents = /^#{2,6}\s+(?:[\p{L}\d]{2,12} )?Student(?:\(s\)|s)?$/iu;
const sensitive = /\b(?:religio\w*|sexual\w*|medical|diagnos\w*|private|password|alleg\w*|rumou?r\w*)\b/iu;
const key = value => value.normalize('NFKC').toLowerCase().replace(/\s+/gu, ' ').trim();
const slug = value => key(value).replace(/[^\p{L}\p{N}\s-]/gu, '').replace(/[\s-]+/gu, '-');

// The project byline and the labelled student record must independently name
// the same person. Neither a participant list nor the project year alone can
// establish an education detail.
export function academicProjectCredits(text, name, sourceUrl) {
  if (typeof text !== 'string' || text.length > 16_000 || !name || !publicSourceUrl(sourceUrl)) return [];
  const url = new URL(sourceUrl);
  const leaf = projectPath.exec(url.pathname)?.[1];
  if (!educationHost.test(url.hostname) || !leaf) return [];
  const raw = text.trimStart().split('\n');
  const lines = raw.map((value, index) => ({ index, value: value.trim() })).filter(line => line.value);
  if (lines.length < 3) return [];
  const title = /^#\s+([\p{L}\p{N}][\p{L}\p{M}\p{N} &’'(),.:-]{1,89})$/u.exec(lines[1].value)?.[1];
  if (!title || slug(title) !== leaf.toLowerCase() || key(lines[2].value) !== key('Project by ' + name)) return [];
  const prefix = title + ' | ';
  const school = lines[0].value.startsWith(prefix) ? lines[0].value.slice(prefix.length) : '';
  if (!educationPublisher.test(school) || !/^[\p{L}\p{M}][\p{L}\p{M} &’'.-]{2,90}$/u.test(school)) return [];

  const credits = [];
  function add(category, predicate, line, organisation) {
    const passage = raw.slice(0, line.index + 1).join('\n').trimEnd();
    const claim = name + ' ' + predicate + '.';
    if (eligiblePublicPassage(passage, { maxLength: 1150 }) && eligiblePublicPassage(claim) && !sensitive.test(passage)) {
      credits.push({ category, claim, passage, ...(organisation && { organisation, past: true }) });
    }
  }
  add('project', 'is credited for the project ' + title, lines[2]);
  const sections = lines.map((line, index) => labelledStudents.test(line.value) ? index : -1).filter(index => index > 2);
  if (sections.length !== 1) return credits;
  const studentSection = lines.slice(sections[0] + 1);
  const nextHeading = studentSection.findIndex(line => /^#{1,6}\s/u.test(line.value));
  const records = nextHeading < 0 ? studentSection : studentSection.slice(0, nextHeading);
  if (records.filter(line => key(line.value) === key(name)).length !== 1) return credits;
  const [person, classLine, interests] = records;
  if (!person || key(person.value) !== key(name) || !classLine) return credits;
  const year = /^Class:\s*((?:19|20)\d{2})$/u.exec(classLine.value)?.[1];
  if (!year) return credits;
  add('school', 'was listed in the class of ' + year + ' at ' + school, classLine, school);
  const fields = /^Areas? of interest:\s*([\p{L}\p{M}][\p{L}\p{M}, &'’()-]{2,180})$/iu.exec(interests?.value ?? '')?.[1];
  if (fields) add('interest', 'is listed as interested in ' + fields, interests);
  return credits;
}
