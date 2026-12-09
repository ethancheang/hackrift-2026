import { conflictingProfile, creditsFor } from './attribution.mjs';
import { eligiblePublicPassage } from './discover.mjs';
import { containsFullName } from './full-name.mjs';
import { profileKey } from './profile.mjs';
import { isPeopleDirectory, publicSourceUrl } from './public-source.mjs';
import { athleticsProfileUrl } from './athletics-credit.mjs';
import { academicProjectCredits } from './academic-project-credit.mjs';
import { speakerCredits } from './speaker-credits.mjs';

export function structuredCardCredits(text, name, url) {
  return [...academicProjectCredits(text, name, url), ...speakerCredits(text, name, url)];
}

const privateMaterial = /\b(?:leaked|hacked|stolen) (?:private )?(?:messages?|recordings?|diar(?:y|ies)|footage|emails?|correspondence|documents?)\b/i;
const markdownLink = /\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/giu;
const boilerplate = /\b(?:search results? (?:for|about)|people (?:named|also search)|log in|sign in|forgot (?:your )?password|privacy policy|cookie settings)\b/i;
const tagList = /^(?:#{1,6}\s+)?(?:people tagged|tagged people|tagged accounts|tags?|tagged)(?:\s*[:|]|\s*$)/iu;
const sensitive = /\b(?:private|password|passcode|medical|health|medication|diagnos\w*|religio\w*|sexual\w*|accus\w*|alleg\w*|criminal|arrest\w*|gossip|rumou?r\w*)\b|(?:\bwww\.|<[^>]+>)/iu;

export function withholdOriginal(text, identity, title = '', allowSeparateProfiles = false) {
  return privateMaterial.test(title + '\n' + text) || (!allowSeparateProfiles && conflictingProfile(text, identity));
}

const gitHubSitePages = new Set(('about account apps blog collections contact customer-stories dashboard enterprise ' +
  'events explore features issues login logout marketplace new notifications organisations organizations orgs ' +
  'pricing pulls readme search security settings site sponsors team topics trending users').split(' '));

const socialSitePages = new Set(('about accounts ads api business challenge channels community developer developers ' +
  'directory direct events explore facebook friends fundraisers gaming groups hashtags help home jobs legal live ' +
  'login logout marketplace messages notifications pages people plugins policies posts privacy profile.php reels ' +
  'reel p share sharer.php settings stories support terms videos watch web').split(' '));

function socialAccount(url) {
  const host = url.hostname.toLowerCase().replace(/^www\./u, '');
  let handle;
  if (host === 'instagram.com' || host === 'facebook.com') {
    handle = /^\/([a-z0-9_][a-z0-9._]{1,29})\/?$/iu.exec(url.pathname)?.[1];
    if (!handle || socialSitePages.has(handle.toLowerCase()) || /^(?:\d+)$|\.(?:php|html?)$/iu.test(handle)) return null;
  } else if (host === 'youtube.com' || host === 'tiktok.com') {
    handle = /^\/(@[a-z0-9_][a-z0-9._-]{1,29})\/?$/iu.exec(url.pathname)?.[1];
    if (!handle) return null;
  } else return null;
  return 'https://' + host + '/' + handle.toLowerCase();
}

export function publicMemberUrl(value) {
  if (!publicSourceUrl(value)) return null;
  const athlete = athleticsProfileUrl(value);
  if (athlete) return athlete;
  const linkedIn = profileKey(value);
  if (linkedIn) return 'https://www.linkedin.com' + linkedIn;
  const url = new URL(value);
  if (url.port) return null;
  if (!['github.com', 'www.github.com'].includes(url.hostname)) return socialAccount(url);
  const login = /^\/([a-z0-9]+(?:-[a-z0-9]+)*)\/?$/iu.exec(url.pathname)?.[1].toLowerCase();
  return login && login.length <= 39 && !gitHubSitePages.has(login) ? 'https://github.com/' + login : null;
}

const labelKey = text => text.normalize('NFC').trim().replace(/\s+/gu, ' ').toLowerCase();

const biographyHeading = /^(?:about|biography|professional background|experience|education)$/iu;
const slug = value => value.normalize('NFKD').toLowerCase().replace(/\p{M}/gu, '')
  .replace(/[^ \p{L}\p{N}-]/gu, '').replace(/[\s-]+/gu, '-');

function biographyScope(text, identity, url) {
  if (!publicSourceUrl(url) || isPeopleDirectory(url)) return null;
  const member = publicMemberUrl(url);
  if (!member) {
    const segments = new URL(url).pathname.split('/').filter(Boolean);
    const leaf = /^\d+$/u.test(segments.at(-1) ?? '') ? segments.at(-2) : segments.at(-1);
    if (!leaf) return null;
    try {
      if (slug(decodeURIComponent(leaf).replace(/\.(?:html?|aspx)$/iu, '')) !== slug(identity.name)) return null;
    } catch {
      return null;
    }
  }
  const lines = text.trimStart().split(/\r?\n/u);
  const matchesHeading = line => /^#{1,2}\s/u.test(line) &&
    labelKey(line.replace(/^#{1,2}\s+/u, '')) === labelKey(identity.name);
  let position = 0;
  // Some originals put the publisher's page title before the person's heading.
  if (!matchesHeading(lines[0]) && labelKey(lines[0].split(' | ')[0]) === labelKey(identity.name)) {
    position = lines.findIndex((line, index) => index > 0 && line.trim());
  }
  const heading = lines[position];
  if (!heading || !matchesHeading(heading)) return null;
  const included = [];
  for (const line of lines.slice(position + 1)) {
    const section = /^#{1,6}\s+(.*)$/u.exec(line.trim());
    if (section && !biographyHeading.test(section[1].trim())) break;
    included.push(line);
  }
  return { member, heading, text: included.join('\n') };
}

const jobTitle = '(?:(?:chief|senior|junior|lead|principal|founding|assistant|associate|deputy|product|programme|program|operating|operations|information|technology|software|research|systems|digital|design|education|data|technical|business|marketing|graphic|visual) ){0,6}' +
  '(?:analyst|consultant|designer|developer|director|engineer|executive|lecturer|manager|officer|professor|researcher|scientist|technologist|CEO|CIO|COO|CTO)';
const combinedTitle = jobTitle + '(?: (?:&|and) ' + jobTitle + ')?';
const roleSentence = /^(?:(?<past>has worked|worked|was|previously served)|is currently|is|serves) (?:as )?(?:(?:an?|the) )?(?<rest>.+)$/iu;
const workplaceClause = new RegExp('^(?<role>' + combinedTitle + '(?: of [A-Z]{2,8})?) (?:at|for) (?<employer>.+)$', 'iu');
const officeClause = new RegExp('^(?<role>' + combinedTitle + ') of (?<employer>[^,;]+)(?=[,;]|$)', 'iu');
const officeOrganisation = /\b(?:board|council|agency|authority|department|ministry|university|company|group|institute|corporation|ltd)\.?$/iu;
const graduation = new RegExp(String.raw`^(?:(?:holds|has|earned|received) a |is (?:an?|the) ` + jobTitle +
  String.raw` with a )(?<degree>(?:Bachelor|Master)[’']s Degree in [\p{L}\p{M} &/-]{2,85}?) from (?<school>.+)$`, 'iu');
const organisationName = /^(?:the )?(\p{Lu}[\p{L}\p{M}\d.'’&-]*(?: (?:(?:of|for|and|the) )?\p{Lu}[\p{L}\p{M}\d.'’&-]*){0,7})/u;
const relationshipNoise = /\b(?:claimed|not|never|might|may|pretend|rumour|allegedly|unconfirmed|candidate for|if)\b|[?«»“”"]/iu;
const ambiguousAntecedent = /\b(?:who|colleague|working with|introduced|joined by|together with|alongside|someone)\b/iu;
const whereClause = /^(?<employment>[^,\r\n]+), where (?<subject>he|she) (?<action>[^.!?]{20,200})\.?$/u;
const pastAction = '(?:led|managed|directed|delivered|oversaw|developed|established|launched|implemented|published|authored|produced|built)';
const professionalAction = new RegExp('^' + pastAction + '(?: and ' + pastAction + ')? (?:a|an|the) [a-z][a-z ,&-]*$', 'u');
const professionalObject = /\b(?:programmes?|projects?|initiatives?|operations?|process(?:es)?|platforms?|services?|systems?|development|research|digitalisation|transformation|deployment|integration|protocols?|reports?|publications?|training)\b/u;
const conditionalAction = /\b(?:if|unless|whether|in case|provided that|subject to|could|would|should|might|may|not|never|planned|proposed|expected|discussed|said|told|reported|claimed|quoted)\b/u;
const indirectAction = /\b(?:he|she|they|him|her|them|his|their|who|whom|whose|that|by|on behalf of|with|under|while|alongside|someone|another|others?|colleagues?|consultants?|employees?|staff|managers?|directors?|supervisors?)\b/u;

function biographyOrganisation(value) {
  const phrase = value.split(/[,;]/u, 1)[0];
  const name = organisationName.exec(phrase)?.[1].replace(/[.]+$/u, '');
  if (!name || /['’]s?$/iu.test(name) ||
      /\b(?:open day|workshop|conference|festival|event|showcase|hackathon|competition|volunteer|mentor|club)\b/iu.test(phrase)) return null;
  return name;
}

// Pronouns can continue an adjacent sourced statement. After ambiguous
// context, resume only when the full subject is named again.
export function biographyAffiliations(text, name, url) {
  if (typeof text !== 'string' || !name || hasSeparateProfiles(text, { name })) return [];
  const scope = biographyScope(text, { name }, url);
  if (!scope) return [];
  const nameParts = new Set(labelKey(name).split(/\s+/u));
  const subjectPrefix = name.toLowerCase() + ' ';
  const paragraphs = scope.text.split(/\n\s*\n/u).map(line => line.trim()).filter(line => /[\p{L}]/u.test(line)).slice(0, 4);
  const credits = [];
  let context = [];
  for (const paragraph of paragraphs) {
    const sentences = paragraph.split(/(?<=[.!?])\s+(?=\p{Lu})/u, 13);
    const hasUnexaminedSentences = sentences.length === 13;
    if (hasUnexaminedSentences) sentences.pop();
    for (const [index, sentence] of sentences.entries()) {
      if (credits.length >= 5) return credits;
      const previousRole = /^Prior to that,\s+/iu.exec(sentence);
      const text = previousRole ? sentence.slice(previousRole[0].length) : sentence;
      const head = /^([\p{L}\p{M}’'-]+)\s+/u.exec(text);
      const actor = head?.[1].toLowerCase();
      const exactSubject = text.toLowerCase().startsWith(subjectPrefix);
      const named = exactSubject || (context !== null && nameParts.has(actor));
      const continues = context?.length && (index > 0 || previousRole) && /^(?:he|she)$/iu.test(actor);
      if (!head || relationshipNoise.test(text) || (!named && !continues)) {
        // Standalone metadata before the biography can precede its first named sentence.
        if (context?.length === 0 && !named && !/[.!?]$/u.test(text)) break;
        context = null;
        continue;
      }
      const verb = exactSubject ? text.slice(subjectPrefix.length) : text.slice(head[0].length);
      // Keep the exact heading and preceding named clause when a pronoun is used.
      if (named) context = [sentence];
      else context.push(sentence);
      const passage = [scope.heading, ...context].join('\n');
      if (!eligiblePublicPassage(passage, { maxLength: 850 }) || sensitive.test(passage)) {
        context = null;
        continue;
      }
      const previousCount = credits.length;
      const add = (claim, category, organisation, title, past) => {
        if (credits.length >= 5 || credits.some(fact => fact.claim === claim)) return;
        credits.push({ claim, passage, category, organisation, title, past,
          ...(scope.member && { member: scope.member }) });
      };
      const study = graduation.exec(verb)?.groups;
      const school = study && biographyOrganisation(study.school);
      if (school) add(name + ' graduated from ' + school + ' with a ' + study.degree + '.', 'school', school, study.degree, true);
      const job = roleSentence.exec(verb)?.groups;
      const where = job && whereClause.exec(job.rest)?.groups;
      const employment = where?.employment ?? job?.rest;
      const workplace = job && workplaceClause.exec(employment)?.groups;
      const office = job && officeClause.exec(employment)?.groups;
      const employerClause = workplace || (office && officeOrganisation.test(biographyOrganisation(office.employer) ?? '') ? office : null);
      if (employerClause) {
        const { employer, role } = employerClause;
        const examples = /^companies (?:like|such as) ([^,;]+)/iu.exec(employer);
        const employers = examples ? examples[1].split(/\s+and\s+/u).slice(0, 3) : [employer];
        for (const employer of employers) {
          const organisation = biographyOrganisation(employer);
          if (!organisation) continue;
          const past = Boolean(job.past || previousRole);
          add(name + ' ' + (past ? 'worked as ' : 'is ') + role + ' at ' + organisation + '.',
            'employer', organisation, role, past);
          if (where && !examples && actor === where.subject &&
              !ambiguousAntecedent.test(verb) && organisation === employer.replace(/^the /iu, '') &&
              !/\b(?:and|or)\b|&/iu.test(employer) && professionalAction.test(where.action) &&
              professionalObject.test(where.action) && !conditionalAction.test(where.action) && !indirectAction.test(where.action)) {
            add(name + ' ' + where.action + '.', 'contribution', organisation, undefined, true);
          }
        }
      }
      if (credits.length === previousCount || ambiguousAntecedent.test(verb)) context = null;
    }
    if (hasUnexaminedSentences) context = null;
  }
  return credits;
}

export function hasSeparateProfiles(text, identity) {
  const members = new Set();
  for (const [, label, url] of text.matchAll(markdownLink)) {
    if (labelKey(label) !== labelKey(identity.name)) continue;
    const member = publicMemberUrl(url);
    if (member) members.add(member);
  }
  return members.size > 1;
}

// Keep only member links labelled with the input name inside the chosen
// passage. A profile in a different paragraph cannot identify its subject.
export function scopedReviewCredits(text, identity, allowSeparateProfiles = false, originalUrl) {
  if (!identity || !containsFullName(text, identity.name) || withholdOriginal(text, identity, '', allowSeparateProfiles)) return [];
  const mixed = allowSeparateProfiles && hasSeparateProfiles(text, identity);
  const biography = !mixed && biographyScope(text, identity, originalUrl);
  const passages = new Map();
  const structured = mixed ? [] : structuredCardCredits(text, identity.name, originalUrl);
  for (const fact of structured) {
    const credit = { passage: fact.passage, cardClaim: fact.claim, singleSubject: true };
    passages.set(JSON.stringify(credit), credit);
  }
  if (biography) {
    for (const fact of biographyAffiliations(text, identity.name, originalUrl)) {
      const credit = { passage: fact.passage, biographyClaim: fact.claim, singleSubject: true,
        ...(fact.member && { profileLinks: [fact.member] }) };
      passages.set(JSON.stringify(credit), credit);
    }
  }
  const nameWords = identity.name.match(/[\p{L}\p{M}\p{N}]+/gu)?.length ?? 0;
  const credits = creditsFor(text, identity, true, true).map(credit => credit.original);
  // A whole programme line can contain more than one person's credit. Keep
  // each parsed credit separate, including when only one of them has a link.
  const unparsed = text.split(/\r?\n|(?<=[.!?])\s+/u).filter(fragment => !credits.some(credit => credit.includes(fragment)));
  for (const original of [...credits, ...unparsed]) {
    const links = [...original.matchAll(markdownLink)];
    if (links.some(([, , url]) => !publicSourceUrl(url))) continue;
    const passage = original.replace(markdownLink, '$1').trim();
    if (tagList.test(passage) || !eligiblePublicPassage(passage) || !containsFullName(passage, identity.name) ||
        boilerplate.test(passage) || sensitive.test(passage) || /\[[^\]]*\]\s*[(\[]/u.test(passage)) continue;
    if (/^(?:#{1,6}\s*)?by\s+/iu.test(passage) && !/[\r\n]/u.test(passage)) continue;
    if ((passage.match(/[\p{L}\p{M}\p{N}]+/gu)?.length ?? 0) < nameWords + 2) continue;
    const profileLinks = [...new Set(links.filter(([, label]) => labelKey(label) === labelKey(identity.name))
      .map(([, , url]) => publicMemberUrl(url)).filter(Boolean))];
    if (profileLinks.length > 1 || (mixed && !profileLinks.length)) continue;
    // The richer card already owns this exact snippet. No new candidate
    // should be created from it unless the snippet carries a member link.
    if (!profileLinks.length && structured.some(fact => fact.passage !== passage && fact.passage.includes(passage))) continue;
    const singleSubject = Boolean(biography && biography.text.includes(original) &&
      (!profileLinks.length || profileLinks[0] === biography.member));
    if (singleSubject && biography.member && !profileLinks.length) profileLinks.push(biography.member);
    const credit = { passage, ...(profileLinks.length && { profileLinks }), ...(singleSubject && { singleSubject }) };
    passages.set(JSON.stringify(credit), credit);
  }
  return [...passages.values()];
}

export function scopedReviewCredit(text, identity) {
  return scopedReviewCredits(text, identity)[0] ?? null;
}

export function reviewPassage(text, identity) {
  return scopedReviewCredit(text, identity)?.passage ?? '';
}
