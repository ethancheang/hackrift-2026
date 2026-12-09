import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import layout from './data/campus-layout.json' with { type: 'json' };

// Both plots, built from data/campus-layout.json.
// Metres, +x east, +z south, +y up. The file's y=0 is Campus Heart L2.
// Court L1 is 8 m below that, so game heights are file heights + 8 and the
// Court ground the player spawns on sits at y=0, which is what the walker expects.
// Heart L5 (file y 13.5) and Court L5 (file y 18) stay 4.5 m apart. They never
// join. The plots meet on the L2 landbridge (game y 8).
const SHIFT = 8;

const modelCache = new Map();
const modelLoader = new GLTFLoader();
function loadModel(kit, name) {
  const url = `assets/${kit}/${name}.glb`;
  if (!modelCache.has(url)) modelCache.set(url, modelLoader.loadAsync(url).then(({ scene }) => {
    scene.updateMatrixWorld(true);
    const bounds = new THREE.Box3().setFromObject(scene), size = bounds.getSize(new THREE.Vector3());
    const center = bounds.getCenter(new THREE.Vector3());
    const origin = new THREE.Matrix4().makeTranslation(-center.x, -bounds.min.y, -center.z);
    const materials = new Map();
    scene.traverse(node => {
      if (!node.isMesh) return;
      // GLTFLoader emits one mesh per primitive/material for these self-contained kits.
      const geometry = node.geometry.clone().applyMatrix4(node.matrixWorld).applyMatrix4(origin);
      const pieces = materials.get(node.material) || [];
      pieces.push(geometry); materials.set(node.material, pieces);
    });
    // glTF defaults metalness to 1; with no environment map that renders black, so make every part matte.
    for (const material of materials.keys()) if (material.isMeshStandardMaterial) { material.metalness = 0; material.roughness = Math.max(material.roughness, .8); }
    // Kenney's leaves are mint teal; Punggol's planting is a deeper tropical green.
    const GREENS = { leafsGreen: '#4a8a3c', grass: '#6aa34a' };
    for (const material of materials.keys()) if (GREENS[material.name]) material.color.set(GREENS[material.name]);
    const parts = [...materials].map(([material, pieces]) => {
      const geometry = mergeGeometries(pieces, false);
      pieces.forEach(piece => piece.dispose());
      if (!geometry) throw new Error(`Cannot merge ${url}`);
      return { geometry, material };
    });
    return { size, parts };
  }));
  return modelCache.get(url);
}

// Placements are synchronous; each group owns its instances, including floor visibility.
function instanceModels(parent, placements) {
  const batches = new Map();
  for (const p of placements) {
    const key = `${p.kit || 'furniture'}/${p.model}`;
    if (!batches.has(key)) batches.set(key, []);
    batches.get(key).push(p);
  }
  parent.userData.modelsReady = Promise.all([...batches].map(async ([key, list]) => {
    const [kit, name] = key.split('/');
    const { size, parts } = await loadModel(kit, name);
    const dummy = new THREE.Object3D();
    const matrices = list.map(p => {
      const scale = p.h / size.y;
      let sx = p.w ? p.w / size.x : scale, sz = p.d ? p.d / size.z : scale;
      // Keep the entire rotated crown inside the existing clearance disk.
      if (p.radius) { const fit = Math.min(1, p.radius / Math.hypot(size.x * sx / 2, size.z * sz / 2)); sx *= fit; sz *= fit; }
      dummy.position.set(p.x, p.y || 0, p.z); dummy.rotation.set(0, p.rotation || 0, 0);
      dummy.scale.set(sx, scale, sz); dummy.updateMatrix(); return dummy.matrix.clone();
    });
    for (const { geometry, material } of parts) {
      const mesh = new THREE.InstancedMesh(geometry, material, list.length);
      mesh.name = `Kenney ${key}`;
      matrices.forEach((matrix, i) => mesh.setMatrixAt(i, matrix));
      mesh.instanceMatrix.needsUpdate = true; mesh.castShadow = mesh.receiveShadow = true;
      parent.add(mesh);
    }
  }));
  parent.userData.modelsReady.catch(error => console.error('Kenney model loading failed', error));
}

const LEVEL_Y = { 2: 0, 9: 2.3, 3: 8, 4: 12.5, 5: 17, 6: 21.5, 7: 26, 8: 30.5 };
export const FLOORS = [2, 3, 4, 5, 6, 7, 8, 9];
export const floorY = level => LEVEL_Y[level] ?? 0;
export function levelAtY(y) {
  if (y < 1.15) return 2;
  let best = 3, bestD = Infinity;
  for (const [lv, fy] of Object.entries(LEVEL_Y)) {
    if (Number(lv) === 2) continue;
    const d = Math.abs(fy - y);
    if (d < bestD) { bestD = d; best = Number(lv); }
  }
  return best;
}

const SHELL_COLOR = {
  W1: '#c9b8a4', W3: '#ddd7cf', W5: '#cdd5d0', W6: '#e0d0be',
  E1: '#d2c2ae', E2: '#e4ddd4', E3: '#d5c9ba', E4: '#e4c6a6', E5: '#c9d4cf', E6: '#d9cec2'
};
const ROOM_COLOR = {
  food_court: '#e7b15a', plaza_indoor: '#e6d3a1', event_plaza: '#efd48a', library: '#b7c7dc',
  lab: '#b7d0c0', teaching: '#e0cbb3', lobby: '#efe4d4', office: '#d5d0e0', retail: '#e7c2b5',
  auditorium: '#d4b8c4', terrace: '#c5d6b0', event: '#e6c3b0', student: '#f0d0b0', service: '#d9d3cc', room: '#ddd4c6'
};
const FLOOR_TINT = { W1: '#efe6da', W3: '#f3efe8', W5: '#e7eeea', W6: '#f6eee4', E1: '#f3eadf', E2: '#f7f3ec', E3: '#f1ebe3', E4: '#f8ecdc', E5: '#e9f0ec', E6: '#f4efe8' };

function dedupe(pts) {
  const out = [];
  for (const p of pts) {
    const q = out[out.length - 1];
    if (!q || Math.hypot(q[0] - p[0], q[1] - p[1]) > 0.05) out.push([p[0], p[1]]);
  }
  if (out.length > 2 && Math.hypot(out[0][0] - out.at(-1)[0], out[0][1] - out.at(-1)[1]) <= 0.05) out.pop();
  return out;
}
function inside([x, z], pts) {
  let hit = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, zi] = pts[i], [xj, zj] = pts[j];
    if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) hit = !hit;
  }
  return hit;
}
function polygonArea(pts) {
  let s = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    s += a[0] * b[1] - b[0] * a[1];
  }
  return s / 2;
}
function centroid(pts) {
  let a = 0, x = 0, z = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], q = pts[(i + 1) % pts.length], c = p[0] * q[1] - q[0] * p[1];
    a += c; x += (p[0] + q[0]) * c; z += (p[1] + q[1]) * c;
  }
  if (Math.abs(a) < 1e-4) return [pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length];
  return [x / (3 * a), z / (3 * a)];
}
function interiorPoint(pts) {
  const c = centroid(pts);
  if (inside(c, pts)) return c;
  const xs = pts.map(p => p[0]), zs = pts.map(p => p[1]);
  for (let z = Math.min(...zs) + 1.5; z < Math.max(...zs); z += 3) {
    for (let x = Math.min(...xs) + 1.5; x < Math.max(...xs); x += 3) if (inside([x, z], pts)) return [x, z];
  }
  return c;
}
function rect(x, z, w, d) {
  return [[x - w / 2, z - d / 2], [x + w / 2, z - d / 2], [x + w / 2, z + d / 2], [x - w / 2, z + d / 2]];
}
function corridor(a, b, width = 6) {
  const dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz);
  if (len < 0.4) return null;
  const nx = -dz / len * width / 2, nz = dx / len * width / 2, ex = dx / len * 2, ez = dz / len * 2;
  return [[a[0] - ex + nx, a[1] - ez + nz], [a[0] - ex - nx, a[1] - ez - nz], [b[0] + ex - nx, b[1] + ez - nz], [b[0] + ex + nx, b[1] + ez + nz]];
}
function convex(pts) {
  let sign = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length], c = pts[(i + 2) % pts.length];
    const cross = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
    if (Math.abs(cross) < 1e-5) continue;
    const s = Math.sign(cross);
    if (!sign) sign = s;
    else if (s !== sign) return false;
  }
  return pts.length >= 3;
}
function clipHalf(pts, keep, hit) {
  if (pts.length < 3) return [];
  const out = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length], ka = keep(a), kb = keep(b);
    if (ka && kb) out.push(b);
    else if (ka && !kb) out.push(hit(a, b));
    else if (!ka && kb) { out.push(hit(a, b)); out.push(b); }
  }
  return dedupe(out);
}
function clipX(pts, minX, maxX) {
  let out = pts.map(p => [p[0], p[1]]);
  if (minX != null) out = clipHalf(out, p => p[0] >= minX - 1e-6, (a, b) => {
    const t = (minX - a[0]) / ((b[0] - a[0]) || 1e-9);
    return [minX, a[1] + (b[1] - a[1]) * t];
  });
  if (maxX != null) out = clipHalf(out, p => p[0] <= maxX + 1e-6, (a, b) => {
    const t = (maxX - a[0]) / ((b[0] - a[0]) || 1e-9);
    return [maxX, a[1] + (b[1] - a[1]) * t];
  });
  return out;
}
function outsidePieces(subject, opening) {
  let remaining = subject;
  const pieces = [], sign = Math.sign(polygonArea(opening));
  for (let i = 0; i < opening.length && remaining.length >= 3; i++) {
    const a = opening[i], b = opening[(i + 1) % opening.length];
    const side = p => sign * ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]));
    const hit = (p, q) => segmentPoint(p, q, side(p) / (side(p) - side(q)));
    const outside = clipHalf(remaining, p => side(p) <= 0, hit);
    if (outside.length >= 3 && Math.abs(polygonArea(outside)) > 0.1) pieces.push(outside);
    remaining = clipHalf(remaining, p => side(p) >= 0, hit);
  }
  return pieces;
}
function openWallPieces(pieces, opening, keepInside = false) {
  return pieces.flatMap(([a, b]) => {
    const cuts = [0, 1], dx = b[0] - a[0], dz = b[1] - a[1];
    for (let i = 0; i < opening.length; i++) {
      const p = opening[i], q = opening[(i + 1) % opening.length];
      const ex = q[0] - p[0], ez = q[1] - p[1], cross = dx * ez - dz * ex;
      if (Math.abs(cross) < 1e-8) continue;
      const t = ((p[0] - a[0]) * ez - (p[1] - a[1]) * ex) / cross;
      const u = ((p[0] - a[0]) * dz - (p[1] - a[1]) * dx) / cross;
      if (t > 0 && t < 1 && u >= 0 && u <= 1) cuts.push(t);
    }
    cuts.sort((a, b) => a - b);
    return cuts.slice(1).flatMap((t, i) => inside(segmentPoint(a, b, (cuts[i] + t) / 2), opening) !== keepInside
      ? [] : [[segmentPoint(a, b, cuts[i]), segmentPoint(a, b, t)]]);
  });
}
function coverStep(pts, step, span) {
  const xs = pts.map(p => p[0]), zs = pts.map(p => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
  const half = span / 2, quads = [];
  for (let z = z0 + half; z <= z1 - half + 0.01; z += step) {
    let run = null;
    const flush = () => {
      if (!run) return;
      quads.push([[run.x0, z - half], [run.x1, z - half], [run.x1, z + half], [run.x0, z + half]]);
      run = null;
    };
    for (let x = x0 + half; x <= x1 - half + 0.01; x += step) {
      const box = [[x - half, z - half], [x + half, z - half], [x + half, z + half], [x - half, z + half]];
      if (inside([x, z], pts) && box.every(p => inside(p, pts))) {
        if (!run) run = { x0: x - half, x1: x + half };
        else run.x1 = x + half;
      } else flush();
    }
    flush();
  }
  return quads;
}
function cover(pts) {
  const big = coverStep(pts, 5, 8);
  if (big.length) return big;
  const small = coverStep(pts, 3, 4.5);
  if (small.length) return small;
  const c = interiorPoint(pts);
  return inside(c, pts) ? [rect(c[0], c[1], 6, 6)] : [];
}
function gameLevelOf(levelId, physicalY) {
  if (String(levelId).includes('M')) return null;
  const y = physicalY + SHIFT;
  let best = null, dist = 0.8;
  for (const [lv, fy] of Object.entries(LEVEL_Y)) {
    const d = Math.abs(y - fy);
    if (d < dist) { dist = d; best = Number(lv); }
  }
  return best;
}
function segmentPoint(a, b, u) {
  return [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u];
}
function doorsOn(pts, targets, count) {
  const edges = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len >= 16) edges.push({ i, a, b, len });
  }
  const pool = edges.length ? edges : [{ i: 0, a: pts[0], b: pts[1], len: Math.hypot(pts[1][0] - pts[0][0], pts[1][1] - pts[0][1]) }];
  const scored = [];
  for (const e of pool) {
    for (const t of targets) {
      const dx = e.b[0] - e.a[0], dz = e.b[1] - e.a[1];
      const u = Math.max(7 / e.len, Math.min(1 - 7 / e.len, ((t[0] - e.a[0]) * dx + (t[1] - e.a[1]) * dz) / (dx * dx + dz * dz || 1)));
      const p = segmentPoint(e.a, e.b, u);
      scored.push({ d: Math.hypot(p[0] - t[0], p[1] - t[1]), edge: e.i, u, x: p[0], z: p[1], len: e.len, a: e.a, b: e.b });
    }
  }
  scored.sort((a, b) => a.d - b.d);
  const picked = [];
  for (const s of scored) {
    if (picked.some(p => p.edge === s.edge)) continue;
    picked.push(s);
    if (picked.length >= count) break;
  }
  return picked;
}
function wallPieces(pts, doors, doorWidth = 14) {
  const pieces = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 0.4) continue;
    const gaps = doors.filter(d => d.edge === i).map(d => [Math.max(0, d.u * len - doorWidth / 2), Math.min(len, d.u * len + doorWidth / 2)]).sort((p, q) => p[0] - q[0]);
    let cursor = 0;
    const ranges = [];
    for (const [g0, g1] of gaps) {
      if (g0 > cursor + 0.6) ranges.push([cursor, g0]);
      cursor = Math.max(cursor, g1);
    }
    if (len > cursor + 0.6) ranges.push([cursor, len]);
    for (const [s0, s1] of ranges) pieces.push([segmentPoint(a, b, s0 / len), segmentPoint(a, b, s1 / len)]);
  }
  return pieces;
}
function thicken(a, b, t = 0.6) {
  const dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz) || 1;
  const nx = -dz / len * t / 2, nz = dx / len * t / 2;
  return [[a[0] + nx, a[1] + nz], [b[0] + nx, b[1] + nz], [b[0] - nx, b[1] - nz], [a[0] - nx, a[1] - nz]];
}
function pullInto(point, poly, depth = 12) {
  if (!poly || poly.length < 3) return point.slice();
  const goal = interiorPoint(poly);
  if (inside(point, poly)) {
    const dx = goal[0] - point[0], dz = goal[1] - point[1], len = Math.hypot(dx, dz) || 1;
    const step = Math.min(depth, len * 0.45);
    const q = [point[0] + dx / len * step, point[1] + dz / len * step];
    return inside(q, poly) ? q : point.slice();
  }
  let lo = 0, hi = 1, best = null;
  for (let k = 0; k < 22; k++) {
    const t = (lo + hi) / 2;
    const q = [point[0] + (goal[0] - point[0]) * t, point[1] + (goal[1] - point[1]) * t];
    if (inside(q, poly)) { best = q; hi = t; }
    else lo = t;
  }
  if (!best) return point.slice();
  const dx = goal[0] - best[0], dz = goal[1] - best[1], len = Math.hypot(dx, dz) || 1;
  const q = [best[0] + dx / len * Math.min(depth, len * 0.5), best[1] + dz / len * Math.min(depth, len * 0.5)];
  return inside(q, poly) ? q : best;
}
function closestOnPoly(poly, p) {
  if (inside(p, poly)) return p.slice();
  let best = poly[0], dist = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const dx = b[0] - a[0], dz = b[1] - a[1];
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / (dx * dx + dz * dz || 1)));
    const q = [a[0] + dx * t, a[1] + dz * t];
    const d = (q[0] - p[0]) ** 2 + (q[1] - p[1]) ** 2;
    if (d < dist) { dist = d; best = q; }
  }
  return best;
}
function nearestOnLine(line, p) {
  let best = line[0], dist = Infinity;
  for (let i = 0; i < line.length - 1; i++) {
    const a = line[i], b = line[i + 1], dx = b[0] - a[0], dz = b[1] - a[1];
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / (dx * dx + dz * dz || 1)));
    const q = [a[0] + dx * t, a[1] + dz * t];
    const d = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (d < dist) { dist = d; best = q; }
  }
  return best;
}
function inset(pts, r) {
  const area = pts.reduce((sum, a, i) => { const b = pts[(i + 1) % pts.length]; return sum + a[0] * b[1] - b[0] * a[1]; }, 0);
  const sign = Math.sign(area) || 1;
  const lines = pts.map((a, i) => {
    const b = pts[(i + 1) % pts.length], dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz) || 1;
    return { a: [a[0] - sign * dz / len * r, a[1] + sign * dx / len * r], d: [dx, dz] };
  });
  return lines.map((l, i) => {
    const prev = lines[(i + lines.length - 1) % lines.length];
    const cross = prev.d[0] * l.d[1] - prev.d[1] * l.d[0];
    if (Math.abs(cross) < 1e-8) return l.a.slice();
    const q = [l.a[0] - prev.a[0], l.a[1] - prev.a[1]];
    const t = (q[0] * l.d[1] - q[1] * l.d[0]) / cross;
    return [prev.a[0] + prev.d[0] * t, prev.a[1] + prev.d[1] * t];
  });
}
function project(p, pts) {
  if (inside([p.x, p.z], pts)) return [p.x, p.z];
  let best, dist = Infinity;
  pts.forEach((a, i) => {
    const b = pts[(i + 1) % pts.length], dx = b[0] - a[0], dz = b[1] - a[1];
    const t = Math.max(0, Math.min(1, ((p.x - a[0]) * dx + (p.z - a[1]) * dz) / (dx * dx + dz * dz || 1)));
    const q = [a[0] + dx * t, a[1] + dz * t], d = (p.x - q[0]) ** 2 + (p.z - q[1]) ** 2;
    if (d < dist) { dist = d; best = q; }
  });
  return best;
}
function boundsOf(pts) {
  return { pts, x1: Math.min(...pts.map(p => p[0])), x2: Math.max(...pts.map(p => p[0])), z1: Math.min(...pts.map(p => p[1])), z2: Math.max(...pts.map(p => p[1])) };
}
function snapInside(p, poly) {
  if (inside(p, poly)) return [p[0], p[1]];
  const goal = interiorPoint(poly);
  let lo = 0, hi = 1, best = goal;
  for (let k = 0; k < 20; k++) {
    const t = (lo + hi) / 2;
    const q = [p[0] + (goal[0] - p[0]) * t, p[1] + (goal[1] - p[1]) * t];
    if (inside(q, poly)) { best = q; hi = t; }
    else lo = t;
  }
  return best;
}
function shortName(name) {
  const cut = String(name).split('(')[0].trim();
  return cut.length > 48 ? cut.slice(0, 46) + '…' : cut;
}

const buildings = layout.buildings.map(b => ({
  id: b.id,
  ftf: b.floor_to_floor_m || 4.5,
  footprint: dedupe(b.footprint.polygon.map(p => [p[0], p[1]])),
  levels: b.levels
}));
const byId = Object.fromEntries(buildings.map(b => [b.id, b]));

export const FOOTPRINTS = buildings.map(b => ({
  name: b.id,
  kind: b.id === 'W1' ? 'hub' : b.id === 'E4' ? 'podium' : 'tower',
  pts: b.footprint
}));
const spaceOf = id => layout.outdoor.open_spaces.find(s => s.id === id);
const nodePoly = dedupe(spaceOf('node-plaza').polygon);
const courtPoly = dedupe(spaceOf('court-plaza').polygon);
const parkPoly = dedupe(spaceOf('community-park').polygon);
const greenPoly = dedupe(spaceOf('campus-green').polygon.map(p => [p[0], p[1]]));
const lawnPoly = dedupe(spaceOf('court-lawn').polygon.map(p => [p[0], p[1]]));
const pondPoly = dedupe(spaceOf('court-pond').polygon.map(p => [p[0], p[1]]));
export const GREEN_PTS = greenPoly;
const boulevard = layout.outdoor.walkways.find(w => w.id === 'campus-boulevard');
const heritage = layout.outdoor.walkways.find(w => w.id === 'heritage-trail');
const courtPaths = layout.outdoor.walkways.find(w => w.id === 'court-paths');
const road = layout.outdoor.roads[0];

const epts = buildings.filter(b => b.id.startsWith('E')).flatMap(b => b.footprint);
export const MAP_BOUNDS = {
  x1: Math.min(...epts.map(p => p[0])) - 12,
  x2: Math.max(...epts.map(p => p[0])) + 16,
  z1: Math.min(...epts.map(p => p[1])) - 6,
  z2: Math.max(...epts.map(p => p[1])) + 16
};
// Outdoors between E1 and E2, just northwest of the water feature.
export const SPAWN = [285, -90];
const waterCenter = centroid(pondPoly);

const plates = [];
for (const b of buildings) {
  for (const lv of b.levels) {
    const level = gameLevelOf(lv.id, lv.y);
    if (level == null) continue;
    let pts = b.footprint;
    // The Node / Forum occupy the low west part of W1. Upper storeys are the east library bar.
    if (b.id === 'W1' && level !== 3 && level !== 9) {
      pts = clipX(b.footprint, 94, null);
      if (pts.length < 3) pts = b.footprint;
    }
    plates.push({
      id: b.id, level, y: LEVEL_Y[level], pts, storey: lv.id,
      corridors: lv.corridors || [], spaces: lv.spaces || [], walls: []
    });
  }
}
function topOf(b) {
  const ys = b.levels.filter(l => !String(l.id).includes('M')).map(l => l.y + SHIFT);
  return Math.max(...ys) + 3.2;
}
const shellDefs = [];
for (const b of buildings) {
  if (b.id === 'W1') {
    const tall = clipX(b.footprint, 94, null), low = clipX(b.footprint, null, 94);
    if (tall.length >= 3) shellDefs.push({ id: 'W1', pts: tall, y0: 0.12, y1: topOf(b), label: 'W1' });
    if (low.length >= 3) shellDefs.push({ id: 'W1', pts: low, y0: 0.12, y1: 12.8, open: true, base: 8, label: 'The Node' });
  } else if (b.id === 'E4') shellDefs.push({ id: 'E4', pts: b.footprint, y0: 0.12, y1: 5.2, open: true, base: 0, label: 'Foodgle' });
  else if (b.id === 'E1') {
    shellDefs.push({ id: 'E1', pts: clipX(b.footprint, null, 235), y0: 0.12, y1: topOf(b), label: 'E1' });
    shellDefs.push({ id: 'E1', pts: clipX(b.footprint, 235, null), y0: 8, y1: topOf(b), open: true, base: 0, label: 'Court entrance' });
  }
  else if (b.id === 'E6') {
    // The explicit outdoor forecourt takes precedence over the coarse E6 envelope.
    for (const pts of outsidePieces(b.footprint, courtPoly)) shellDefs.push({ id: 'E6', pts, y0: 0.12, y1: 8, label: '' });
    shellDefs.push({ id: 'E6', pts: b.footprint, y0: 8, y1: topOf(b), label: 'E6' });
  }
  else shellDefs.push({ id: b.id, pts: b.footprint, y0: 0.12, y1: topOf(b), label: b.id });
}

export const FLOOR_AREAS = Object.fromEntries(FLOORS.map(l => [l, []]));
export const FLOOR_OBSTACLES = Object.fromEntries(FLOORS.map(l => [l, []]));
const outdoor = Object.fromEntries(FLOORS.map(l => [l, []]));
const visuals = [];
const landings = [];

function addWalk(level, poly, asOutdoor = false) {
  if (!poly || poly.length < 3 || Math.abs(polygonArea(poly)) < 1) return;
  FLOOR_AREAS[level].push(poly);
  if (asOutdoor) outdoor[level].push(poly);
}
function addRibbon(level, line, width, style, asOutdoor) {
  const quads = [];
  for (let i = 1; i < line.length; i++) {
    const quad = corridor(line[i - 1], line[i], width);
    if (!quad) continue;
    quads.push(quad);
    addWalk(level, quad, asOutdoor);
  }
  if (quads.length) visuals.push({ level, quads, style });
  return quads;
}

for (const plate of plates) {
  if (plate.level === 2) continue;
  for (const quad of cover(plate.pts)) addWalk(plate.level, quad, false);
}
for (const level of FLOORS) {
  const group = plates.filter(p => p.level === level);
  if (level === 2 || !group.length) continue;
  for (const plate of group) {
    for (const spine of plate.corridors) {
      const line = (spine.polyline || []).map(p => [p[0], p[1]]);
      for (let i = 1; i < line.length; i++) {
        const mid = [(line[i - 1][0] + line[i][0]) / 2, (line[i - 1][1] + line[i][1]) / 2];
        if (!group.some(p => inside(mid, p.pts))) continue;
        addWalk(level, corridor(line[i - 1], line[i], Math.max(spine.width || 5, 5.5)), false);
      }
    }
  }
}

addWalk(3, nodePoly, true);
addWalk(3, greenPoly, true);
visuals.push({ level: 3, quads: [greenPoly], style: 'green' });
const podium = { level: 3, quads: [greenPoly], style: 'podium' };
visuals.push(podium);
addRibbon(3, boulevard.polyline.map(p => [p[0], p[1]]), Math.max(boulevard.width || 8, 8), 'path', true);
addRibbon(3, heritage.polyline.map(p => [p[0], p[1]]), Math.max(heritage.width || 6, 6), 'path', true);

const BRIDGES = {
  W2: { level: 6, from: 'W1', to: 'W3', style: 'span' },
  W4: { level: 6, from: 'W3', to: 'W5', style: 'span' },
  'W5-W6': { level: 6, from: 'W5', to: 'W6', style: 'span' },
  'W1-N': { level: 3, from: 'W1', to: null, style: 'link' },
  LANDBRIDGE: { level: 3, from: 'W1', to: 'E2', style: 'link' },
  'E1-E2': { level: 3, from: 'E1', to: 'E2', style: 'link' },
  'E1-E6': { level: 7, from: 'E1', to: 'E6', style: 'span' },
  'E6-E5': { level: 7, from: 'E6', to: 'E5', style: 'span' }
};
const bridgeLabels = [];
for (const bridge of layout.bridges) {
  const meta = BRIDGES[bridge.id];
  if (!meta) continue;
  const fromPlate = plates.find(p => p.id === meta.from && p.level === meta.level);
  const toPlate = meta.to ? plates.find(p => p.id === meta.to && p.level === meta.level) : null;
  const line = bridge.polyline.map(p => [p[0], p[1]]);
  line[0] = pullInto(line[0], fromPlate ? fromPlate.pts : byId[meta.from].footprint, 14);
  if (toPlate) line[line.length - 1] = pullInto(line[line.length - 1], toPlate.pts, 14);
  else if (bridge.id === 'W1-N') line[line.length - 1] = nearestOnLine(boulevard.polyline.map(p => [p[0], p[1]]), line[line.length - 1]);
  landings.push({ id: meta.from, level: meta.level, x: line[0][0], z: line[0][1] });
  if (meta.to) landings.push({ id: meta.to, level: meta.level, x: line.at(-1)[0], z: line.at(-1)[1] });
  addRibbon(meta.level, line, Math.max(bridge.width || 4, 6), meta.style, true);
  const mid = line[Math.floor(line.length / 2)];
  if (bridge.id === 'LANDBRIDGE' || bridge.id === 'W2') bridgeLabels.push({ text: bridge.id === 'W2' ? 'W2 bridge' : 'Landbridge', x: mid[0], z: mid[1], y: LEVEL_Y[meta.level] + 4.2 });
}

for (const plate of plates) {
  if (plate.level === 2) continue;
  const outs = outdoor[plate.level] || [];
  const c = interiorPoint(plate.pts);
  const cands = [];
  for (let i = 0; i < plate.pts.length; i++) {
    const a = plate.pts[i], b = plate.pts[(i + 1) % plate.pts.length];
    const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    for (const out of outs) {
      const q = closestOnPoly(out, mid);
      const d = Math.hypot(q[0] - mid[0], q[1] - mid[1]);
      if (d > 0.8 && d < 16) cands.push({ d, mid, q });
    }
  }
  cands.sort((a, b) => a.d - b.d);
  const used = [];
  for (const cand of cands) {
    if (used.some(u => Math.hypot(u.q[0] - cand.q[0], u.q[1] - cand.q[1]) < 12)) continue;
    const dx = c[0] - cand.mid[0], dz = c[1] - cand.mid[1], len = Math.hypot(dx, dz) || 1;
    const inner = [cand.mid[0] + dx / len * 8, cand.mid[1] + dz / len * 8];
    if (!inside(inner, plate.pts)) continue;
    addWalk(plate.level, corridor(inner, cand.q, 8), false);
    used.push(cand);
    if (used.length >= 2) break;
  }
}

export const ROOMS = [];
for (const plate of plates) {
  for (const s of plate.spaces) {
    const poly = dedupe((s.polygon || []).map(p => [p[0], p[1]]));
    const center = s.center ? [s.center[0], s.center[1]] : (poly.length ? centroid(poly) : null);
    if (!center) continue;
    const area = poly.length >= 3 ? poly : rect(center[0], center[1], s.size?.[0] || 8, s.size?.[1] || 8);
    ROOMS.push({ id: s.id, building: plate.id, level: plate.level, name: shortName(s.name), x: center[0], z: center[1], area, kind: s.kind || 'room' });
    const roomArea = Math.abs(polygonArea(area));
    if (plate.level !== 2 && convex(area) && roomArea > 6 && roomArea < 4000) addWalk(plate.level, area, false);
  }
}

export const LIFTS = [];
function addShaft(group, buildingId, raw, levels, titles) {
  for (const level of levels) {
    const plate = plates.find(p => p.id === buildingId && p.level === level);
    const poly = plate ? plate.pts : byId[buildingId].footprint;
    const p = snapInside(raw, poly);
    const c = interiorPoint(poly);
    const angle = Math.atan2(c[0] - p[0], c[1] - p[1]);
    LIFTS.push({ id: `${group}${level}`, level, p, angle, title: titles[level], group, building: buildingId });
    if (level !== 2) addWalk(level, rect(p[0], p[1], 7, 7), false);
  }
}
addShaft('B', 'W1', [106.2, -143.1], [9, 3, 4, 5, 6, 7, 8], {
  9: 'L1 · Forum', 3: 'L2 · The Node', 4: 'L3 · W1', 5: 'L4 · W1', 6: 'L5 · Library / W2', 7: 'L6 · W1', 8: 'L7 · W1'
});
addShaft('D', 'W3', [49.6, 86.2], [3, 4, 5, 6, 7, 8], {
  3: 'L2 · Food court', 4: 'L3 · W3 labs', 5: 'L4 · W3', 6: 'L5 · W3 / W2', 7: 'L6 · W3', 8: 'L7 · W3'
});
addShaft('E', 'E1', [239.1, -66], [2, 3, 5, 6, 7, 8], {
  2: 'L1 · E1 lobby', 3: 'L2 · E1', 5: 'L3 · E1', 6: 'L4 · E1', 7: 'L5 · E1 bridge', 8: 'L6 · E1'
});
addShaft('G', 'E2', [280.6, -125.5], [2, 3, 5, 6, 7, 8], {
  2: 'L1 · E2', 3: 'L2 · E2 / landbridge', 5: 'L3 · E2', 6: 'L4 · E2', 7: 'L5 · E2', 8: 'L6 · E2'
});
addShaft('F', 'E6', [295.8, -87.8], [3, 5, 6, 7, 8], {
  3: 'L2 · E6', 5: 'L3 · E6', 6: 'L4 · E6', 7: 'L5 · E6 bridge', 8: 'L6 · E6'
});
addShaft('H', 'E5', [380.6, -32.8], [2, 3, 5, 6, 7, 8], {
  2: 'L1 · E5 labs', 3: 'L2 · E5', 5: 'L3 · E5', 6: 'L4 · E5', 7: 'L5 · E5 bridge', 8: 'L6 · E5'
});

// Keep the continuous floor underneath; room partitions leave the mapped circulation open.
for (const plate of plates) {
  plate.partitions = []; plate.routes = [];
  if (plate.y < 8 || (plate.id === 'W1' && plate.level === 3)) continue;
  for (const spine of plate.corridors) {
    const line = spine.polyline || [];
    for (let i = 1; i < line.length; i++) {
      const route = corridor(line[i - 1], line[i], Math.max(6, spine.width || 6));
      if (route) plate.routes.push(route);
    }
  }
  const lift = LIFTS.find(d => d.building === plate.id && d.level === plate.level);
  const center = interiorPoint(plate.pts);
  if (lift) {
    const route = corridor(lift.p, center, 6);
    if (route) plate.routes.push(route);
    plate.routes.push(rect(lift.p[0], lift.p[1], 9, 9));
  }
  for (const room of ROOMS.filter(r => r.building === plate.id && r.level === plate.level)) {
    if (['plaza_indoor', 'event_plaza', 'terrace'].includes(room.kind)) continue;
    const at = pullInto([room.x, room.z], plate.pts, 2);
    const route = corridor(center, at, 6);
    if (route) plate.routes.push(route);
    let walls = wallPieces(room.area, room.area.map((_, edge) => ({ edge, u: 0.5 })), 3.6);
    walls = openWallPieces(walls, plate.pts, true);
    plate.partitions.push(...walls);
  }
  for (const route of plate.routes) plate.partitions = openWallPieces(plate.partitions, route);
  FLOOR_OBSTACLES[plate.level].push(...plate.partitions.map(([a, b]) => thicken(a, b, 1.4)));
}

const safeList = {};
const buckets = {};
function freezeWalk() {
  for (const level of FLOORS) {
    const list = [];
    const map = new Map();
    for (const poly of FLOOR_AREAS[level]) {
      if (!poly || poly.length < 3) continue;
      let inner;
      try { inner = inset(poly, 0.55); } catch { continue; }
      if (!inner || inner.length < 3 || !inner.every(p => Number.isFinite(p[0]) && Number.isFinite(p[1]))) continue;
      if (Math.abs(polygonArea(inner)) < 0.8) continue;
      const b = boundsOf(inner);
      list.push(b);
      for (let ix = Math.floor(b.x1 / 16); ix <= Math.floor(b.x2 / 16); ix++) {
        for (let iz = Math.floor(b.z1 / 16); iz <= Math.floor(b.z2 / 16); iz++) {
          const key = `${ix},${iz}`;
          if (!map.has(key)) map.set(key, []);
          map.get(key).push(b);
        }
      }
    }
    safeList[level] = list;
    buckets[level] = map;
  }
}
freezeWalk();

function polysNear(level, x, z, reach = 1) {
  const map = buckets[level];
  if (!map) return [];
  const ix = Math.floor(x / 16), iz = Math.floor(z / 16), out = [];
  for (let dx = -reach; dx <= reach; dx++) for (let dz = -reach; dz <= reach; dz++) {
    const list = map.get(`${ix + dx},${iz + dz}`);
    if (list) out.push(...list);
  }
  return out;
}
export function floorWalkable(level, x, z) {
  let on = false;
  for (const b of polysNear(level, x, z, 1)) {
    if (x < b.x1 || x > b.x2 || z < b.z1 || z > b.z2) continue;
    const q = project({ x, z }, b.pts);
    if (Math.hypot(q[0] - x, q[1] - z) < 1e-6) { on = true; break; }
  }
  if (!on) return false;
  return !FLOOR_OBSTACLES[level].some(pts => inside([x, z], pts));
}
export function clampFloor(level, p, previous) {
  const all = safeList[level];
  if (!all?.length) return;
  let best = null, dist = Infinity;
  const scan = list => {
    for (const b of list) {
      const q = project(p, b.pts);
      const d = (q[0] - p.x) ** 2 + (q[1] - p.z) ** 2;
      if (d < dist) { dist = d; best = q; }
    }
  };
  scan(polysNear(level, p.x, p.z, 1));
  if (!best || dist > 4) scan(all);
  if (!best) return;
  p.x = best[0]; p.z = best[1];
  if (!floorWalkable(level, p.x, p.z)) {
    const fallback = previous && floorWalkable(level, previous.x, previous.z) ? [previous.x, previous.z] : LIFTS.find(d => d.level === level).p;
    p.x = fallback[0]; p.z = fallback[1];
  }
  p.y = floorY(level);
}
export const roomAt = (level, x, z) => ROOMS.find(r => r.level === level && inside([x, z], r.area));

const SEAT_AT = {
  3: ['E1-lt160', 'E6-amph', 'W1-node', 'W3-foodcourt'],
  4: ['W5-anat', 'W3-biolabs', 'W3-chemlabs'],
  5: ['W3-skyterr4'],
  6: ['W1-library', 'W1-eventhall', 'W3-rp']
};
for (const level of [3, 4, 5, 6]) {
  let room = null;
  for (const id of SEAT_AT[level]) {
    const found = ROOMS.find(r => r.id === id && r.level === level && floorWalkable(level, r.x, r.z));
    if (found) { room = found; break; }
  }
  if (!room) room = ROOMS.find(r => r.level === level && floorWalkable(level, r.x, r.z));
  if (room) room.seat = [room.x, room.z];
  else {
    const spot = LIFTS.find(d => d.level === level && d.group === 'B').p;
    ROOMS.unshift({ level, name: 'Seat', x: spot[0], z: spot[1], area: rect(spot[0], spot[1], 4, 4), seat: [spot[0], spot[1]] });
  }
}
for (const level of [3, 4, 5, 6, 7, 8]) {
  for (const group of ['B', 'D']) {
    if (!LIFTS.some(d => d.level === level && d.group === group)) throw new Error(`Floor plan is missing lift ${group} on level ${level}`);
  }
}

const groundDoors = [];
const groundColliders = [pondPoly];
for (const b of buildings) {
  if (!b.id.startsWith('E')) continue;
  const peri = b.footprint.reduce((s, a, i) => {
    const c = b.footprint[(i + 1) % b.footprint.length];
    return s + Math.hypot(c[0] - a[0], c[1] - a[1]);
  }, 0);
  const doors = doorsOn(b.footprint, [SPAWN, waterCenter], peri > 260 ? 2 : 1);
  let walls = wallPieces(b.footprint, doors).filter(([a, c]) => b.id !== 'E4' && (b.id !== 'E1' || (a[0] < 235 && c[0] < 235)));
  if (b.id === 'E6') walls = openWallPieces(walls, courtPoly);
  for (const [a, c] of walls) groundColliders.push(thicken(a, c, 0.55));
  const plate = plates.find(p => p.id === b.id && p.level === 2);
  if (plate) plate.walls = walls;
  for (const d of doors) groundDoors.push(d);
}
for (const plate of plates) {
  if (plate.level === 2) continue;
  const hits = landings.filter(l => l.id === plate.id && l.level === plate.level);
  const doors = [];
  for (const t of hits) {
    let best = null;
    for (let i = 0; i < plate.pts.length; i++) {
      const a = plate.pts[i], b = plate.pts[(i + 1) % plate.pts.length];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len < 8) continue;
      const dx = b[0] - a[0], dz = b[1] - a[1];
      const u = Math.max(0.12, Math.min(0.88, ((t.x - a[0]) * dx + (t.z - a[1]) * dz) / (dx * dx + dz * dz || 1)));
      const p = segmentPoint(a, b, u);
      const d = Math.hypot(p[0] - t.x, p[1] - t.z);
      if (d < 18 && (!best || d < best.d)) best = { d, edge: i, u, x: p[0], z: p[1] };
    }
    if (best && !doors.some(d => d.edge === best.edge)) doors.push(best);
  }
  plate.walls = wallPieces(plate.pts, doors).filter(([a, b]) => !(plate.id === 'W1' && [3, 9].includes(plate.level) && (a[0] < 94 || b[0] < 94)));
}

export function buildingAt(x, z) {
  if (inside([x, z], nodePoly)) return 'W1';
  return FOOTPRINTS.find(f => inside([x, z], f.pts))?.name ?? null;
}

const shells = [];
const interiors = {};
const bridgeRoofs = [];

export function setViewLevel(level, building = null) {
  for (const shell of shells) shell.visible = !(building && shell.userData.name === building
    && (!shell.userData.floorDeck || floorY(level) < floorY(shell.userData.floorDeck)));
  for (const [id, group] of Object.entries(interiors)) {
    const open = id === building;
    group.visible = open;
    if (!open) continue;
    for (const [lv, g] of Object.entries(group.userData.levels)) g.visible = floorY(Number(lv)) <= floorY(level);
  }
  for (const roof of bridgeRoofs) roof.visible = !(roof.userData.level === level && !building);
}

function extrude(pts, height, material, y = 0) {
  const clean = dedupe(pts);
  if (clean.length < 3 || height <= 0) return null;
  const shape = new THREE.Shape(clean.map(([x, z]) => new THREE.Vector2(x, -z)));
  const geo = new THREE.ExtrudeGeometry(shape, { depth: height, bevelEnabled: false });
  geo.rotateX(-Math.PI / 2);
  const mesh = new THREE.Mesh(geo, material);
  mesh.position.y = y;
  return mesh;
}
function lambert(color) {
  return new THREE.MeshLambertMaterial({ color, side: THREE.DoubleSide });
}
function labelSprite(text, x, y, z, scale = 16) {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 512; canvas.height = 128;
  const g = canvas.getContext('2d');
  g.fillStyle = 'rgba(23,32,42,0.8)';
  g.fillRect(12, 24, 488, 80);
  g.fillStyle = '#fff';
  g.font = 'bold 52px sans-serif';
  const textWidth = g.measureText(text).width;
  if (textWidth > 460) g.font = `bold ${Math.floor(52 * 460 / textWidth)}px sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, 256, 64);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
  sprite.position.set(x, y, z);
  sprite.scale.set(scale, scale * 0.25, 1);
  return sprite;
}
function instancedBoxes(parent, items, material, building) {
  if (!items.length) return;
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), material, items.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  items.forEach((item, i) => {
    p.set(item.x, item.y, item.z);
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), item.ry || 0);
    s.set(item.sx, item.sy, item.sz);
    mesh.setMatrixAt(i, m.compose(p, q, s));
  });
  mesh.userData.building = !!building;
  parent.add(mesh);
}
function wallItems(pieces, y, h, t) {
  return pieces.map(([a, b]) => {
    const dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz);
    return { x: (a[0] + b[0]) / 2, y: y + h / 2, z: (a[1] + b[1]) / 2, sx: Math.max(len, 0.2), sy: h, sz: t, ry: -Math.atan2(dz, dx) };
  });
}

export function buildWorld(scene) {
  const colliders = groundColliders.slice();
  const models = [];
  shells.length = 0;
  bridgeRoofs.length = 0;
  for (const key of Object.keys(interiors)) delete interiors[key];

  const terrain = new THREE.Mesh(new THREE.PlaneGeometry(1800, 1800), lambert('#c2bbb0'));
  terrain.rotation.x = -Math.PI / 2;
  terrain.position.set(80, 0, -40);
  terrain.receiveShadow = true;
  scene.add(terrain);

  const courtShape = rect((MAP_BOUNDS.x1 + MAP_BOUNDS.x2) / 2, (MAP_BOUNDS.z1 + MAP_BOUNDS.z2) / 2, MAP_BOUNDS.x2 - MAP_BOUNDS.x1, MAP_BOUNDS.z2 - MAP_BOUNDS.z1);
  const court = extrude(courtShape, 0.04, pavingMaterial(), -0.02);
  if (court) { court.receiveShadow = true; scene.add(court); }
  for (const [poly, y, mat] of [[parkPoly, 0.01, lambert('#789263')], [courtPoly, 0.07, pavingMaterial()], [nodePoly, 8.08, pavingMaterial()]]) {
    const surface = extrude(poly, 0.08, mat, y - 0.08);
    if (surface) {
      if (y > 1) { surface.userData = { name: 'W1', building: true, floorDeck: 3 }; shells.push(surface); }
      surface.receiveShadow = true; scene.add(surface);
    }
  }
  const lawn = extrude(lawnPoly, 0.06, lambert('#7da86a'), 0.02);
  if (lawn) { lawn.receiveShadow = true; scene.add(lawn); }
  const water = extrude(pondPoly, 0.08, lambert('#6ea3b4'), 0.01);
  if (water) scene.add(water);
  if (courtPaths) addRibbonVisual(scene, courtPaths.polyline.map(p => [p[0], p[1]]), Math.max(courtPaths.width || 4, 4), 0.05, '#e4dccf');
  if (road) addRibbonVisual(scene, road.polyline.map(p => [p[0], p[1]]), 14, 0.02, '#6d7176');

  const deckMat = lambert('#cfc8bc'), spanMat = lambert('#d5d8db'), railMat = lambert('#7a1f17'), grassMat = lambert('#7da86a'), podiumMat = lambert('#b7b1a6');
  for (const visual of visuals) {
    const y = LEVEL_Y[visual.level] ?? 8;
    if (visual.style === 'podium') {
      const mesh = extrude(visual.quads[0], 7.7, podiumMat, 0);
      if (mesh) { mesh.receiveShadow = true; mesh.castShadow = true; scene.add(mesh); }
      continue;
    }
    const mat = visual.style === 'green' ? grassMat : visual.style === 'span' ? spanMat : deckMat;
    const top = visual.style === 'green' ? y : y;
    const thick = visual.style === 'green' ? 0.25 : 0.22;
    const base = visual.style === 'green' ? 7.75 : top - thick;
    for (const quad of visual.quads) {
      const mesh = extrude(quad, visual.style === 'green' ? 0.25 : thick, mat, visual.style === 'green' ? base : top - thick);
      if (!mesh) continue;
      mesh.receiveShadow = true;
      scene.add(mesh);
      if (visual.style === 'span' || visual.style === 'link') {
        instancedBoxes(scene, wallItems([[quad[1], quad[2]], [quad[3], quad[0]]], top, 1.05, 0.12), railMat, false);
      }
      if (visual.style === 'span') {
        const roof = extrude(quad, 0.1, railMat, top + 3.05);
        if (roof) { roof.userData.level = visual.level; roof.userData.building = false; bridgeRoofs.push(roof); scene.add(roof); }
      }
    }
  }

  const shellMat = {};
  for (const def of shellDefs) {
    shellMat[def.id] ||= lambert(SHELL_COLOR[def.id] || '#ddd6cc');
    // Open frontages keep their canopy/upper block in the same building cutaway.
    const bottom = def.open ? (def.id === 'E1' ? def.y0 : def.y1 - 0.35) : def.y0;
    const mesh = extrude(def.pts, def.y1 - bottom, shellMat[def.id], bottom);
    if (def.open) {
      const columns = [];
      const edge = inset(def.pts, 1.8);
      for (let i = 0; i < edge.length; i++) {
        const a = edge[i], b = edge[(i + 1) % edge.length];
        const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 14));
        for (let j = 0; j < n; j++) {
          const [x, z] = segmentPoint(a, b, j / n);
          if (def.id === 'E1' && x < 237) continue;
          if (LIFTS.some(d => d.building === def.id && Math.hypot(x - d.p[0], z - d.p[1]) < 4)) continue;
          columns.push({ x, z, y: (bottom + def.base) / 2, sx: 0.55, sy: bottom - def.base, sz: 0.55 });
          if (def.base === 0) colliders.push(rect(x, z, 0.65, 0.65));
        }
      }
      const columnHost = def.base > 1 ? new THREE.Group() : scene;
      if (columnHost !== scene) { columnHost.userData = { name: def.id, floorDeck: 3 }; shells.push(columnHost); scene.add(columnHost); }
      instancedBoxes(columnHost, columns, lambert('#dad2bf'), false);
      const base = extrude(def.pts, 0.12, pavingMaterial(), def.base + 0.02);
      if (base) {
        if (def.base > 1) { base.userData = { name: def.id, building: true, floorDeck: 3 }; shells.push(base); }
        base.receiveShadow = true; scene.add(base);
      }
    }
    if (!mesh) continue;
    mesh.userData.name = def.id;
    mesh.userData.building = true;
    mesh.castShadow = mesh.receiveShadow = true;
    shells.push(mesh);
    scene.add(mesh);
    const at = interiorPoint(def.pts);
    const sprite = def.label && labelSprite(def.label, at[0], def.y1 + 3.5, at[1], def.label.length > 6 ? 18 : 12);
    if (sprite) scene.add(sprite);
  }

  const floorMat = {}, wallMat = lambert('#c9c1b4'), roomMat = {}, corridorMat = lambert('#f6f0df');
  function levelGroup(id, level) {
    if (!interiors[id]) {
      const g = new THREE.Group();
      g.name = `${id} interior`;
      g.visible = false;
      g.userData.levels = {};
      interiors[id] = g;
      scene.add(g);
    }
    const host = interiors[id];
    if (!host.userData.levels[level]) {
      const sub = new THREE.Group();
      host.userData.levels[level] = sub;
      host.add(sub);
    }
    return host.userData.levels[level];
  }
  for (const plate of plates) {
    const host = levelGroup(plate.id, plate.level);
    floorMat[plate.id] ||= lambert(FLOOR_TINT[plate.id] || '#efe8de');
    const top = plate.level === 2 ? 0.06 : plate.y;
    const slab = extrude(plate.pts, 0.28, floorMat[plate.id], top - 0.28);
    if (slab) { slab.userData.building = true; slab.receiveShadow = true; host.add(slab); }
    instancedBoxes(host, wallItems(plate.walls, top, 1.15, 0.4), wallMat, true);
    instancedBoxes(host, wallItems(plate.partitions, top, 1.15, 0.3), wallMat, true);
    const pole = LIFTS.filter(d => d.building === plate.id && d.level === plate.level);
    for (const d of pole) {
      const ring = new THREE.Mesh(new THREE.RingGeometry(2.8, 3.25, 48), lambert('#397d8a'));
      ring.rotation.x = -Math.PI / 2; ring.position.set(d.p[0], top + 0.19, d.p[1]); host.add(ring);
      const sign = labelSprite('LIFT ' + d.group, d.p[0], top + 2.8, d.p[1], 3.5);
      if (sign) host.add(sign);
    }
  }
  const roomLayers = new Map();
  for (const room of ROOMS) {
    const plate = plates.find(p => p.level === room.level && p.id === room.building);
    if (!plate) continue;
    const group = levelGroup(plate.id, plate.level);
    const key = room.kind || 'room';
    roomMat[key] ||= lambert(ROOM_COLOR[key] || ROOM_COLOR.room);
    const layerKey = `${plate.id}:${plate.level}`, layer = roomLayers.get(layerKey) || 0;
    roomLayers.set(layerKey, layer + 1);
    const top = (plate.level === 2 ? 0.08 : plate.y + 0.02) + layer * 0.003;
    if (['W1-node', 'E4-foodgle', 'E1-lobby'].includes(room.id)) continue;
    for (const piece of clippedFloor(room.area, plate.pts)) {
      const decal = extrude(piece, 0.035, roomMat[key], top);
      if (decal) group.add(decal);
    }
    if (plate.y >= 8 && !(plate.id === 'W1' && plate.level === 3)) {
      const at = pullInto([room.x, room.z], plate.pts, 2);
      const sign = labelSprite(room.name, at[0], plate.y + 1.8, at[1], 10);
      if (sign) group.add(sign);
    }
  }

  for (const plate of plates) for (const route of plate.routes) {
    for (const piece of clippedFloor(route, plate.pts)) {
      const strip = extrude(piece, 0.015, corridorMat, plate.y + 0.10);
      if (strip) { strip.receiveShadow = true; levelGroup(plate.id, plate.level).add(strip); }
    }
  }

  instancedBoxes(scene, groundDoors.flatMap(door => {
    const len = door.len, c = door.u * len;
    return [c - 7, c + 7].map(dist => {
      const u = Math.max(0, Math.min(1, dist / len));
      const p = segmentPoint(door.a, door.b, u);
      return { x: p[0], y: 1.35, z: p[1], sx: 0.4, sy: 2.7, sz: 0.4 };
    });
  }), railMat, false);

  const courtLabel = labelSprite('Campus Court', waterCenter[0], 6, waterCenter[1], 22);
  if (courtLabel) scene.add(courtLabel);
  const greenAt = centroid(greenPoly);
  const greenLabel = labelSprite('Campus Green', greenAt[0], 12, greenAt[1], 20);
  if (greenLabel) scene.add(greenLabel);
  for (const item of bridgeLabels) {
    const sprite = labelSprite(item.text, item.x, item.y, item.z, 18);
    if (sprite) scene.add(sprite);
  }

  plazaFurniture(scene, models, colliders, courtPoly, 0, null);
  const nodeFurniture = new THREE.Group(), nodeModels = [];
  nodeFurniture.userData = { name: 'W1', floorDeck: 3 };
  shells.push(nodeFurniture); scene.add(nodeFurniture);
  plazaFurniture(nodeFurniture, nodeModels, colliders, nodePoly, 8.16, 'W1');
  instanceModels(nodeFurniture, nodeModels);
  plazaFurniture(scene, models, colliders, byId.E4.footprint, 0.16, 'E4');
  plazaFurniture(scene, models, colliders, clipX(byId.E1.footprint, 235, null), 0.16, 'E1');
  plant(models, colliders, greenPoly, 8, 18, 0x51a7c0de);
  plant(models, colliders, lawnPoly, 0, 8, 0x0e5a11);
  const furniture = new THREE.Group();
  scene.add(furniture);
  instanceModels(furniture, models);
  scene.userData.modelsReady = Promise.all([furniture.userData.modelsReady, nodeFurniture.userData.modelsReady]);
  scene.userData.modelsReady.catch(error => console.error('Campus furniture loading failed', error));

  return { colliders, inside };
}

function addRibbonVisual(scene, line, width, y, color) {
  const mat = lambert(color);
  for (let i = 1; i < line.length; i++) {
    const quad = corridor(line[i - 1], line[i], width);
    const mesh = quad && extrude(quad, 0.05, mat, y);
    if (mesh) { mesh.receiveShadow = true; scene.add(mesh); }
  }
}
function clippedFloor(poly, footprint) {
  const contour = footprint.map(([x, z]) => new THREE.Vector2(x, z));
  return THREE.ShapeUtils.triangulateShape(contour, []).flatMap(indices => {
    let piece = poly;
    const triangle = indices.map(i => footprint[i]), sign = Math.sign(polygonArea(triangle));
    for (let i = 0; i < 3 && piece.length >= 3; i++) {
      const a = triangle[i], b = triangle[(i + 1) % 3];
      const side = p => sign * ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]));
      piece = clipHalf(piece, p => side(p) >= 0, (p, q) => segmentPoint(p, q, side(p) / (side(p) - side(q))));
    }
    return piece.length >= 3 && Math.abs(polygonArea(piece)) > 0.05 ? [piece] : [];
  });
}

function pavingMaterial() {
  if (typeof document === 'undefined') return lambert('#c8bba5');
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const g = canvas.getContext('2d');
  g.fillStyle = '#a69c8e'; g.fillRect(0, 0, 256, 256);
  const colors = ['#d1c5ae', '#c4b9a4', '#d9cdb7', '#cbbfa9'];
  for (let row = 0; row < 4; row++) for (let col = -1; col < 4; col++) {
    g.fillStyle = colors[(row * 3 + col + 4) % colors.length];
    g.fillRect(col * 128 + (row % 2) * 64 + 1, row * 64 + 1, 126, 62);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  // Extruded horizontal faces use world metres as UVs: one repeat is four metres.
  texture.repeat.set(0.25, 0.25);
  texture.anisotropy = 4;
  return new THREE.MeshLambertMaterial({ map: texture, side: THREE.DoubleSide });
}

function plazaFurniture(scene, models, colliders, poly, y, building) {
  const bounds = boundsOf(poly), center = interiorPoint(poly);
  let n = 0;
  for (let z = bounds.z1 + 6; z < bounds.z2 - 4; z += 11) {
    for (let x = bounds.x1 + 6; x < bounds.x2 - 4; x += 11) {
      if (!rect(x, z, 6, 6).every(p => inside(p, poly))) continue;
      if (!building && (FOOTPRINTS.some(f => f.name !== 'E6' && inside([x, z], f.pts)) || inside([x, z], pondPoly))) continue;
      if (LIFTS.some(d => Math.abs(floorY(d.level) - y) < 1 && Math.hypot(x - d.p[0], z - d.p[1]) < 6)) continue;
      // Leave an uninterrupted central route and room around the spawn.
      if (Math.abs(x - center[0]) < 3 || Math.hypot(x - SPAWN[0], z - SPAWN[1]) < 7) continue;
      const type = n++ % 4;
      let w = 1, d = 1;
      if (type === 0) {
        models.push({ model: 'tableRound', x, y, z, h: 0.8, w: 1.4, d: 1.4 });
        for (const [dx, dz] of [[1.2, 0], [-1.2, 0], [0, 1.2], [0, -1.2]]) {
          models.push({ model: 'chair', x: x + dx, y, z: z + dz, h: 0.85, w: 0.5, d: 0.5, rotation: Math.atan2(-dx, -dz) });
        }
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 2.8, 8), lambert('#65594b'));
        pole.position.set(x, y + 1.4, z); scene.add(pole);
        const umbrella = new THREE.Mesh(new THREE.ConeGeometry(2.1, 0.55, 8), lambert(n % 2 ? '#b66a48' : '#e0d8bb'));
        umbrella.position.set(x, y + 2.8, z); umbrella.castShadow = true;
        umbrella.userData.name = building;
        // Small parasols follow the building cutaway, but never pull the camera toward the head.
        if (building) shells.push(umbrella);
        scene.add(umbrella); w = d = 3.2;
      } else if (type === 1) {
        models.push({ model: 'bench', x, y, z, h: 0.9, w: 2.4, d: 0.65 });
        models.push({ kit: 'nature', model: 'plant_bushLarge', x, y, z: z + 1.1, h: 0.85, w: 2.4, d: 0.7 });
        w = 2.6; d = 3;
      } else if (type === 2) {
        models.push({ model: 'lampRoundFloor', x, y, z, h: 4, w: 0.75, d: 0.75 });
      } else {
        models.push({ kit: 'nature', model: 'tree_oak', x, y, z, h: 4.8, radius: 2.4 });
        const planter = extrude(rect(x, z, 2.4, 2.4), 0.35, lambert('#9a9781'), y);
        if (planter) { planter.receiveShadow = true; scene.add(planter); }
        w = d = 2.5;
      }
      if (y < 1) colliders.push(rect(x, z, w, d));
    }
  }
}

function plant(models, colliders, poly, y, count, seedStart) {
  const { x1, x2, z1, z2 } = boundsOf(poly);
  let seed = seedStart;
  const rand = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  const spots = [];
  for (let i = 0; i < count * 40 && spots.length < count; i++) {
    const x = x1 + rand() * (x2 - x1), z = z1 + rand() * (z2 - z1);
    if (!inside([x, z], poly) || FOOTPRINTS.some(f => inside([x, z], f.pts))) continue;
    if (Math.hypot(x - SPAWN[0], z - SPAWN[1]) < 8 || spots.some(s => Math.hypot(s[0] - x, s[1] - z) < 7)) continue;
    spots.push([x, z]);
    models.push({ kit: 'nature', model: spots.length % 3 ? 'tree_detailed' : 'tree_palmTall', x, y, z, h: 4.5 + rand() * 2, radius: 2.4 });
    models.push({ kit: 'nature', model: 'plant_bush', x: x + 1, y, z, h: 0.7, w: 1.1, d: 1.1 });
    if (y < 1) colliders.push(rect(x + 0.4, z, 2, 1.3));
  }
}

export function collide(p, colliders, r = 0.6, bounds = true) {
  for (let pass = 0; pass < 3; pass++) {
    for (const pts of colliders) {
      const contained = inside([p.x, p.z], pts);
      let best = null;
      for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
        const [ax, az] = pts[j], [bx, bz] = pts[i], dx = bx - ax, dz = bz - az;
        const t = Math.max(0, Math.min(1, ((p.x - ax) * dx + (p.z - az) * dz) / (dx * dx + dz * dz || 1)));
        const qx = ax + t * dx, qz = az + t * dz, d = Math.hypot(p.x - qx, p.z - qz);
        if (!best || d < best.d) best = { d, qx, qz, dx, dz };
      }
      if (!best || (!contained && best.d >= r)) continue;
      let nx = contained ? best.qx - p.x : p.x - best.qx;
      let nz = contained ? best.qz - p.z : p.z - best.qz;
      let length = Math.hypot(nx, nz);
      if (length < 1e-8) {
        nx = -best.dz; nz = best.dx; length = Math.hypot(nx, nz) || 1;
        if (inside([best.qx + nx / length * 0.01, best.qz + nz / length * 0.01], pts)) { nx = -nx; nz = -nz; }
      }
      p.x = best.qx + nx / length * (r + 0.001);
      p.z = best.qz + nz / length * (r + 0.001);
    }
  }
  if (!bounds) return;
  p.x = Math.max(MAP_BOUNDS.x1 + r, Math.min(MAP_BOUNDS.x2 - r, p.x));
  p.z = Math.max(MAP_BOUNDS.z1 + r, Math.min(MAP_BOUNDS.z2 - r, p.z));
}
