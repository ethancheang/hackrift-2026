import { rank } from '../../logic/rank.js';

export const PREPARED_LABEL = 'Prepared run · sample profile';
const ranked = findings => [...findings].sort((a, b) => b.harm - a.harm);
const BAND_TEXT = {
  high: 'Higher exposure: these findings include more details that can identify or locate you.',
  medium: 'Moderate exposure: several personal details are publicly connected.',
  low: 'Lower exposure: these findings contain fewer details that can identify or locate you.',
};
function toFinding(f) {
  return {
    id: f.id,
    category: f.category,
    claim: f.claim ?? f.fact,
    sourceUrl: f.sourceUrl ?? f.url,
    sourceType: f.sourceType ?? f.source,
    confidence: f.confidence,
  };
}
function countedFindings(findings, answers = {}, locked = []) {
  const ids = new Set(locked);
  return findings.filter(f => answers[f.id] !== 'no' && !ids.has(f.id)).map(toFinding);
}
export function revealQueue(findings, locked = []) {
  const ids = new Set(locked);
  return ranked(findings.filter(f => !ids.has(f.id))).slice(0, 3).reverse();
}
// Replace the rejected slot so the stranger count stays put. The stand-in is the
// highest-harm finding that is not already queued, locked, or answered "no".
export function backfillQueue(queue, findings, { locked = [], skipped = [], index = 0 } = {}) {
  if (index < 0 || index >= queue.length) return queue;
  const used = new Set(locked);
  for (const id of skipped) used.add(id);
  for (const finding of queue) used.add(finding.id);
  const next = ranked(findings).find(finding => !used.has(finding.id));
  if (!next) return queue;
  const filled = queue.slice();
  filled.splice(index, 1, next);
  return filled;
}
export function needsClarify(finding) {
  return finding.confidence < 0.7 && typeof finding.clarify === 'function';
}
export function exposureScore(findings, answers = {}, locked = []) {
  // Rank the findings that still count. A "no" or a locked finding is left out,
  // and leaving one out never raises the score.
  return rank(countedFindings(findings, answers, locked)).score;
}
let cancelClarify;
export function hideClarify() {
  if (cancelClarify) cancelClarify();
  if (typeof document === 'undefined') return;
  const choices = document.getElementById('choices');
  if (choices) { choices.hidden = true; choices.replaceChildren(); }
}
export function askClarify() {
  hideClarify();
  if (typeof document === 'undefined') return Promise.resolve('unsure');
  const choices = document.getElementById('choices');
  if (!choices) throw new Error('askClarify requires #choices');
  return new Promise(resolve => {
    const previousFocus = document.activeElement;
    let settled = false;
    const finish = answer => {
      if (settled) return;
      settled = true;
      document.removeEventListener('keydown', onKey, true);
      choices.hidden = true;
      choices.replaceChildren();
      cancelClarify = undefined;
      if (previousFocus?.isConnected) previousFocus.focus();
      resolve(answer);
    };
    const onKey = event => {
      if (event.repeat || event.ctrlKey || event.altKey || event.metaKey) return;
      const answer = { '1': 'yes', '2': 'no', '3': 'unsure' }[event.key];
      if (answer) { event.preventDefault(); event.stopImmediatePropagation(); finish(answer); }
    };
    cancelClarify = () => finish('unsure');
    choices.setAttribute('role', 'group');
    choices.setAttribute('aria-label', 'Is this finding about you? Keys 1, 2 or 3 also answer.');
    [ ["Yes, that's me", 'yes'], ['No, not me', 'no'], ['Not sure', 'unsure'] ].forEach(([label, answer], index) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = `${index + 1}. ${label}`;
      button.addEventListener('click', () => finish(answer));
      choices.append(button);
    });
    choices.hidden = false;
    document.addEventListener('keydown', onKey, true);
    choices.firstElementChild.focus();
  });
}
const element = (tag, text, className) => {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
};
export function showDebrief({ findings, answers = {}, prepared = false, locked = [], replay = false, spoken = null }) {
  if (typeof document === 'undefined') return;
  hideClarify();
  const result = document.getElementById('result');
  const lockedIds = new Set(locked);
  const assessment = rank(countedFindings(findings, answers, lockedIds));
  const score = assessment.score;
  document.getElementById('score').textContent = String(score);
  document.getElementById('band').textContent = BAND_TEXT[assessment.band];
  const label = document.getElementById('prepared-label');
  label.hidden = !prepared;
  label.textContent = prepared ? PREPARED_LABEL : '';
  let replaySummary = document.getElementById('replay-summary');
  if (!replaySummary) {
    replaySummary = element('p', undefined); replaySummary.id = 'replay-summary';
    document.getElementById('debrief-title').after(replaySummary);
  }
  replaySummary.hidden = !replay;
  const lockedCount = findings.filter(f => lockedIds.has(f.id)).length;
  const before = exposureScore(findings, answers);
  replaySummary.textContent = `You locked down ${lockedCount} ${lockedCount === 1 ? "thing" : "things"}. Your score went from ${before} to ${score}.`;
  const rows = document.getElementById('rows');
  rows.replaceChildren();
  const decisions = new Map();
  const summary = document.getElementById('choice-summary');
  const update = () => {
    const change = [...decisions.values()].filter(value => value === 'change').length;
    const keep = [...decisions.values()].filter(value => value === 'keep').length;
    const pending = findings.filter(f => answers[f.id] !== 'no' && !lockedIds.has(f.id)).length - decisions.size;
    summary.textContent = `You chose to change ${change} and keep ${keep} public.${pending ? ` ${pending} still to choose.` : ''}`;
  };
  const queueIds = new Set(revealQueue(findings, lockedIds).map(f => f.id));
  // `spoken` lists lines actually said, including a finding that filled a "no" slot.
  // Without it, only an explicit yes or unsure on the original top three counts.
  const spokenIds = spoken == null ? null : new Set(spoken);
  const more = document.getElementById('more');
  const cards = ranked(findings).map((finding, index) => {
    const isLocked = lockedIds.has(finding.id);
    const excluded = answers[finding.id] === 'no';
    const card = element('li', undefined, excluded || isLocked ? 'finding not-you' : 'finding');
    const said = spokenIds ? spokenIds.has(finding.id) : queueIds.has(finding.id) && ['yes', 'unsure'].includes(answers[finding.id]);
    card.append(element('span', `#${index + 1} · harm ${finding.harm}/10`, 'rank'), element('h3', finding.fact),
      element('small', isLocked ? 'Locked down · not counted' : excluded ? 'Not you · not counted' : said ? 'A stranger said this out loud' : 'Found, not said out loud', 'finding-status'));
    const bar = element('div', undefined, 'harm-bar'); bar.setAttribute('role', 'img'); bar.setAttribute('aria-label', `Potential harm: ${finding.harm} out of 10`);
    const fill = element('i'); fill.style.width = `${finding.harm * 10}%`; bar.append(fill);
    card.append(bar, element('p', `What you can do: ${finding.fix}`, 'fix'));
    const details = element('details'); details.append(element('summary', 'Why? Where was this found?'));
    const source = element('p'); const link = element('a', finding.source);
    try {
      const url = new URL(finding.url);
      if (['http:', 'https:'].includes(url.protocol)) { link.href = url.href; link.target = '_blank'; link.rel = 'noopener noreferrer'; }
    } catch { /* Invalid source links remain readable text. */ }
    source.append('Source: ', link);
    details.append(source, element('blockquote', `“${finding.evidence}”`), element('p', finding.why));
    card.append(details);
    if (!isLocked && !excluded) {
      const group = element('div', undefined, 'row-choices');
      group.setAttribute('role', 'group'); group.setAttribute('aria-label', `Your choice: ${finding.fact}`);
      [['Keep it public', 'keep'], ["I'll change this", 'change']].forEach(([label, value]) => {
        const button = element('button', label, 'ghost'); button.type = 'button'; button.setAttribute('aria-pressed', 'false');
        button.addEventListener('click', () => {
          decisions.set(finding.id, value);
          for (const sibling of group.children) sibling.setAttribute('aria-pressed', String(sibling === button));
          update();
        });
        group.append(button);
      });
      card.append(group);
    }
    rows.append(card);
    return card;
  });
  // Show the top three first so the debrief opens on what matters most.
  const extra = cards.slice(3);
  extra.forEach(card => { card.hidden = true; });
  more.hidden = !extra.length;
  more.textContent = `Show ${extra.length} more ${extra.length === 1 ? 'finding' : 'findings'}`;
  more.onclick = () => { extra.forEach(card => { card.hidden = false; }); more.hidden = true; };
  if (!findings.length) rows.append(element('li', 'No findings in this run.'));
  let replayButton = document.getElementById('replay-changes');
  if (!replayButton) {
    replayButton = element('button', 'Play again with my changes');
    replayButton.id = 'replay-changes'; replayButton.type = 'button';
    document.getElementById('again').before(replayButton);
  }
  replayButton.onclick = () => {
    const changed = new Set(lockedIds);
    for (const [id, decision] of decisions) if (decision === 'change') changed.add(id);
    sessionStorage.setItem('fp-changed', JSON.stringify([...changed]));
    location.reload();
  };
  document.getElementById('again').textContent = 'Start fresh';
  update();
  result.hidden = false;
  document.getElementById('debrief-title').focus();
}
