import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const modelCache = new Map();
const modelLoader = new GLTFLoader();
function loadModel(kit, name) {
  const url = `/assets/${kit}/${name}.glb`;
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


// SIT Punggol Campus Heart, simplified. Shapes were traced by hand from the level 2 and
// level 5 plans (pixel coordinates at 0.26 m per pixel), so sizes and positions are close
// to the real campus but not exact. Origin is the middle of Campus Green; north is -z.
const M = 0.16, OX = 1110, OY = 760;
const P = ([px, py]) => [(px - OX) * M, (py - OY) * M];
export const STOREY = 3.6;
const SHELLS = new THREE.Group(), LEVEL_GROUPS = {}, BRIDGE_ROOFS = [];
// Outside (level 2) the shells hide every interior. Indoors, shells and all floors above the player are removed: a cutaway.
// Only the building the player is inside opens up; every other building, and the player on a bridge, sees solid walls.
export function setViewLevel(level, building = null) {
  const indoor = level > 2 && building;
  for (const shell of SHELLS.children) shell.visible = !(indoor && shell.userData.name === building);
  for (const [l, g] of Object.entries(LEVEL_GROUPS)) g.visible = !indoor || Number(l) <= level;
  // On a bridge the solid red roof would hide the player, so drop the roof plate and keep the frame.
  for (const roof of BRIDGE_ROOFS) roof.visible = !(level === 5 && !building);
}
export function buildingAt(x, z) {
  if (inside([x, z], LIBRARY)) return 'W1';
  return BUILDING_OUTLINES.find(f => f.kind !== 'podium' && inside([x, z], f.pts))?.name ?? null;
}
export const UPPER_Y = 4 * STOREY;

function octagon(cx, cy, r) {
  return Array.from({ length: 8 }, (_, i) => [cx + r * Math.cos((i + 0.5) * Math.PI / 4), cy + r * Math.sin((i + 0.5) * Math.PI / 4)]);
}

// kind: tower (academic slab), core (lift/stair tower), hub (W1 Learning Hub, red), annex, podium
const BLOCKS = [
  // W3 (east tower): south wing, east wing, corner core
  { name: 'W3', kind: 'tower', h: 10, pts: [[945, 1020], [1255, 1020], [1255, 1075], [945, 1075]] },
  { name: 'W3', kind: 'tower', h: 10, pts: [[945, 1110], [1255, 1110], [1255, 1170], [945, 1170]] },
  { name: 'W3', kind: 'atrium', h: 9, pts: [[945, 1075], [1255, 1075], [1255, 1110], [945, 1110]] },
  { name: 'W3', kind: 'tower', h: 10, pts: [[1255, 735], [1315, 735], [1325, 1040], [1265, 1040]] },
  { name: 'W3', kind: 'tower', h: 10, pts: [[1370, 740], [1440, 740], [1400, 1075], [1335, 1070]] },
  { name: 'W3', kind: 'atrium', h: 9, pts: [[1315, 735], [1370, 740], [1335, 1070], [1325, 1040]] },
  { name: 'W3', kind: 'core', h: 11, pts: octagon(1305, 1120, 48) },
  // W5 (west tower)
  { name: 'W5', kind: 'tower', h: 10, pts: [[345, 1020], [605, 1020], [605, 1080], [345, 1080]] },
  { name: 'W5', kind: 'tower', h: 10, pts: [[345, 1115], [605, 1115], [605, 1170], [345, 1170]] },
  { name: 'W5', kind: 'atrium', h: 9, pts: [[345, 1080], [605, 1080], [605, 1115], [345, 1115]] },
  { name: 'W5', kind: 'tower', h: 10, pts: [[245, 810], [300, 810], [300, 1060], [245, 1060]] },
  { name: 'W5', kind: 'tower', h: 10, pts: [[340, 810], [395, 810], [395, 1000], [340, 1000]] },
  { name: 'W5', kind: 'atrium', h: 9, pts: [[300, 810], [340, 810], [340, 1060], [300, 1060]] },
  { name: 'W5', kind: 'core', h: 11, pts: octagon(305, 1115, 48) },
  // W6 annex and its ancillary office
  { name: 'W6', kind: 'annex', h: 10, pts: [[435, 580], [478, 580], [458, 770], [415, 770]] },
  { name: 'W6', kind: 'podium', h: 3, pts: [[478, 585], [535, 588], [505, 800], [458, 795]] },
  // W1 Learning Hub (north): angled west slab, east slab, low podium between
  { name: 'W1', kind: 'hub', h: 9, pts: [[1180, 175], [1225, 165], [1310, 360], [1262, 385]] },
  { name: 'W1', kind: 'hub', h: 9, pts: [[1410, 140], [1480, 140], [1480, 375], [1410, 375]] },
  { name: 'W1', kind: 'podium', h: 2, pts: [[1225, 165], [1410, 150], [1410, 300], [1310, 360]] },
  // Food court pavilion on the W3 side of the green
  { name: 'Food Court', kind: 'podium', h: 1.4, pts: [[1290, 800], [1345, 800], [1345, 960], [1290, 960]] }
];

const GREEN = [[1045, 560], [1240, 560], [1235, 960], [985, 965]];
// Canopy walks at level 5 (W4 joins W5 and W3; W2 joins W3 and W1)
export const BRIDGES = [
  { y: 4, path: [[605, 1068], [660, 1050], [940, 1060]] },
  { y: 4, path: [[1365, 735], [1380, 560], [1395, 470], [1380, 390]] }
];
// Playable area: the campus heart (Campus Green and the plaza under the W4 bridge).
// The rest of the campus stays visible as scenery.
export const MAP_BOUNDS = { x1: P([820, 0])[0], x2: P([1245, 0])[0], z1: P([0, 560])[1], z2: P([0, 1090])[1] };
export const SPAWN = P([900, 1010]);
export const BUILDING_OUTLINES = BLOCKS.map(b => ({ name: b.name, kind: b.kind, pts: b.pts.map(P) }));
export const GREEN_PTS = GREEN.map(P);

function canvasTex(w, h, draw, repeat) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  if (repeat) t.repeat.set(...repeat);
  return t;
}

// One storey of facade per texture tile: white slab edge, dark glazing, mullions, the odd planter.
function facade(slab, glass, accent, planters) {
  return canvasTex(256, 128, (g, w, h) => {
    g.fillStyle = glass; g.fillRect(0, 0, w, h);
    for (let x = 0; x < w; x += 32) { g.fillStyle = 'rgba(255,255,255,.16)'; g.fillRect(x, 0, 3, h); }
    g.fillStyle = 'rgba(255,255,255,.08)'; g.fillRect(0, 22, w, 40);
    g.fillStyle = slab; g.fillRect(0, h - 26, w, 26);
    if (accent) { g.fillStyle = accent; for (let x = 8; x < w; x += 64) g.fillRect(x, 0, 18, h - 26); }
    if (planters) { g.fillStyle = '#4f8f45'; g.fillRect(0, h - 36, w, 10); g.fillStyle = '#6aa85a'; for (let x = 0; x < w; x += 12) g.fillRect(x, h - 40, 7, 6); }
  }, [1 / 8, 1 / STOREY]);
}

const MATS = {
  tower: [new THREE.MeshLambertMaterial({ color: '#e9e7e1' }), new THREE.MeshLambertMaterial({ map: facade('#f2f0ea', '#4b6274', null, true) })],
  atrium: [new THREE.MeshLambertMaterial({ color: '#cfe0e6', transparent: true, opacity: .55 }), new THREE.MeshLambertMaterial({ color: '#9fb9c6', transparent: true, opacity: .45 })],
  core: [new THREE.MeshLambertMaterial({ color: '#dedbd3' }), new THREE.MeshLambertMaterial({ map: facade('#ebe8e0', '#5d6f7b', '#d9d5cb', false) })],
  hub: [new THREE.MeshLambertMaterial({ color: '#e5e1da' }), new THREE.MeshLambertMaterial({ map: facade('#f0ede6', '#3d5060', '#b8352a', true) })],
  annex: [new THREE.MeshLambertMaterial({ color: '#e5e1da' }), new THREE.MeshLambertMaterial({ map: facade('#efece5', '#55697a', null, false) })],
  podium: [new THREE.MeshLambertMaterial({ color: '#cdbfa6' }), new THREE.MeshLambertMaterial({ map: facade('#d8cdb8', '#6b7c86', '#a5734a', false) })]
};

function extrude(pts, height, mats, y = 0) {
  const shape = new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, -z)));
  const geo = new THREE.ExtrudeGeometry(shape, { depth: height, bevelEnabled: false });
  geo.rotateX(-Math.PI / 2);
  const m = new THREE.Mesh(geo, mats); m.position.y = y; m.castShadow = m.receiveShadow = true;
  return m;
}

// Photo textures (Poly Haven, CC0). repeat: tiles across the mesh, or per metre on extruded shapes.
const loader = new THREE.TextureLoader();
function photoTex(url, repeat) {
  const t = loader.load(url);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  t.repeat.set(repeat, repeat); return t;
}

function inside([x, z], pts) {
  let hit = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, zi] = pts[i], [xj, zj] = pts[j];
    if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) hit = !hit;
  }
  return hit;
}

// A disk clearance test protects the entire plant, including overhanging foliage.
function vegetationClear(x, z, radius) {
  if (Math.abs(x) < 6 + radius && z > P([0, 550])[1] - radius && z < P([0, 980])[1] + radius) return false;
  if (Math.hypot(x - SPAWN[0], z - SPAWN[1]) < 5 + radius) return false;
  if (LIFTS.some(d => d.level === 2 && Math.hypot(x - d.p[0], z - d.p[1]) < 6 + radius)) return false;
  return !BUILDING_OUTLINES.some(b => inside([x, z], b.pts) || b.pts.some((a, i) => {
    const c = b.pts[(i + 1) % b.pts.length], dx = c[0] - a[0], dz = c[1] - a[1];
    const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz)));
    return Math.hypot(x - a[0] - t * dx, z - a[1] - t * dz) < radius;
  }));
}

function buildCourtyardVegetation(scene) {
  let seed = 0x51a7c0de;
  const random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  const batches = { shrubs: [], flowers: [], planters: [] }, models = [];
  const tint = (h, l) => new THREE.Color().setHSL(h + (random() - .5) * .035, .35 + random() * .18, l + random() * .08);
  const add = (kind, x, y, z, sx, sy, sz, rotation, color) => batches[kind].push({ x, y, z, sx, sy, sz, rotation, color });
  const trees = [];
  function tree(x, z, species) {
    const s = .8 + random() * .45, rotation = random() * Math.PI * 2;
    const radius = [4.5, 2.5, 3.6, 2.3][species] * s;
    if (!vegetationClear(x, z, radius) || trees.some(t => Math.hypot(x - t.x, z - t.z) < radius + t.radius - 1)) return;
    trees.push({ x, z, radius, species });
    const variants = [
      ['tree_plateau', 'tree_fat', 'tree_oak'],
      ['tree_tall', 'tree_thin', 'tree_simple', 'tree_detailed', 'tree_default'],
      ['tree_palmTall', 'tree_palmDetailedTall', 'tree_palmBend'], ['tree_small']
    ][species];
    const variance = (s - .8) / .45;
    const h = [9, 7, 8, 3][species] + variance * [3, 3, 4, 1][species];
    models.push({ kit: 'nature', model: variants[Math.floor(rotation / (Math.PI * 2) * variants.length)], x, z, h, rotation, radius });
    // Preserve the old generator's random stream so every later placement stays identical.
    for (let i = 0; i < [27, 23, 52, 15][species]; i++) random();
  }
  for (let i = 0; i < 1400 && trees.length < 52; i++) {
    const x = -20 + random() * 40, z = -31 + random() * 62;
    if (inside([x, z], GREEN_PTS)) tree(x, z, i % 4);
  }
  for (const [i, px] of [[700, 1000], [860, 990], [640, 900], [520, 930], [1470, 620], [1180, 480], [860, 820]].entries()) tree(...P(px), i % 4);

  function shrub(x, z, groundCover = false, planter = false) {
    const s = .75 + random() * .45, radius = 1.6 * s;
    if (!vegetationClear(x, z, radius)) return;
    const angle = random() * Math.PI * 2, height = groundCover ? .22 : .65;
    const firstShrub = batches.shrubs.length;
    if (planter) add('planters', x, .22, z, 2.5 * s, .44, 1.8 * s, angle, tint(.10, .48));
    for (let i = 0; i < 3; i++) {
      const a = angle + i * Math.PI * 2 / 3, dx = Math.cos(a) * .55 * s, dz = Math.sin(a) * .55 * s;
      add('shrubs', x + dx, height * s + (planter ? .4 : .05), z + dz, .95 * s, height * s, .85 * s, a, tint(groundCover ? .22 : .29, groundCover ? .35 : .27));
    }
    for (const p of batches.shrubs.slice(firstShrub)) { p.groundCover = groundCover; p.planter = planter; }
    if (!groundCover && random() < .32) {
      const color = new THREE.Color(['#d77c99', '#ce6355', '#edc65b'][Math.floor(random() * 3)]);
      for (let i = 0; i < 5; i++) {
        const a = random() * Math.PI * 2, r = random() * .8 * s;
        add('flowers', x + Math.cos(a) * r, 1.18 * s + (planter ? .4 : .05), z + Math.sin(a) * r, .15, .12, .15, a, color);
      }
    }
  }
  // Loose understory drifts, leaving enough bare lawn to read each tree silhouette.
  for (let i = 0; i < 190; i++) {
    const x = -20 + random() * 40, z = -31 + random() * 62;
    if (inside([x, z], GREEN_PTS)) shrub(x, z, i % 3 === 0);
  }
  // Low planted ribbons follow the building edges, with entrance clearances applied above.
  for (const b of BUILDING_OUTLINES.filter(b => b.kind !== 'atrium')) {
    for (let i = 0; i < b.pts.length; i++) {
      const a = b.pts[i], c = b.pts[(i + 1) % b.pts.length], dx = c[0] - a[0], dz = c[1] - a[1], len = Math.hypot(dx, dz);
      for (let d = 3; d < len - 2; d += 3.3) {
        for (const side of [-1, 1]) {
          const x = a[0] + dx * d / len + side * dz / len * 2.4, z = a[1] + dz * d / len - side * dx / len * 2.4;
          shrub(x, z, false, true);
        }
      }
    }
  }
  const shrubs = ['plant_bush', 'plant_bushDetailed', 'plant_bushLarge', 'plant_bushSmall', 'plant_flatShort', 'plant_flatTall'];
  for (const [kind, list] of Object.entries(batches)) list.forEach((p, i) => {
    const model = kind === 'planters' ? 'pot_large' : kind === 'flowers' ? ['flower_purpleA', 'flower_redA', 'flower_yellowA'][i % 3]
      : p.groundCover ? ['grass_large', 'grass_leafsLarge'][i % 2] : shrubs[i % shrubs.length];
    const h = kind === 'planters' ? .44 : kind === 'flowers' ? .35 : p.groundCover ? p.sy * 2 : .6 + (p.sx / .95 - .75) / .45 * .8;
    models.push({kit:'nature', model, x:p.x, z:p.z, y:kind === 'flowers' ? p.y - .3 : p.planter ? .4 : .05,
      h, rotation:p.rotation, ...(kind === 'planters' ? {y:0, w:p.sx, d:p.sz} : {radius:Math.max(p.sx,p.sz)})});
  });
  const group = new THREE.Group(); group.name = 'Courtyard vegetation';
  group.userData.trees = trees;
  instanceModels(group, models);
  scene.add(group);
}

export function buildWorld(scene) {
  // Ground: paving, roads, campus green
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(900, 900), new THREE.MeshLambertMaterial({ map: photoTex('/assets/textures/rectangular_paving.jpg', 900 / 4) }));
  ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);

  const flat = (pts, color, y) => { const m = extrude(pts, 0.02, new THREE.MeshLambertMaterial({ color }), y); m.castShadow = false; scene.add(m); return m; };
  flat([[1520, 60], [1575, 60], [1575, 1300], [1520, 1300]].map(P), '#5b5f63', 0.01); // New Punggol Road
  flat([[1100, 95], [1700, 60], [1700, 90], [1100, 125]].map(P), '#8d8a84', 0.02);  // Campus Boulevard link
  flat(GREEN_PTS, '#7fae5f', 0.03).material = new THREE.MeshLambertMaterial({ map: photoTex('/assets/textures/leafy_grass.jpg', 1 / 5) });
  // rain gardens
  for (const [cx, cy, rx, ry] of [[1180, 900, 26, 14], [1060, 620, 20, 10], [1460, 500, 22, 40]]) {
    const pond = new THREE.Mesh(new THREE.CircleGeometry(1, 28), new THREE.MeshLambertMaterial({ color: '#5f93a6' }));
    pond.rotation.x = -Math.PI / 2; const [x, z] = P([cx, cy]); pond.position.set(x, 0.07, z); pond.scale.set(rx * M, ry * M, 1); scene.add(pond);
  }

  // Buildings
  for (const b of BUILDING_OUTLINES) {
    const def = BLOCKS[BUILDING_OUTLINES.indexOf(b)];
    // Atriums are open voids: draw only a glass skylight on top so level 5 corridors stay visible.
    const building = b.kind === 'atrium' ? extrude(b.pts, 0.2, MATS.atrium, def.h * STOREY) : extrude(b.pts, (b.kind === 'tower' || b.kind === 'hub' || b.kind === 'core') ? floorY(3)-.4 : def.h * STOREY, MATS[b.kind]);
    building.userData.building = b.kind !== 'atrium'; scene.add(building);
    // Solid upper shell: hides the floors inside from outside. setViewLevel removes it when the player is indoors.
    if (b.kind === 'tower' || b.kind === 'hub' || b.kind === 'core') {
      const shell = extrude(b.pts, def.h * STOREY - (floorY(3) - .4), MATS[b.kind], floorY(3) - .4);
      shell.userData.building = true; shell.userData.name = b.name; SHELLS.add(shell);
    }
    if (b.kind === 'core' && b.name !== 'W3' && b.name !== 'W5') { // green wall strips on the corner cores, as on the real towers
      const [x, z] = b.pts.reduce((a, p) => [a[0] + p[0] / 8, a[1] + p[1] / 8], [0, 0]);
      for (const a of [0.4, 2.0, 3.6, 5.2]) {
        const g = new THREE.Mesh(new THREE.BoxGeometry(1.2, def.h * STOREY * 0.9, 5), new THREE.MeshLambertMaterial({ color: '#4c8a43' }));
        g.position.set(x + Math.cos(a) * (48 * M + 0.5), def.h * STOREY * 0.48, z + Math.sin(a) * (48 * M + 0.5)); g.rotation.y = -a; scene.add(g);
      }
    }
  }

  const library = extrude(LIBRARY, floorY(6) - 7.2, MATS.hub, 7.2); library.userData.building = true; library.userData.name = 'W1'; SHELLS.add(library);
  scene.add(SHELLS);
  buildUpper(scene);

  // Forest courtyard: seeded, shared geometry keeps the layered planting inexpensive.
  buildCourtyardVegetation(scene);


  // Low hedges mark the edge of the playable area, skipping stretches inside buildings.
  const hedge = new THREE.InstancedMesh(new THREE.BoxGeometry(2.1, 1.1, 1.2), new THREE.MeshLambertMaterial({ color: '#3f7a3a' }), 400);
  let hn = 0; const { x1, x2, z1, z2 } = MAP_BOUNDS, hm = new THREE.Matrix4();
  const edges = [[x1, z1, x2, z1], [x2, z1, x2, z2], [x2, z2, x1, z2], [x1, z2, x1, z1]];
  for (const [ax, az, bx, bz] of edges) {
    const len = Math.hypot(bx - ax, bz - az), rot = Math.atan2(bz - az, bx - ax);
    for (let d = 1; d < len && hn < 400; d += 2) {
      const x = ax + (bx - ax) * d / len, z = az + (bz - az) * d / len;
      if (BUILDING_OUTLINES.some(b => inside([x, z], b.pts))) continue;
      hm.makeRotationY(-rot).setPosition(x, 0.55, z); hedge.setMatrixAt(hn++, hm);
    }
  }
  hedge.count = hn; hedge.castShadow = true; scene.add(hedge);

  const colliders = BUILDING_OUTLINES.filter(b => b.kind !== 'podium' || b.name === 'Food Court' || b.name === 'W6').map(b => b.pts);
  colliders.push(...GROUND_LOBBIES, ...plazaFurniture(scene));
  return { colliders, inside };
}

// Resolve both penetration and the person's radius near an exterior wall.
export function collide(p, colliders, r = 0.6, bounds = true) {
  for (let pass = 0; pass < 3; pass++) {
    for (const pts of colliders) {
      const contained = inside([p.x, p.z], pts);
      let best = null;
      for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
        const [ax, az] = pts[j], [bx, bz] = pts[i], dx = bx - ax, dz = bz - az;
        const t = Math.max(0, Math.min(1, ((p.x-ax)*dx+(p.z-az)*dz)/(dx*dx+dz*dz)));
        const qx = ax+t*dx, qz = az+t*dz, d = Math.hypot(p.x-qx,p.z-qz);
        if (!best || d < best.d) best = { d, qx, qz, dx, dz };
      }
      if (!contained && best.d >= r) continue;
      let nx = contained ? best.qx-p.x : p.x-best.qx;
      let nz = contained ? best.qz-p.z : p.z-best.qz;
      let length = Math.hypot(nx,nz);
      if (length < 1e-8) {
        nx = -best.dz; nz = best.dx; length = Math.hypot(nx,nz);
        if (inside([best.qx+nx/length*.01,best.qz+nz/length*.01],pts)) { nx=-nx; nz=-nz; }
      }
      p.x = best.qx+nx/length*(r+.001); p.z = best.qz+nz/length*(r+.001);
    }
  }
  if (!bounds) return;
  p.x = Math.max(MAP_BOUNDS.x1+r,Math.min(MAP_BOUNDS.x2-r,p.x));
  p.z = Math.max(MAP_BOUNDS.z1+r,Math.min(MAP_BOUNDS.z2-r,p.z));
}
export { inside };

// The extra entrance plate joins the W1 podium to the existing canopy endpoint.
export const LIBRARY = [[1240,180],[1398,165],[1398,320],[1320,345]].map(P);
export const LIBRARY_ENTRY = [[1360,300],[1398,300],[1398,405],[1360,405]].map(P);
const bridgePaths = BRIDGES.map(b => b.path.map(P));
// Level 5 corridors inside the towers, running along each atrium, so the bridges
// lead somewhere: W5 wings <- W4 Link Bridge -> W3 wings -> W2 Canopy Walk -> Library.
const indoorPaths = [
  [[605, 1068], [592, 1097], [362, 1097], [322, 1060], [322, 830]],
  [[940, 1060], [962, 1092], [1248, 1092], [1300, 1058], [1328, 1030], [1340, 880], [1346, 760], [1365, 735]]
].map(path => path.map(P));
function corridor(a,b,width=3.6) {
  const dx=b[0]-a[0], dz=b[1]-a[1], len=Math.hypot(dx,dz), nx=-dz/len*width/2, nz=dx/len*width/2;
  // Small overlapping ends keep the inset corridors connected at bends.
  const ex=dx/len*.75, ez=dz/len*.75;
  return [[a[0]-ex+nx,a[1]-ez+nz],[a[0]-ex-nx,a[1]-ez-nz],[b[0]+ex-nx,b[1]+ez-nz],[b[0]+ex+nx,b[1]+ez+nz]];
}
// L2 is the plaza datum; L3 starts above the tall ground lobby. L5 remains 14.4 m.
export const FLOORS = [2,3,4,5,6,7,8];
export const floorY = level => level === 2 ? 0 : (level - 1) * STOREY;
export const levelAtY = y => y < STOREY ? 2 : Math.round(y / STOREY) + 1;
const rect = (x,z,w,d) => [[x-w/2,z-d/2],[x+w/2,z-d/2],[x+w/2,z+d/2],[x-w/2,z+d/2]];
export const FLOOR_AREAS = Object.fromEntries(FLOORS.map(l=>[l, l===2 ? [rect((MAP_BOUNDS.x1+MAP_BOUNDS.x2)/2,(MAP_BOUNDS.z1+MAP_BOUNDS.z2)/2,MAP_BOUNDS.x2-MAP_BOUNDS.x1,MAP_BOUNDS.z2-MAP_BOUNDS.z1)] : indoorPaths.flatMap(path=>path.slice(1).map((b,i)=>corridor(path[i],b)))]));
FLOOR_AREAS[5].push(...bridgePaths.flatMap(path=>path.slice(1).map((b,i)=>corridor(path[i],b))));
for(const l of [4,5]) FLOOR_AREAS[l].push(LIBRARY,LIBRARY_ENTRY);
export const FLOOR_OBSTACLES = Object.fromEntries(FLOORS.map(l=>[l,[]]));
export const ROOMS = [];
const fixtures=[];
function prop(l,x,z,w,h,d,kind='wood',bottom=0) {
  const model = kind === 'books' ? (l === 4 ? 'bookcaseClosedWide' : 'bookcaseOpen') : kind === 'wood' && h < 1 && w > .7 && d > .7 ? 'desk' : null;
  fixtures.push({l,x,z,w,h,d,kind,bottom,model});
  if(bottom<1.8) FLOOR_OBSTACLES[l].push(rect(x,z,w,d));
}
const names={
  3:[['Anatomy Lab'],['Chemistry Lab','CT X-ray Lab']],
  4:[['Manual Therapy Lab'],['Computer Lab','Food Product Development Lab']],
  5:[['Anatomy Museum','Computer Lab'],['Rapid Prototyping Lab']],
  6:[['Physiology Lab'],['Design Wet Lab and Heavy Duty Workshop','Analytical Lab']],
  7:[['ICU Simulation Ward'],['Design Studio','Photography Studio']],
  8:[['HDB Living Lab','Human Performance Lab'],['Communication Design Studio']]
};
function furnish(room) {
  const {level:l,x,z,name}=room;
  const start = fixtures.length;
  if(/ICU|Therapy|Anatomy Lab/.test(name)) {
    for(const dx of [-2,2]) {prop(l,x+dx,z-1,1.4,.65,2.5,'cream');prop(l,x+dx,z-1.8,1.2,.15,.6,'cushion',.65);}
  } else if(/HDB/.test(name)) {
    prop(l,x-2,z,1.3,.7,3,'cushion');prop(l,x+2,z-2,2.5,1,1,'cream');
  } else if(/Human Performance/.test(name)) {
    for(const dx of [-2,2]){prop(l,x+dx,z-1,.25,2.1,1,'metal');prop(l,x+dx,z-1,1.6,.15,.3,'metal',1.8);}
  } else if(/Studio/.test(name)) {
    for(const dx of [-2,2]){prop(l,x+dx,z-1,.2,1.6,.7,'wood');prop(l,x+dx,z-1,1.2,.9,.15,'cream',.9);}
  } else {
    for(const dx of [-2,2]) {
      prop(l,x+dx,z-1,1.6,.8,2.4,/Museum/.test(name)?'glass':'wood');
      prop(l,x+dx,z-1,1,.65,.25,/Computer|Prototyping/.test(name)?'screen':'cream',.8);
    }
  }
  // A chair is visual only; the seated actor's feet remain on the navigable floor.
  // Retain the obstacle rectangles generated above, replacing only their visuals.
  fixtures.splice(start);
  const model = (model, dx, dz, w, h, d, bottom = 0) => fixtures.push({l, x:x+dx, z:z+dz, w,h,d,bottom,model});
  if (/HDB|Lounge/.test(name)) {
    model('loungeSofa', -2, 0, 1.3, .9, 3);
    model('loungeChair', 2, -2, 1, 1, 1);
    model('pottedPlant', 3, -2, .7, 1.5, .7);
  } else {
    for (const dx of [-2,2]) {
      model('desk', dx, -1, 1.6, .8, 2.4);
      model('chairDesk', dx, .6, .65, 1, .65);
      model('computerScreen', dx, -1.5, .75, .55, .22, .8);
      model('computerKeyboard', dx, -.9, .55, .05, .2, .8);
    }
  }
  model('chairDesk', 0, 2, .7, 1, .7);
}
for(const l of FLOORS.filter(l=>l>2)) for(const [tower,ti,px,pz] of [['W5',0,440,1097],['W3',1,1040,1092]]) {
  const list=names[l][ti];
  for(let i=0;i<Math.max(2,list.length);i++) {
    const [x,cz]=P([px+i*80,pz]),z=cz-5,area=rect(x,z,10,9);
    const room={level:l,name:`${tower} ${list[i%list.length]}`,x,z,area,seat:[x,z+2]};
    ROOMS.push(room);FLOOR_AREAS[l].push(area);
    // Three low walls, with a split front wall leaving a 2.8 m doorway.
    prop(l,x,z-4.4,10,1.1,.2,'cream');
    for(const dx of [-4.9,4.9])prop(l,x+dx,z,.2,1.1,8.8,'cream');
    for(const dx of [-3.2,3.2])prop(l,x+dx,z+4.4,3.6,1.1,.2,'cream');
    fixtures.push({l,x,z:z-3.8,w:6,h:.04,d:.3,kind:'glow',bottom:1.15});
    furnish(room);
  }
}
for(const [l,name,px,py] of [[6,'L6 Sky Terrace',1275,1090],[8,'L8 Garden Courtyard',322,820]]) {
  const [x,z]=P([px,py]),area=rect(x,z,12,10);
  FLOOR_AREAS[l].push(area);ROOMS.push({level:l,name,x,z,area});
  for(const dx of [-4,4]) {
    const start = fixtures.length;
    prop(l,x+dx,z-3,1.5,.7,1.5,'wood');if(l===8){prop(l,x+dx,z-3,.35,1.8,.35,'wood',.7);prop(l,x+dx,z-3,2.2,1.8,2.2,'green',2);}else prop(l,x+dx,z-3,1.4,.8,1.4,'green',.7);
    prop(l,x+dx,z+2,1.2,.5,2,'wood');
    fixtures.splice(start);
    fixtures.push({l,x:x+dx,z:z-3,w:1.4,h:l===8?3.8:1.5,d:1.4,bottom:0,model:'pottedPlant'},
      {l,x:x+dx,z:z+2,w:1.2,h:.9,d:2,bottom:0,model:dx<0?'loungeSofa':'loungeChair'});
  }
}
for(const l of [4,5]) {
  for(const [px,py] of [[1332,215],[1362,215],[1338,255],[1368,255]]) {const [x,z]=P([px,py]);prop(l,x,z,1,2.2,4,'books');}
  for(const [px,py] of [[1368,295],[1335,300]]) {const [x,z]=P([px,py]);prop(l,x,z,1.8,.8,2.5);}
  const [x,z]=P([1368,340]);
  ROOMS.push({level:l,name:l===4?'Library & Archives':'Library',x,z,area:LIBRARY});
  if(l===4) {
    const [qx,qz]=P([1298,240]),area=rect(qx,qz,5,7);
    ROOMS.unshift({level:l,name:'Library & Archives · Quiet Room',x:qx+1.5,z:qz,area});
    prop(l,qx-2.3,qz,.2,1.1,7,'cream');prop(l,qx,qz-3.3,5,1.1,.2,'cream');
    prop(l,qx,qz+3.3,5,1.1,.2,'cream');prop(l,qx,qz,1.2,.75,1.4);
    for(const py of [285,315]) {const [nx,nz]=P([1320,py]);prop(l,nx,nz,1.4,.75,1.2);}
  }
}
function stop(group,level,px,py,angle,title) {return {id:`${group}${level}`,level,p:P([px,py]),angle,title:`L${level} · ${title}`,group};}
const descriptions={3:'Labs',4:'Labs · Archives via L5',5:'Link Bridge · Library',6:'Labs · Sky Terrace',7:'Studios · Simulation Ward',8:'Living Lab · Garden Courtyard'};
export const LIFTS = [stop('A',2,936,1045,-Math.PI/2,'Plaza'),stop('B',2,1234,800,-Math.PI/2,'Campus Green')];
for(const l of FLOORS.filter(l=>l>2)) {
  LIFTS.push(stop('A',l,962,1092,0,descriptions[l]),stop('B',l,1346,760,Math.PI/2,descriptions[l]),stop('D',l,362,1097,0,descriptions[l]));
}
for(const l of [4,5])LIFTS.push(stop('C',l,1386,375,-Math.PI/2,l===4?'Library & Archives':'Library · Canopy Walk'));
export const GROUND_LOBBIES = LIFTS.filter(d=>d.level===2).map(d=>{
  const doorX=d.p[0]+.9, facadeX=P([d.group==='A'?945:1255,0])[0];
  return rect((doorX+facadeX)/2,d.p[1],facadeX-doorX+.3,1.6);
});
FLOOR_OBSTACLES[2].push(...BUILDING_OUTLINES.filter(b=>b.kind!=='podium'||b.name==='Food Court'||b.name==='W6').map(b=>b.pts),...GROUND_LOBBIES);
for(const d of LIFTS.filter(d=>d.level>2)) {
  const fx=Math.sin(d.angle),fz=Math.cos(d.angle);
  FLOOR_OBSTACLES[d.level].push(rect(d.p[0]-fx*1.5,d.p[1]-fz*1.5,Math.abs(fx)>.5?.22:1.6,Math.abs(fx)>.5?1.6:.22));
}
// Inset each convex floor polygon so a person's radius stays behind the glass.
function inset(pts,r) {
  const area=pts.reduce((sum,a,i)=>{const b=pts[(i+1)%pts.length];return sum+a[0]*b[1]-b[0]*a[1];},0), sign=Math.sign(area);
  const lines=pts.map((a,i)=>{const b=pts[(i+1)%pts.length],dx=b[0]-a[0],dz=b[1]-a[1],len=Math.hypot(dx,dz);return {a:[a[0]-sign*dz/len*r,a[1]+sign*dx/len*r],d:[dx,dz]};});
  return lines.map((l,i)=>{const prev=lines[(i+lines.length-1)%lines.length],cross=prev.d[0]*l.d[1]-prev.d[1]*l.d[0];const q=[l.a[0]-prev.a[0],l.a[1]-prev.a[1]],t=(q[0]*l.d[1]-q[1]*l.d[0])/cross;return [prev.a[0]+prev.d[0]*t,prev.a[1]+prev.d[1]*t];});
}
function project(p,pts) {
  if(inside([p.x,p.z],pts)) return [p.x,p.z];
  let best,dist=Infinity;
  pts.forEach((a,i)=>{const b=pts[(i+1)%pts.length],dx=b[0]-a[0],dz=b[1]-a[1],t=Math.max(0,Math.min(1,((p.x-a[0])*dx+(p.z-a[1])*dz)/(dx*dx+dz*dz))),q=[a[0]+dx*t,a[1]+dz*t],d=(p.x-q[0])**2+(p.z-q[1])**2;if(d<dist){dist=d;best=q;}});
  return best;
}
const boundsOf=pts=>({pts,x1:Math.min(...pts.map(p=>p[0])),x2:Math.max(...pts.map(p=>p[0])),z1:Math.min(...pts.map(p=>p[1])),z2:Math.max(...pts.map(p=>p[1]))});
const safeAreas=Object.fromEntries(FLOORS.map(l=>[l,FLOOR_AREAS[l].map(p=>inset(p,.55))]));
const safeBounds=Object.fromEntries(FLOORS.map(l=>[l,safeAreas[l].map(boundsOf)]));
const obstacleBounds=Object.fromEntries(FLOORS.map(l=>[l,FLOOR_OBSTACLES[l].map(boundsOf)]));
const nearBounds=(b,x,z,r=0)=>x>=b.x1-r&&x<=b.x2+r&&z>=b.z1-r&&z<=b.z2+r;
export function floorWalkable(level,x,z) {
  if(!safeBounds[level]?.some(b=>{if(!nearBounds(b,x,z,1e-6))return false;const q=project({x,z},b.pts);return Math.hypot(q[0]-x,q[1]-z)<1e-6;}))return false;
  return !obstacleBounds[level].some(b=>nearBounds(b,x,z,.55)&&(inside([x,z],b.pts)||Math.hypot(...project({x,z},b.pts).map((v,i)=>v-(i?z:x)))<.55));
}
export function clampFloor(level,p,previous) {
  const q=safeAreas[level].map(pts=>project(p,pts)).sort((a,b)=>(a[0]-p.x)**2+(a[1]-p.z)**2-(b[0]-p.x)**2-(b[1]-p.z)**2)[0];
  p.x=q[0];p.z=q[1];collide(p,FLOOR_OBSTACLES[level],.55,false);
  if(!floorWalkable(level,p.x,p.z)) {
    const fallback=previous&&floorWalkable(level,previous.x,previous.z)?[previous.x,previous.z]:LIFTS.find(d=>d.level===level).p;
    p.x=fallback[0];p.z=fallback[1];
  }
  p.y=floorY(level);
}
export const roomAt=(level,x,z)=>ROOMS.find(r=>r.level===level&&inside([x,z],r.area));

// Split convex bridge plates at every outline edge, including the atrium voids.
// This changes render geometry only; the original walking polygons remain intact.
function bridgePlateParts(pts) {
  let outside=[pts], indoor=[];
  for(const outline of BUILDING_OUTLINES) {
    const poly=outline.pts, sign=Math.sign(poly.reduce((sum,a,i)=>{const b=poly[(i+1)%poly.length];return sum+a[0]*b[1]-b[0]*a[1];},0));
    const next=[];
    for(const plate of outside) {
      let remaining=plate;
      for(let i=0;i<poly.length&&remaining.length>=3;i++) {
        const a=poly[i],b=poly[(i+1)%poly.length],keep=[],cut=[];
        const distance=p=>sign*((b[0]-a[0])*(p[1]-a[1])-(b[1]-a[1])*(p[0]-a[0]));
        for(let j=0;j<remaining.length;j++) {
          const p=remaining[j],q=remaining[(j+1)%remaining.length],dp=distance(p),dq=distance(q);
          (dp>=0?keep:cut).push(p);
          if((dp>=0)!==(dq>=0)){const t=dp/(dp-dq),r=[p[0]+(q[0]-p[0])*t,p[1]+(q[1]-p[1])*t];keep.push(r);cut.push(r);}
        }
        if(cut.length>=3)next.push(cut);
        remaining=keep;
      }
      if(remaining.length>=3)indoor.push(remaining);
    }
    outside=next;
  }
  return {outside,indoor};
}

// Exact edge intersections avoid red members crossing into building corridors.
function bridgeEdgeParts(a,b,polygons) {
  const dx=b[0]-a[0],dz=b[1]-a[1],cuts=[0,1];
  for(const pts of polygons)pts.forEach((p,i)=>{
    const q=pts[(i+1)%pts.length],ex=q[0]-p[0],ez=q[1]-p[1],cross=dx*ez-dz*ex;
    if(Math.abs(cross)<1e-9)return;
    const px=p[0]-a[0],pz=p[1]-a[1],t=(px*ez-pz*ex)/cross,u=(px*dz-pz*dx)/cross;
    if(t>0&&t<1&&u>=0&&u<=1)cuts.push(t);
  });
  cuts.sort((a,b)=>a-b);
  const point=t=>[a[0]+dx*t,a[1]+dz*t];
  return cuts.slice(1).flatMap((t,i)=>t-cuts[i]>1e-7?[[point(cuts[i]),point(t),point((cuts[i]+t)/2)]]:[]);
}

function buildUpper(scene) {
  const books=canvasTex(128,128,(g)=>{g.fillStyle='#694d37';g.fillRect(0,0,128,128);for(let y=0;y<128;y+=32)for(let x=4;x<124;x+=10){g.fillStyle=['#a85d48','#5c8184','#bda95b'][x%3];g.fillRect(x,y+3,7,25);}});
  const mats=Object.fromEntries(Object.entries({cream:'#e6dfcf',metal:'#657780',wood:'#a3764e',green:'#53804b',cushion:'#9da9aa',screen:'#345b70'}).map(([k,color])=>[k,new THREE.MeshLambertMaterial({color})]));
  mats.glass=new THREE.MeshLambertMaterial({color:'#a9d1dc',transparent:true,opacity:.28,side:THREE.DoubleSide,depthWrite:false});
  mats.glow=new THREE.MeshBasicMaterial({color:'#ffe5a5'});
  // Lift doors share materials but never block the camera: the player steps out with the doors right behind them.
  mats.liftmetal=mats.metal;mats.liftcream=mats.cream;
  mats.books=new THREE.MeshLambertMaterial({map:books});
  const batches=new Map();
  const bridgePlates=new Set(FLOOR_AREAS[5].slice(indoorPaths.reduce((n,p)=>n+p.length-1,0),indoorPaths.reduce((n,p)=>n+p.length-1,0)+bridgePaths.reduce((n,p)=>n+p.length-1,0)));
  const bridgeDecks=[];
  mats.bridge=new THREE.MeshLambertMaterial({color:'#b3261e'});
  mats.canopy=mats.bridge;
  mats.deck=new THREE.MeshLambertMaterial({color:'#c9cdcf'});
  const columns=[], columnSites=[];
  let at=3;
  function box(w,h,d,x,y,z,kind,angle=0) {
    const key=`${at}|${kind}`;if(!batches.has(key))batches.set(key,[]);
    batches.get(key).push(new THREE.Matrix4().compose(new THREE.Vector3(x,y,z),new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,1,0),angle),new THREE.Vector3(w,h,d)));
  }
  function edge(a,b,y,h,kind,width=.09){box(Math.hypot(b[0]-a[0],b[1]-a[1]),h,width,(a[0]+b[0])/2,y,(a[1]+b[1])/2,kind,-Math.atan2(b[1]-a[1],b[0]-a[0]));}
  function member(a,b,kind,width=.14) {
    const start=new THREE.Vector3(...a),end=new THREE.Vector3(...b),delta=end.clone().sub(start);
    const key=`5|${kind}`;if(!batches.has(key))batches.set(key,[]);
    batches.get(key).push(new THREE.Matrix4().compose(start.add(end).multiplyScalar(.5),new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,1,0),delta.clone().normalize()),new THREE.Vector3(width,delta.length(),width)));
  }
  function truss(a,b,y) {
    const length=Math.hypot(b[0]-a[0],b[1]-a[1]),steps=Math.ceil(length/3);
    const point=(t,h)=>[a[0]+(b[0]-a[0])*t,y+h,a[1]+(b[1]-a[1])*t];
    for(const h of [.12,1.25])member(point(0,h),point(1,h),'bridge');
    member(point(0,3.1),point(1,3.1),'canopy',.18);
    for(let i=0;i<steps;i++) {
      member(point(i/steps,.12),point(i/steps,3.1),'canopy');
      member(point(i/steps,i%2?.12:1.25),point((i+1)/steps,i%2?1.25:.12),'bridge');
    }
    member(point(1,.12),point(1,3.1),'canopy');
  }
  for(const l of FLOORS.filter(l=>l>2)) for(const pts of FLOOR_AREAS[l]) {
    const y=floorY(l); at=l;
    // Every corridor/room is a rectangle. The two irregular Library plates share geometry across floors.
    if(l===5&&bridgePlates.has(pts)){const parts=bridgePlateParts(pts);for(const [kind,polys] of [['deck',parts.outside],['cream',parts.indoor]])for(const poly of polys)bridgeDecks.push({poly,kind});}
    else if(pts===LIBRARY){/* Shared Library deck is instanced below. */}
    else {const [a,b,c]=pts;box(Math.hypot(b[0]-a[0],b[1]-a[1]),.25,Math.hypot(c[0]-b[0],c[1]-b[1]),(a[0]+c[0])/2,y-.125,(a[1]+c[1])/2,'cream',-Math.atan2(b[1]-a[1],b[0]-a[0]));}
    pts.forEach((a,i)=>{const b=pts[(i+1)%pts.length];
      if(l===5&&bridgePlates.has(pts)){
        for(const [p,q,mid] of bridgeEdgeParts(a,b,[...BUILDING_OUTLINES.map(f=>f.pts),...FLOOR_AREAS[5].filter(other=>other!==pts)])){
          if(FLOOR_AREAS[5].some(other=>other!==pts&&inside(mid,other)))continue;
          if(BUILDING_OUTLINES.some(f=>inside(mid,f.pts))){edge(p,q,y+.55,1.1,'glass');edge(p,q,y+1.1,.06,'metal');}
          else truss(p,q,y);
        }
        return;
      }
      const steps=Math.ceil(Math.hypot(b[0]-a[0],b[1]-a[1])/.4);
      for(let k=0;k<steps;k++) {
        const at=t=>[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t],mid=at((k+.5)/steps);
        if(FLOOR_AREAS[l].some(other=>other!==pts&&inside(mid,other)))continue;
        edge(at(k/steps),at((k+1)/steps),y+.55,1.1,'glass');edge(at(k/steps),at((k+1)/steps),y+1.1,.06,'metal');
      }
    });
  }
  const libraryDeck=extrude(LIBRARY,.25,mats.cream);
  for(const l of FLOORS)LEVEL_GROUPS[l]=new THREE.Group();
  for(const {poly,kind} of bridgeDecks) {
    const deck=extrude(poly,.25,mats[kind],floorY(5)-.25);deck.userData.building=true;LEVEL_GROUPS[5].add(deck);
    if(kind==='deck'){const roof=extrude(poly,.09,mats.canopy,floorY(5)+3.15);roof.userData.building=false;BRIDGE_ROOFS.push(roof);LEVEL_GROUPS[5].add(roof);}
  }
  for(const path of bridgePaths)for(let i=1;i<path.length;i++) {
    const a=path[i-1],b=path[i],dx=b[0]-a[0],dz=b[1]-a[1],len=Math.hypot(dx,dz),nx=-dz/len*1.72,nz=dx/len*1.72;
    const bays=Math.ceil(len/3);
    for(let j=0;j<=bays;j++) {
      const x=a[0]+dx*j/bays,z=a[1]+dz*j/bays;
      for(const [p,q,mid] of bridgeEdgeParts([x+nx,z+nz],[x-nx,z-nz],BUILDING_OUTLINES.map(f=>f.pts)))if(!BUILDING_OUTLINES.some(f=>inside(mid,f.pts)))member([p[0],floorY(5)+3.08,p[1]],[q[0],floorY(5)+3.08,q[1]],'canopy',.18);
    }
    const supports=Math.max(1,Math.round(len/35));
    for(let j=0;j<=supports;j++)for(const side of [0]) {
      const x=a[0]+dx*j/supports+nx*side,z=a[1]+dz*j/supports+nz*side;
      if(BUILDING_OUTLINES.some(f=>inside([x,z],f.pts))||columnSites.some(p=>Math.hypot(p[0]-x,p[1]-z)<1))continue;
      columnSites.push([x,z]);columns.push(new THREE.Matrix4().makeScale(.4,floorY(5)-.25,.4).setPosition(x,(floorY(5)-.25)/2,z));
    }
  }
  const supports=new THREE.InstancedMesh(new THREE.CylinderGeometry(1,1,1,10),mats.bridge,columns.length);
  columns.forEach((m,i)=>supports.setMatrixAt(i,m));supports.castShadow=supports.receiveShadow=true;supports.userData.building=false;LEVEL_GROUPS[2].add(supports);
  for(const l of [4,5]){const deck=new THREE.Mesh(libraryDeck.geometry,mats.cream);deck.position.y=floorY(l)-.25;deck.receiveShadow=true;deck.userData.building=true;LEVEL_GROUPS[l].add(deck);}
  for(const p of fixtures){if(p.model)continue;at=p.l;box(p.w,p.h,p.d,p.x,floorY(p.l)+p.bottom+p.h/2,p.z,p.kind);}
  for(const l of FLOORS) instanceModels(LEVEL_GROUPS[l], fixtures.filter(p=>p.l===l&&p.model).map(p=>({...p,y:floorY(l)+p.bottom})));
  for(const lift of LIFTS) {
    at=lift.level;
    const y=floorY(lift.level),[x,z]=lift.p,fx=Math.sin(lift.angle),fz=Math.cos(lift.angle),offset=lift.level===2?.9:1.5,doorX=x-fx*offset,doorZ=z-fz*offset;
    if(lift.level===2){const facadeX=P([lift.group==='A'?945:1255,0])[0];box(facadeX-doorX,2.55,1.6,(facadeX+doorX)/2,y+1.275,doorZ,'metal');}
    box(1.6,2.55,.22,doorX,y+1.275,doorZ,'liftmetal',lift.angle);
    box(1.3,2.25,.25,doorX+fx*.04,y+1.15,doorZ+fz*.04,'liftcream',lift.angle);
    box(.04,2.25,.28,doorX+fx*.06,y+1.15,doorZ+fz*.06,'liftmetal',lift.angle);
    box(1.6,.3,.3,doorX,y+2.7,doorZ,'glow',lift.angle);
  }
  for(const [key,transforms] of batches){const [lvl,kind]=key.split('|');const mesh=new THREE.InstancedMesh(new THREE.BoxGeometry(1,1,1),mats[kind],transforms.length);transforms.forEach((m,i)=>mesh.setMatrixAt(i,m));mesh.receiveShadow=true;mesh.userData.building=kind!=='glass'&&kind!=='glow'&&kind!=='canopy'&&!kind.startsWith('lift');LEVEL_GROUPS[lvl].add(mesh);}
  for(const g of Object.values(LEVEL_GROUPS))scene.add(g);
}

// University plaza life: benches, cafe tables with umbrellas, bike racks, lamp posts and an SIT sign,
// so the open paving reads at human scale. Returns small collider rectangles for the larger pieces.
function plazaFurniture(scene) {
  const mats = { wood: '#a3764e', metal: '#4d5a61', red: '#7a1f17', white: '#f3efe8', lamp: '#fff3c4' };
  const parts = Object.fromEntries(Object.keys(mats).map(k => [k, []]));
  const add = (kind, w, h, d, x, y, z, a = 0) => parts[kind].push(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), a), new THREE.Vector3(w, h, d)));
  const models = [];
  const colliders = [], rectAt = (x, z, w, d) => [[x - w / 2, z - d / 2], [x + w / 2, z - d / 2], [x + w / 2, z + d / 2], [x - w / 2, z + d / 2]];
  const blocked = (x, z, m) => BUILDING_OUTLINES.some(b => inside([x, z], b.pts) || [[m, 0], [-m, 0], [0, m], [0, -m]].some(([dx, dz]) => inside([x + dx, z + dz], b.pts)))
    || inside([x, z], GREEN_PTS) || Math.hypot(x - SPAWN[0], z - SPAWN[1]) < 5
    || LIFTS.some(d => d.level === 2 && Math.hypot(x - d.p[0], z - d.p[1]) < 6)
    || x < MAP_BOUNDS.x1 + 3 || x > MAP_BOUNDS.x2 - 3 || z < MAP_BOUNDS.z1 + 3 || z > MAP_BOUNDS.z2 - 3;
  let n = 0;
  for (let x = MAP_BOUNDS.x1 + 6; x < MAP_BOUNDS.x2 - 4; x += 8.5) for (let z = MAP_BOUNDS.z1 + 6; z < MAP_BOUNDS.z2 - 4; z += 8.5) {
    const jx = x + Math.sin(n * 12.9) * 1.5, jz = z + Math.cos(n * 7.3) * 1.5; n++;
    if (blocked(jx, jz, 3)) continue;
    const type = n % 4;
    if (type === 0) { // cafe table, four stools, umbrella
      models.push({model:'tableRound',x:jx,z:jz,h:.78,w:1.1,d:1.1});
      for (const [dx, dz] of [[.9, 0], [-.9, 0], [0, .9], [0, -.9]]) models.push({model:'chair',x:jx+dx,z:jz+dz,h:.85,w:.4,d:.4,rotation:Math.atan2(-dx,-dz)});
      add('metal', .06, 2.4, .06, jx, 1.2, jz); add('red', 2.6, .12, 2.6, jx, 2.4, jz, Math.PI / 4);
      colliders.push(rectAt(jx, jz, 2.2, 2.2));
    } else if (type === 1) { // pair of benches
      for (const dz of [-.7,.7]) models.push({model:dz<0?'bench':'benchCushion',x:jx,z:jz+dz,h:.85,w:1.8,d:.45,rotation:dz<0?Math.PI:0});
      colliders.push(rectAt(jx, jz, 2, 1.9));
    } else if (type === 2) { // lamp post
      models.push({model:'lampRoundFloor',x:jx,z:jz,h:4,w:.55,d:.55});
      if(models.filter(p=>p.model==='trashcan').length<4)models.push({model:'trashcan',x:jx+.7,z:jz,h:.8,w:.45,d:.45});
    } else { // bike rack with a few bikes
      add('metal', 3, .06, .06, jx, .6, jz);
      for (let k = 0; k < 3; k++) { add('metal', .05, .7, 1.4, jx - 1 + k, .45, jz); add(['red', 'metal', 'white'][k], .06, .06, 1.2, jx - 1 + k, .8, jz); }
      colliders.push(rectAt(jx, jz, 3.2, 1.6));
    }
  }
  // SIT sign beside the spawn point, so the first view says where you are.
  const [sx, sz] = [SPAWN[0] + 4, SPAWN[1] - 3];
  add('red', 3.2, 1.6, .3, sx, 1.4, sz); add('metal', .15, .6, .15, sx - 1.2, .3, sz); add('metal', .15, .6, .15, sx + 1.2, .3, sz);
  colliders.push(rectAt(sx, sz, 3.4, .6));
  const label = new THREE.Mesh(new THREE.PlaneGeometry(2.9, 1.3), new THREE.MeshBasicMaterial({ map: canvasTex(512, 230, g => {
    g.fillStyle = '#7a1f17'; g.fillRect(0, 0, 512, 230); g.fillStyle = '#fff'; g.font = 'bold 120px system-ui,sans-serif'; g.textAlign = 'center'; g.fillText('SIT', 256, 125);
    g.font = '34px system-ui,sans-serif'; g.fillText('Punggol Campus', 256, 190); }) }));
  label.position.set(sx, 1.4, sz - .16); label.rotation.y = Math.PI; scene.add(label);
  const back = label.clone(); back.position.z = sz + .16; back.rotation.y = 0; scene.add(back);
  for (const [kind, list] of Object.entries(parts)) {
    if (!list.length) continue;
    const material = kind === 'lamp' ? new THREE.MeshBasicMaterial({ color: mats[kind] }) : new THREE.MeshLambertMaterial({ color: mats[kind] });
    const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), material, list.length);
    list.forEach((m, i) => mesh.setMatrixAt(i, m)); mesh.castShadow = mesh.receiveShadow = true; scene.add(mesh);
  }
  instanceModels(scene, models);
  return colliders;
}
