import { fromDiscovery } from '../../logic/from-discovery.js';
import { rank } from '../../logic/rank.js';

// Score only the direct findings a stranger has already said.
// Provisional rows and findings still unheard do not move the meter.
export function exposureForHeard(mode, findings, heardIds) {
  const heard = new Set(heardIds);
  const direct = (findings ?? []).filter(finding => heard.has(finding.id) && finding.attribution === 'direct');
  return rank(fromDiscovery({ mode, findings: direct }).findings).score;
}
