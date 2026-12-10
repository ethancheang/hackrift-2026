import assert from 'node:assert/strict';
import test from 'node:test';
import { preferUnspoken } from './strangers.js';

const distanceOf = npc => npc.distance;
const spoken = npc => npc.met;

test('a quiet stranger within reach is chosen over a nearer one who already spoke', () => {
  const nearest = { id: 'near', distance: 3, met: true };
  const quiet = { id: 'quiet', distance: 18, met: false };
  const far = { id: 'far', distance: 40, met: false };
  assert.equal(preferUnspoken([nearest, quiet, far], distanceOf, spoken).id, 'quiet');
});

test('a quiet stranger beyond reach does not displace the nearest person', () => {
  const nearest = { id: 'near', distance: 4, met: true };
  const far = { id: 'far', distance: 30, met: false };
  assert.equal(preferUnspoken([far, nearest], distanceOf, spoken).id, 'near');
});

test('the nearest quiet stranger wins when several have not spoken', () => {
  const a = { id: 'a', distance: 20, met: false };
  const b = { id: 'b', distance: 9, met: false };
  assert.equal(preferUnspoken([a, b], distanceOf, spoken).id, 'b');
});

test('an empty crowd has nobody to send', () => {
  assert.equal(preferUnspoken([], distanceOf, spoken), null);
});
