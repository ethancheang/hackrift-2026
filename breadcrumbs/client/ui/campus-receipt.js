import { rank } from '../../logic/rank.js';
import { SEARCH_NOT_CONFIGURED, searchNotConfigured } from '../../shared/search-status.js';

const coverage = {
  complete: 'Search complete',
  incomplete: 'Search incomplete',
  interrupted: 'Walk ended early',
};

const BAND_LINE = {
  high: 'Band: high. Higher exposure: these findings include more details that can identify or locate you.',
  medium: 'Band: medium. Moderate exposure: several personal details are publicly connected.',
  low: 'Band: low. Lower exposure: these findings contain fewer details that can identify or locate you.',
};

const TIER_LABEL = { high: 'High tier', medium: 'Medium tier', low: 'Low tier' };

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function sourceItem(source, mode) {
  const item = element('li');
  let url;
  try { url = new URL(source.url); } catch { /* Fictional citations can carry a label only. */ }
  const label = source.source || url?.hostname || 'Source';
  if (mode === 'live' && url?.protocol === 'https:' && !url.username && !url.password) {
    const link = element('a', label);
    link.href = url.href;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    item.append(link);
  } else {
    item.append(element('span', label));
  }
  if (source.passage) item.append(element('blockquote', source.passage));
  return item;
}

export function rescoreLocked(ranked, lockedIds) {
  const locked = new Set(lockedIds);
  const remaining = (ranked ?? []).filter(row => row?.id && !locked.has(row.id)).map(row => ({
    id: row.id,
    category: row.category,
    claim: row.claim,
    sourceUrl: row.sourceUrl,
    sourceType: row.sourceType,
    confidence: row.confidence,
  }));
  return rank(remaining);
}

export function matchLabel(finding) {
  return finding?.attribution === 'direct' ? 'Linked to the selected profile' : 'Not scored, unconfirmed match';
}

export function confirmedScoreNote(receipt) {
  const findings = receipt?.findings ?? [];
  const sourced = findings.some(finding => finding.sources?.length);
  const direct = findings.some(finding => finding.attribution === 'direct');
  return sourced && !direct ? 'No confirmed findings to score' : '';
}

function findingItem(finding, heard, mode, ranked, onLock) {
  const item = element('li', undefined, 'receipt-finding');
  const category = finding.category ? finding.category.replaceAll('_', ' ') : 'Public finding';
  const context = element('div', undefined, 'receipt-item-context');
  context.append(element('span', category, 'receipt-category'));
  const encounter = heard ? 'Heard on campus' : finding.identityQuestionNumber ? 'Used to distinguish profiles' : 'Found during the search';
  context.append(element('span', encounter));
  item.append(context, element('h3', finding.claim));
  if (mode === 'live') {
    item.append(element('p', matchLabel(finding), 'receipt-match'));
  }
  if (ranked) {
    item.append(element('p', TIER_LABEL[ranked.tier] ?? ranked.tier, 'receipt-tier receipt-tier-' + ranked.tier));
    if (ranked.tips?.length) {
      const tips = element('div', undefined, 'receipt-tips');
      tips.append(element('p', 'What you can do', 'receipt-tips-title'));
      const list = element('ul');
      list.append(...ranked.tips.map(tip => element('li', tip)));
      tips.append(list);
      item.append(tips);
    }
    if (onLock) {
      const lock = element('button', 'I\'ll lock this down', 'ghost');
      lock.type = 'button';
      lock.setAttribute('aria-pressed', 'false');
      lock.addEventListener('click', () => {
        const pressed = lock.getAttribute('aria-pressed') !== 'true';
        lock.setAttribute('aria-pressed', String(pressed));
        item.classList.toggle('receipt-locked', pressed);
        onLock(finding.id, pressed);
      });
      item.append(lock);
    }
  }
  if (heard) item.append(element('blockquote', heard, 'receipt-dialogue'));
  if (finding.sources?.length) {
    const sources = element('details', undefined, 'receipt-sources');
    const title = finding.sources.length === 1 ? 'View source' : 'View ' + finding.sources.length + ' sources';
    const list = element('ul');
    list.append(...finding.sources.map(source => sourceItem(source, mode)));
    sources.append(element('summary', title), list);
    item.append(sources);
  }
  return item;
}

export function receiptStatusLabel(receipt) {
  if (searchNotConfigured(receipt?.reason)) return SEARCH_NOT_CONFIGURED;
  return coverage[receipt?.status] ?? coverage.incomplete;
}

export function receiptEmptyText({ status, reason, mode }) {
  if (status === 'interrupted') return 'The walk ended before any findings were ready.';
  if (searchNotConfigured(reason)) return 'Live search isn’t configured, so this walk has no public findings.';
  if (reason === 'insufficient-sourced-reveals') return 'There were too few details in the available sources for an NPC reveal.';
  if (status === 'incomplete') return 'The search could not finish. There were no sourced findings to show.';
  if (mode === 'fictional') return 'There were no findings for this example profile.';
  if (reason === 'wrong-person') return 'The available evidence pointed to a different person.';
  return 'The search found no public details it could confidently include.';
}

export function showReceipt(receipt, spokenLines) {
  const result = document.getElementById('result');
  const card = result.querySelector('.card');
  const findings = receipt.findings ?? [];
  const modeLabel = receipt.mode === 'live' ? 'Live self-search' : 'Fictional walk';
  const header = element('header', undefined, 'receipt-header');
  header.append(element('p', 'Breadcrumbs · SIT Punggol', 'receipt-brand'));
  const heading = element('h2', 'Your Breadcrumbs receipt');
  heading.id = 'debrief-title';
  heading.tabIndex = -1;
  header.append(heading, element('p', modeLabel + ' · ' + receiptStatusLabel(receipt), 'receipt-mode'));

  const contents = element('section', undefined, 'receipt-contents');
  const summary = element('div', undefined, 'receipt-summary');
  const findingTitle = element('h3', findings.length + (findings.length === 1 ? ' finding' : ' findings'));
  const heardCount = findings.filter(finding => spokenLines.has(finding.id)).length;
  summary.append(findingTitle, element('span', heardCount + ' heard on campus'));
  contents.append(summary);
  if (receipt.status === 'incomplete' && findings.length) {
    const note = searchNotConfigured(receipt.reason)
      ? 'Live search isn’t configured. This receipt includes only the evidence already in hand.'
      : receipt.reason === 'insufficient-sourced-reveals'
      ? 'The search found fewer than three distinct details the NPCs could share. The available evidence is below.'
      : 'Search coverage was incomplete. This receipt includes the evidence available for this walk.';
    contents.append(element('p', note, 'receipt-note'));
  }
  const locked = new Set();
  const rankedById = new Map((receipt.ranked ?? []).map(row => [row.id, row]));
  if (findings.length) {
    const list = element('ol', undefined, 'receipt-list');
    list.append(...findings.map(finding => findingItem(
      finding,
      spokenLines.get(finding.id),
      receipt.mode,
      rankedById.get(finding.id),
      (id, pressed) => { if (pressed) locked.add(id); else locked.delete(id); },
    )));
    contents.append(list);
  } else {
    contents.append(element('p', receiptEmptyText(receipt), 'receipt-empty'));
  }

  const footer = element('footer', undefined, 'receipt-footer');
  const unconfirmed = confirmedScoreNote(receipt);
  if (unconfirmed) footer.append(element('p', unconfirmed, 'receipt-unscored'));
  else if (Number.isFinite(receipt.score) && findings.length) {
    const score = element('p', undefined, 'receipt-score');
    score.append(element('span', 'Estimated exposure'), element('strong', receipt.score + ' / 100'));
    footer.append(score);
    if (BAND_LINE[receipt.band]) footer.append(element('p', BAND_LINE[receipt.band], 'receipt-band'));
  }
  const actions = element('div', undefined, 'menu-actions');
  if (Number.isFinite(receipt.score) && receipt.ranked?.length) {
    const rescore = element('button', 'See new score', 'ghost');
    rescore.type = 'button';
    rescore.addEventListener('click', () => {
      const after = rescoreLocked(receipt.ranked, locked);
      let line = footer.querySelector('.receipt-rescore');
      if (!line) {
        line = element('p', undefined, 'receipt-rescore');
        actions.before(line);
      }
      line.textContent = receipt.score + ' → ' + after.score;
    });
    actions.append(rescore);
  }
  const again = element('button', 'Play again');
  again.id = 'again';
  again.type = 'button';
  again.addEventListener('click', () => location.reload());
  actions.append(again);
  footer.append(actions);
  card.classList.add('campus-receipt');
  card.replaceChildren(header, contents, footer);
  result.setAttribute('aria-labelledby', heading.id);
  result.hidden = false;
  heading.focus();
}
