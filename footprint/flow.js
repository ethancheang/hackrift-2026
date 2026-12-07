export const PREPARED_LABEL = 'Prepared run · sample profile';
const ranked = findings => [...findings].sort((a, b) => b.harm - a.harm);
export function revealQueue(findings) { return ranked(findings).slice(0, 3).reverse(); }
export function needsClarify(finding) {
  return finding.confidence < 0.7 && typeof finding.clarify === 'function';
}
export function footprintScore(findings, answers = {}) {
  if (!findings.length) return 0;
  return Math.round(findings.reduce((sum, f) => sum + (answers[f.id] === 'no' ? 0 : f.harm), 0) / (findings.length * 10) * 100);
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
export function showDebrief({ findings, answers = {}, prepared = false }) {
  if (typeof document === 'undefined') return;
  hideClarify();
  const result = document.getElementById('result');
  const score = footprintScore(findings, answers);
  document.getElementById('score').textContent = String(score);
  document.getElementById('band').textContent = score >= 60
    ? 'Higher exposure: these findings include more details that can identify or locate you.'
    : score >= 30 ? 'Moderate exposure: several personal details are publicly connected.'
    : 'Lower exposure: these findings contain fewer details that can identify or locate you.';
  const label = document.getElementById('prepared-label');
  label.hidden = !prepared;
  label.textContent = prepared ? PREPARED_LABEL : '';
  const rows = document.getElementById('rows');
  rows.replaceChildren();
  const decisions = new Map();
  const summary = document.getElementById('choice-summary');
  const update = () => {
    const change = [...decisions.values()].filter(value => value === 'change').length;
    const keep = [...decisions.values()].filter(value => value === 'keep').length;
    const pending = findings.filter(f => answers[f.id] !== 'no').length - decisions.size;
    summary.textContent = `You chose to change ${change} and keep ${keep} public.${pending ? ` ${pending} still to choose.` : ''}`;
  };
  const queueIds = new Set(revealQueue(findings).map(f => f.id));
  ranked(findings).forEach((finding, index) => {
    const excluded = answers[finding.id] === 'no';
    const row = element('tr', undefined, excluded ? 'not-you' : '');
    const cell = (title, text) => {
      const td = element('td', text); td.dataset.label = title; row.append(td); return td;
    };
    cell('Rank', String(index + 1));
    const fact = cell('Finding', finding.fact);
    // Only explicit answers establish encounter progress; queued does not mean spoken.
    const spoken = queueIds.has(finding.id) && ['yes', 'unsure'].includes(answers[finding.id]);
    fact.append(element('small', excluded ? 'Not you · excluded from score' : spoken ? 'Said out loud' : 'Not recorded as spoken', 'finding-status'));
    const source = cell('Source & evidence');
    const link = element('a', finding.source);
    try {
      const url = new URL(finding.url);
      if (['http:', 'https:'].includes(url.protocol)) { link.href = url.href; link.target = '_blank'; link.rel = 'noopener noreferrer'; }
    } catch { /* Invalid source links remain readable text. */ }
    source.append(link, element('blockquote', `“${finding.evidence}”`));
    cell('Why it ranks here', finding.why);
    const harm = cell('Harm', `${finding.harm} / 10`);
    const meter = element('meter'); meter.min = 0; meter.max = 10; meter.value = finding.harm;
    meter.setAttribute('aria-label', `Potential harm: ${finding.harm} out of 10`); harm.append(meter);
    cell('What you can do', finding.fix);
    const choice = cell('Your choice');
    if (excluded) choice.append(element('span', 'Not you'));
    else {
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
      choice.append(group);
    }
    rows.append(row);
  });
  if (!findings.length) { const row = element('tr'); const cell = element('td', 'No findings in this run.'); cell.colSpan = 7; row.append(cell); rows.append(row); }
  update();
  result.hidden = false;
  document.getElementById('debrief-title').focus();
}
