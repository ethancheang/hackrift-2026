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
const SHELLS = new THREE.Group(), LEVEL_GROUPS = {}, BRIDGE_ROOFS = [], CEILINGS = [], ROOM_WALLS = [];
// Outside (level 2) the shells hide every interior. Indoors, shells and all floors above the player are removed: a cutaway.
// Only the building the player is inside opens up; every other building, and the player on a bridge, sees solid walls.
export function setViewLevel(level, building = null) {
  const indoor = level > 2 && building;
  for (const shell of SHELLS.children) shell.visible = !(indoor && shell.userData.name === building);
  for (const [l, g] of Object.entries(LEVEL_GROUPS)) g.visible = !indoor || Number(l) <= level;
  for (const g of CEILINGS) g.visible = !!indoor && g.userData.level === level && g.userData.name === building;
  for (const wall of ROOM_WALLS) {
    const full = indoor && wall.userData.level === level && wall.userData.name === building;
    wall.scale.y = full ? 3.4 / wall.userData.height : 1;
  }
  // On a bridge the solid red roof would hide the player, so drop the roof plate and keep the frame.
  for (const roof of BRIDGE_ROOFS) roof.visible = !(level === 5 && !building);
}
export function buildingAt(x, z) {
  if (inside([x, z], LIBRARY) || inside([x, z], LIBRARY_ENTRY)) return 'W1';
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
// Preserve the original campus extent for its seeded plaza props.
// Playable ground also extends east/north-east to the station and mall.
const CAMPUS_BOUNDS = { x1: P([820, 0])[0], x2: P([1245, 0])[0], z1: P([0, 560])[1], z2: P([0, 1090])[1] };
export const MAP_BOUNDS = { ...CAMPUS_BOUNDS, x2: 128, z1: -64 };
export const NEIGHBOURHOOD = [
  { name: "NE18", color: "#9900AA", pts: [[48,-49],[68,-49],[68,-29],[48,-29]] },
  { name: "Coast Mall", color: "#7b9ca5", pts: [[78,-59],[118,-59],[118,-33],[78,-33]] }
];
export const SPAWN = P([900, 1010]);
export const BUILDING_OUTLINES = BLOCKS.map(b => ({ name: b.name, kind: b.kind, pts: b.pts.map(P) }));
// Hollow ground-floor tower walls share their doorway gaps with movement collision.
const hasEntrances = b => b.kind==='tower' && BUILDING_OUTLINES.find(f=>f.kind==='tower'&&f.name===b.name)===b;
function towerFront(b) {
  const edges=b.pts.map((a,i)=>{const q=b.pts[(i+1)%b.pts.length];return {a,q,length:Math.hypot(q[0]-a[0],q[1]-a[1])};});
  const longest=Math.max(...edges.map(e=>e.length));
  return edges.filter(e=>e.length>longest*.9).sort((a,b)=>Math.hypot((a.a[0]+a.q[0])/2,(a.a[1]+a.q[1])/2)-Math.hypot((b.a[0]+b.q[0])/2,(b.a[1]+b.q[1])/2))[0];
}
function towerWalls(b) {
  const front=towerFront(b),pieces=[],entrances=[];
  for(let i=0;i<b.pts.length;i++) {
    const a=b.pts[i],q=b.pts[(i+1)%b.pts.length],len=Math.hypot(q[0]-a[0],q[1]-a[1]);
    const tx=(q[0]-a[0])/len,tz=(q[1]-a[1])/len,nx=-tz,nz=tx;
    const poly=(lo,hi)=>[[a[0]+tx*lo,a[1]+tz*lo],[a[0]+tx*hi,a[1]+tz*hi],[a[0]+tx*hi+nx*.22,a[1]+tz*hi+nz*.22],[a[0]+tx*lo+nx*.22,a[1]+tz*lo+nz*.22]];
    if(a!==front.a){pieces.push({pts:poly(0,len),bottom:0});continue;}
    const centers=[3,len-3];let last=0;
    for(const c of centers){pieces.push({pts:poly(last,c-1.4),bottom:0},{pts:poly(c-1.4,c+1.4),bottom:2.8});entrances.push({x:a[0]+tx*c,z:a[1]+tz*c,angle:-Math.atan2(tz,tx)});last=c+1.4;}
    pieces.push({pts:poly(last,len),bottom:0});
  }
  return {pieces,entrances};
}
function groundWalls() {
  return BUILDING_OUTLINES.filter(b=>b.kind!=='podium'||b.name==='Food Court'||b.name==='W6').flatMap(b=>hasEntrances(b)?towerWalls(b).pieces.filter(p=>!p.bottom).map(p=>p.pts):[b.pts]);
}
function buildEntrances(scene,b) {
  const glass=new THREE.MeshLambertMaterial({color:'#92b6c4',transparent:true,opacity:.42});
  const frame=new THREE.MeshLambertMaterial({color:'#657780'}),cream=new THREE.MeshLambertMaterial({color:'#eee8d9'});
  const sign=canvasTex(256,64,g=>{g.fillStyle='#7a1f17';g.fillRect(0,0,256,64);g.fillStyle='white';g.textAlign='center';g.font='bold 36px sans-serif';g.fillText('SIT '+b.name,128,45);});
  for(const e of towerWalls(b).entrances) {
    const group=new THREE.Group();group.position.set(e.x,0,e.z);group.rotation.y=e.angle;scene.add(group);
    const box=(w,h,d,x,y,z,mat)=>{const m=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),mat);m.position.set(x,y,z);group.add(m);return m;};
    for(const side of [-1,1]) {
      box(.12,2.8,.25,side*1.4,1.4,0,frame);
      // The two glass leaves are held open inside the facade, leaving a walk-through gap.
      box(.06,2.55,1.2,side*1.3,1.3,.65,glass);
      box(.09,.08,1.2,side*1.3,2.6,.65,frame);
      box(.09,.08,1.2,side*1.3,.04,.65,frame);
    }
    box(2.9,.14,.25,0,2.8,0,frame);box(3.5,.18,1.4,0,3.15,-.5,cream);
    const label=new THREE.Mesh(new THREE.PlaneGeometry(2,.5),new THREE.MeshBasicMaterial({map:sign,side:THREE.DoubleSide}));label.position.set(0,3.48,-.6);label.rotation.y=Math.PI;group.add(label);
    box(2.8,.025,2.6,0,.02,0,cream);
  }
}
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
  // Reserve the new linkway, station and mall apron, including overhanging crowns.
  if(x+radius>18 && x-radius<120 && z+radius>-60 && z-radius<-17)return false;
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
  // Cut an actual opening for the visual-only escalator well; its rim is collidable.
  const paving = new THREE.Shape([[-450,-450],[450,-450],[450,450],[-450,450]].map(p => new THREE.Vector2(...p)));
  paving.holes.push(new THREE.Path([[53,35],[53,44],[61,44],[61,35]].map(p => new THREE.Vector2(...p))));
  const ground = new THREE.Mesh(new THREE.ShapeGeometry(paving), new THREE.MeshLambertMaterial({ map: photoTex('/assets/textures/rectangular_paving.jpg', 900 / 4) }));
  const uv = ground.geometry.attributes.uv;
  for(let i=0;i<uv.count;i++)uv.setXY(i,uv.getX(i)/900+.5,uv.getY(i)/900+.5);
  ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);

  const flat = (pts, color, y) => { const m = extrude(pts, 0.02, new THREE.MeshLambertMaterial({ color }), y); m.castShadow = false; scene.add(m); return m; };
  flat([[1520, 60], [1575, 60], [1575, 1300], [1520, 1300]].map(P), '#5b5f63', 0.01); // New Punggol Road
  flat([[1100, 95], [1700, 60], [1700, 90], [1100, 125]].map(P), '#8d8a84', 0.02);  // Campus Boulevard link
  flat(GREEN_PTS, '#7fae5f', 0.03).material = new THREE.MeshLambertMaterial({ map: photoTex('/assets/textures/leafy_grass.jpg', 1 / 5) });
  // rain gardens
  for (const [cx, cy, rx, ry] of [[1180, 900, 26, 14], [1060, 620, 20, 10], [970, 465, 22, 40]]) {
    const pond = new THREE.Mesh(new THREE.CircleGeometry(1, 28), new THREE.MeshLambertMaterial({ color: '#5f93a6' }));
    pond.rotation.x = -Math.PI / 2; const [x, z] = P([cx, cy]); pond.position.set(x, 0.07, z); pond.scale.set(rx * M, ry * M, 1); scene.add(pond);
  }

  // Buildings
  for (const b of BUILDING_OUTLINES) {
    const def = BLOCKS[BUILDING_OUTLINES.indexOf(b)];
    // Atriums are open voids: draw only a glass skylight on top so level 5 corridors stay visible.
    if(hasEntrances(b)){
      for(const p of towerWalls(b).pieces){const wall=extrude(p.pts,floorY(3)-.4-p.bottom,MATS.tower,p.bottom);wall.userData.building=true;scene.add(wall);}
      const top=extrude(b.pts,.2,MATS.tower,floorY(3)-.6);top.userData.building=true;scene.add(top);buildEntrances(scene,b);
    }
    const building = b.kind === 'atrium' ? extrude(b.pts, 0.2, MATS.atrium, def.h * STOREY) : extrude(b.pts, (b.kind === 'tower' || b.kind === 'hub' || b.kind === 'core') ? floorY(3)-.4 : def.h * STOREY, MATS[b.kind]);
    building.userData.building = b.kind !== 'atrium'; if(!hasEntrances(b))scene.add(building);else building.geometry.dispose();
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

  const colliders = groundWalls();
  colliders.push(...GROUND_LOBBIES, ...plazaFurniture(scene), ...buildNeighbourhood(scene));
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
// Room primitives use the same material-batched instance path as the Kenney models.
// Cached unit geometry lets each placement vary in size without extra draw calls.
const roomMaterials = new Map();
function roomShape(shape, color) {
  const key = `room-${shape}-${color.replace('#','')}`;
  if (!modelCache.has(`/assets/furniture/${key}.glb`)) {
    let material = roomMaterials.get(color);
    if (!material) {
      material = new THREE.MeshStandardMaterial({color, roughness:.92, metalness:0});
      if(color==='#fff9df') { material.emissive.set(color); material.emissiveIntensity=.65; }
      roomMaterials.set(color, material);
    }
    const geometry = shape==='round' ? new THREE.CylinderGeometry(.5,.5,1,16) :
      shape==='flask' ? new THREE.CylinderGeometry(.15,.5,1,12) : new THREE.BoxGeometry(1,1,1);
    geometry.translate(0,.5,0);
    modelCache.set(`/assets/furniture/${key}.glb`, Promise.resolve({size:new THREE.Vector3(1,1,1),parts:[{geometry,material}]}));
  }
  return key;
}
const names={
  3:[['Seminar Room','Seminar Room'],['Chemistry Lab','Chemistry Teaching Lab']],
  4:[['Lecture Theatre'],['Lecture Theatre']],
  5:[['Tutorial Room','Tutorial Room'],['Student Lounge','Tutorial Room']],
  6:[['Seminar Room','Seminar Room'],['Analytical Lab','Instrumentation Lab']],
  7:[['Tutorial Room','Tutorial Room'],['Design Studio','Design Studio']],
  8:[['Student Lounge','Student Lounge'],['Lecture Theatre']]
};
function furnish(room) {
  const {level:l,x,z,name,w,d}=room, lab=/Lab/.test(name), lecture=/Theatre/.test(name),
    lounge=/Lounge/.test(name), seminar=/Seminar/.test(name), studio=/Studio/.test(name);
  const ink='#252c30', white='#f1f1e9', wood='#cdbb95', grey='#a9afb0', yellow='#dfae28', orange='#cb733c';
  const model=(model,dx,dz,w,h,d,bottom=0,solid=true,rotation=0)=>{
    if(solid) prop(l,x+dx,z+dz,w,h,d,'cream',bottom);
    else fixtures.push({l,x:x+dx,z:z+dz,w,h,d,bottom});
    Object.assign(fixtures[fixtures.length-1],{model,rotation});
  };
  const box=(dx,dz,w,h,d,color,bottom=0,solid=true,shape='box',rotation=0)=>
    model(roomShape(shape,color),dx,dz,w,h,d,bottom,solid,rotation);
  const chair=(dx,dz,bottom=0)=>model('chairDesk',dx,dz,.65,.9,.65,bottom);
  const table=(dx,dz,tw=2.6,td=1.2,color=white,bottom=0)=>{
    // One footprint for the complete table, including the open space below its top.
    box(dx,dz,tw,.76,td,color,bottom);
    fixtures.pop();
    box(dx,dz,tw,.09,td,color,bottom+.72,false);
    for(const sx of [-1,1]) for(const sz of [-1,1]) box(dx+sx*(tw/2-.12),dz+sz*(td/2-.12),.09,.72,.09,grey,bottom,false);
  };
  const screen=(dx,dz,sw=3.6,bottom=1.25)=>{
    box(dx,dz,sw,1.65,.12,ink,bottom,false);
    box(dx,dz+.07,sw-.15,1.48,.025,white,bottom+.08,false);
    box(dx-.3,dz+.09,sw-.65,.18,.03,'#307e91',bottom+1.13,false);
    for(let i=0;i<3;i++) box(dx-.25,dz+.09,sw-.9-i*.3,.07,.03,grey,bottom+.83-i*.23,false);
  };
  const floorColor=lecture?'#777b7d':lounge?'#c9c5b9':seminar?'#cdbfa7':lab?'#b6c1c2':'#d3d0c5';
  box(0,0,w-.25,.025,d-.25,floorColor,.012,false);
  // Fine joints provide a flat wood/tile/carpet decal without obstructing movement.
  for(let dx=-w/2+1;dx<w/2;dx+=seminar?.55:2) box(dx,0,.015,.003,d-.3,seminar?'#b4a58d':'#aaaead',.039,false);
  if(!seminar) for(let dz=-d/2+2;dz<d/2;dz+=2) box(0,dz,w-.3,.003,.015,'#aaaead',.039,false);
  const accent=lecture?'#bdca42':lounge?yellow:lab?'#558c9b':studio?'#cb8061':'#8baea6';
  const wallStart=fixtures.length;
  box(0,-d/2+.15,w-.3,1.3,.2,accent);
  for(const dx of [-w/2+.1,w/2-.1]) box(dx,-.3,.2,1.25,d-.8,white);
  const side=(w-3)/2;
  for(const sign of [-1,1]) box(sign*(1.5+side/2),d/2-.6,side,1.25,.2,white);
  for(const p of fixtures.slice(wallStart)) p.partition=true;
  // Lights stay near the perimeter to keep the overhead camera's central view clear.
  for(const dx of [-w/2+2,w/2-2]) for(const dz of [-d/2+2,0,d/2-2]) box(dx,dz,1.15,.06,1.15,'#fff9df',3.32,false);
  if(lecture) {
    screen(0,-d/2+.3,5.8);
    table(-w/2+3,-d/2+1.3,2.6,1,wood);
    model('computerScreen',-w/2+3,-d/2+1.3,.65,.45,.2,.81,false);
    // Two long desk banks leave a 2.4 m central aisle and >1.2 m row aisles.
    const bank=(w-7)/2;
    for(let row=0;row<3;row++) {
      const dz=-2.4+row*2.6, rise=row*.12;
      for(const sign of [-1,1]) {
        const dx=sign*(1.2+bank/2);
        box(dx,dz+.2,bank,.08,1.45,'#64696c',rise,false);
        table(dx,dz,bank,.65,wood,rise);
        box(dx,dz-.26,bank,.58,.06,white,rise+.12,false);
        for(let q=-bank/2+.4;q<bank/2;q+=.35) for(const h of [.28,.43,.58]) box(dx+q,dz-.30,.045,.045,.012,grey,rise+h,false);
        for(let q=-bank/2+.6;q<bank/2;q+=1.2) chair(dx+q,dz+.75,rise);
      }
    }
    for(const dx of [-w/4,w/4]) {
      box(dx,0,.07,.6,.07,ink,2.75,false);
      box(dx,0,2,1,.16,ink,1.9,false);
      box(dx,2,.5,.22,.55,grey,2.9,false);
      box(dx,1.72,.15,.13,.04,ink,2.94,false);
    }
  } else if(lab) {
    for(const dx of [-w/2+2,w/2-2]) {
      box(dx,-d/2+.8,2.4,2.5,1.15,grey);
      box(dx,-d/2+1.39,2.1,1.25,.04,ink,.9,false);
      box(dx,-d/2+1.43,1.85,.7,.03,'#638792',1.15,false);
      box(dx,-d/2+1.5,2.1,.09,.5,white,.88,false);
    }
    for(const dx of [-3.4,3.4]) for(const dz of [-.6,2.7]) {
      box(dx,dz,4,.83,1.1,grey);
      box(dx,dz,4.15,.1,1.25,wood,.83,false);
      for(const sx of [-1.4,-.5,.5,1.4]) {
        box(dx+sx,dz+.56,.7,.65,.035,'#c6cccc',.1,false);
        box(dx+sx,dz+.59,.28,.04,.025,ink,.6,false);
      }
      box(dx+1.3,dz,.65,.025,.65,ink,.94,false);
      box(dx+1.3,dz-.3,.04,.35,.04,grey,.94,false);
      box(dx+1.15,dz-.3,.35,.04,.04,grey,1.26,false);
      for(const sx of [-1.5,-.8,0]) {
        box(dx+sx,dz,.32,.36,.32,'#b7dce0',.94,false,'flask');
        box(dx+sx,dz+.03,.26,.18,.26,'#189ed0',.95,false,'flask');
        box(dx+sx,dz,.09,.15,.09,'#d4eceb',1.29,false,'round');
      }
      box(dx+.6,dz,.5,.25,.4,dz<0?'#3274af':orange,.94,false);
      for(const sx of [-1,1]) model('chair',dx+sx,dz+.95,.5,.65,.5);
    }
    if(/Analytical|Instrumentation/.test(name)) for(const dx of [-3.4,3.4]) {
      box(dx,-.6,1,.65,.7,white,.94,false);
      box(dx,-.22,.65,.35,.025,'#385966',1.12,false);
    }
  } else if(lounge) {
    // Two curved modular arcs, each segment has its own conservative collider.
    for(const sign of [-1,1]) for(let i=0;i<5;i++) {
      const a=(i-2)*.34, dx=sign*(2.1+Math.cos(a)*1.5), dz=Math.sin(a)*1.5;
      box(dx,dz,.8,.44,.8,yellow,.12,true,'box',-sign*a);
      box(dx+sign*.32,dz,.18,.55,.8,yellow,.5,false,'box',-sign*a);
    }
    for(const dx of [-2.1,2.1]) model('tableRound',dx,0,1.2,.55,1.2);
    // Window-facing orange pods and a low glazed wall.
    box(0,-d/2+.18,w-.6,1.35,.06,'#9fbec5',1.3,false);
    for(const dx of [-3,0,3]) {
      box(dx,-d/2+1.3,1.15,.48,1.15,orange,.12,true,'round');
      box(dx,-d/2+1.65,1,.55,.35,orange,.5,false);
    }
    const fx=-w/2+2;
    table(fx,2.8,2.2,1.25,ink);
    box(fx,2.8,1.95,.08,1,'#527b61',.82,false);
    for(let i=0;i<4;i++) {
      box(fx-.75+i*.5,2.8,.035,.035,1.6,grey,.99,false);
      for(const dz of [-.3,.3]) box(fx-.75+i*.5,2.8+dz,.1,.22,.1,i%2?orange:white,.88,false);
    }
    box(w/2-1.1,-1,1.1,1.8,.9,ink);
    screen(w/2-1.1,-.52,.85,.9);
    box(w/2-1.1,-.35,1.05,.12,.4,orange,.8,false);
    table(w/2-2,2.8,2.7,.65,wood);
    for(const dx of [w/2-2.8,w/2-1.2]) box(dx,3.8,.5,.65,.5,orange,0,true,'round');
    box(-w/2+.3,-1,.15,1,2,ink,1.5,false);
    model('pottedPlant',-w/2+1,-d/2+1,.65,1.7,.65);
  } else {
    screen(0,-d/2+.25,studio?4:3.6);
    box(-w/2+2.6,-d/2+.3,3.5,1.2,.06,white,1.1,false);
    table(w/2-2.2,-d/2+1.2,2,1,wood);
    for(const dx of [-3.4,3.4]) for(const dz of [-1.5,2.3]) {
      table(dx,dz,3.2,1.45,studio?wood:white);
      for(const sx of [-.9,.9]) for(const sz of [-1,1]) chair(dx+sx,dz+sz*.95);
      if(!seminar) for(const sx of [-.8,.8]) {
        model('computerScreen',dx+sx,dz,.65,.42,.12,.81,false);
        model('computerKeyboard',dx+sx,dz+.3,.55,.035,.22,.81,false);
      }
    }
    if(studio) {
      model('bookcaseOpen',-w/2+1,-d/2+1,1.2,1.8,.5);
      for(const dx of [-3.4,3.4]) box(dx,-1.3,.65,.35,.5,accent,.81,false,'flask');
    }
  }
  // This visual chair is the activity seat: its feet must remain walkable for NPCs.
  model('chairDesk',0,d/2-1.3,.65,.9,.65,0,false);
}
for(const l of FLOORS.filter(l=>l>2)) for(const [tower,ti,px,pz] of [['W5',0,440,1097],['W3',1,1040,1092]]) {
  const list=names[l][ti];
  for(let i=0;i<list.length;i++) {
    const theatre=/Theatre/.test(list[i]), w=theatre?34:16, d=12;
    const [x,cz]=P([px,pz]);
    const rx=x+(theatre?9:i*18), z=cz-.4-d/2, area=rect(rx,z,w,d);
    const room={level:l,name:`${tower} ${list[i]} ${l}0${i+1}`,x:rx,z,w,d,area,seat:[rx,z+d/2-1.3]};
    ROOMS.push(room);FLOOR_AREAS[l].push(area);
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
export const LIFTS = [stop('A',2,934.375,1045,-Math.PI/2,'Plaza'),stop('B',2,1244,800,-Math.PI/2,'Campus Green')];
for(const l of FLOORS.filter(l=>l>2)) {
  LIFTS.push(stop('A',l,962,1092,Math.PI/2,descriptions[l]),stop('B',l,1346,760,0,descriptions[l]),stop('D',l,362,1097,Math.PI/2,descriptions[l]));
}
for(const l of [4,5])LIFTS.push(stop('C',l,1386,375,-Math.PI/2,l===4?'Library & Archives':'Library · Canopy Walk'));
// The trigger stays 1.5 m in front of the door; the shaft extends back to the facade/core.
const liftBounds = d => {
  const fx=Math.sin(d.angle),fz=Math.cos(d.angle);
  return rect(d.p[0]-fx*2.8,d.p[1]-fz*2.8,2.6,2.6);
};
export const GROUND_LOBBIES = LIFTS.filter(d=>d.level===2).map(liftBounds);
FLOOR_OBSTACLES[2].push(...groundWalls(),...GROUND_LOBBIES);
for(const d of LIFTS.filter(d=>d.level>2)) FLOOR_OBSTACLES[d.level].push(liftBounds(d));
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
  mats.liftmetal=mats.metal;mats.liftcream=mats.cream;mats.liftframe=new THREE.MeshLambertMaterial({color:'#34434a'});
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
  for(const l of FLOORS) instanceModels(LEVEL_GROUPS[l], fixtures.filter(p=>p.l===l&&p.model&&!p.partition).map(p=>({...p,y:floorY(l)+p.bottom})));
  for(const p of fixtures.filter(p=>p.partition)) {
    const wall=new THREE.Mesh(new THREE.BoxGeometry(p.w,p.h,p.d).translate(0,p.h/2,0),new THREE.MeshLambertMaterial({color:'#e6dfcf'}));
    wall.position.set(p.x,floorY(p.l)+p.bottom,p.z);
    Object.assign(wall.userData,{building:true,level:p.l,name:buildingAt(p.x,p.z),height:p.h});
    ROOM_WALLS.push(wall);LEVEL_GROUPS[p.l].add(wall);
  }
  // One ceiling group per building/floor, outside the floor batches and camera blockers.
  for(const l of FLOORS.filter(l=>l>2)) for(const name of new Set(BUILDING_OUTLINES.map(b=>b.name))) {
    const g=new THREE.Group(),lights=[];Object.assign(g.userData,{level:l,name});g.visible=false;
    const polygons=BUILDING_OUTLINES.filter(b=>b.name===name&&b.kind!=='podium').map(b=>b.pts);
    if(name==='W1'&&[4,5].includes(l))polygons.push(LIBRARY,LIBRARY_ENTRY);
    for(const r of ROOMS.filter(r=>r.level===l&&r.w&&buildingAt(r.x,r.z)===name))polygons.push(...bridgePlateParts(r.area).outside);
    for(const pts of polygons) {
      const slab=extrude(pts,.16,mats.cream,floorY(l)+3.4);slab.userData.building=false;g.add(slab);
      const xs=pts.map(p=>p[0]),zs=pts.map(p=>p[1]);
      for(let x=Math.min(...xs)+2;x<Math.max(...xs);x+=6)for(let z=Math.min(...zs)+2;z<Math.max(...zs);z+=6) {
        if(!inside([x,z],pts))continue;
        lights.push(new THREE.Matrix4().makeTranslation(x,floorY(l)+3.37,z));
      }
    }
    const panels=new THREE.InstancedMesh(new THREE.BoxGeometry(1.2,.04,.6),mats.glow,lights.length);
    lights.forEach((m,i)=>panels.setMatrixAt(i,m));g.add(panels);
    CEILINGS.push(g);scene.add(g);
  }
  for(const lift of LIFTS) {
    at=lift.level;
    const y=floorY(at),[x,z]=lift.p,fx=Math.sin(lift.angle),fz=Math.cos(lift.angle);
    const part=(w,h,d,u,v,depth,kind)=>box(w,h,d,x+Math.cos(lift.angle)*u+fx*depth,y+v,z-Math.sin(lift.angle)*u+fz*depth,kind,lift.angle);
    const height=at===2?floorY(3)-.4:STOREY;
    part(2.6,height,2.6,0,height/2,-2.8,'liftcream');
    part(1.9,2.65,.12,0,1.325,-1.44,'liftframe');
    for(const u of [-.4,.4])part(.78,2.3,.08,u,1.17,-1.35,'liftmetal');
    part(.035,2.3,.09,0,1.17,-1.30,'liftframe');
    part(.22,.5,.1,1.1,1.25,-1.42,'liftmetal');
    part(.08,.08,.11,1.1,1.28,-1.35,'glow');
    part(2.8,.035,2.1,0,.025,-.3,'liftcream');
    const label=canvasTex(128,64,g=>{g.fillStyle='#203943';g.fillRect(0,0,128,64);g.fillStyle='#fff3c4';g.font='bold 40px sans-serif';g.textAlign='center';g.fillText('L'+at,64,47);});
    const display=new THREE.Mesh(new THREE.PlaneGeometry(.65,.32),new THREE.MeshBasicMaterial({map:label}));
    display.position.set(x-fx*1.425,y+2.95,z-fz*1.425);display.rotation.y=lift.angle;LEVEL_GROUPS[at].add(display);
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
    || x < CAMPUS_BOUNDS.x1 + 3 || x > CAMPUS_BOUNDS.x2 - 3 || z < CAMPUS_BOUNDS.z1 + 3 || z > CAMPUS_BOUNDS.z2 - 3;
  let n = 0;
  for (let x = CAMPUS_BOUNDS.x1 + 6; x < CAMPUS_BOUNDS.x2 - 4; x += 8.5) for (let z = CAMPUS_BOUNDS.z1 + 6; z < CAMPUS_BOUNDS.z2 - 4; z += 8.5) {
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

// Ground-level Punggol context, deliberately simplified rather than a surveyed site plan.
// All repeated solid parts share one instanced draw per colour; signs use canvas text.
function buildNeighbourhood(scene) {
  const group = new THREE.Group(); group.name = 'Punggol Coast neighbourhood'; scene.add(group);
  const colors = { cream:'#f2eee5', white:'#faf9f4', metal:'#53666b', glass:'#7398a5', dark:'#253b46', teal:'#86cfc5', blue:'#1F3A93', purple:'#9900AA', paving:'#d8d4c9', yellow:'#e7cb71' };
  const batches = new Map(), colliders = [], models = [];
  const footprint = (x,z,w,d) => [[x-w/2,z-d/2],[x+w/2,z-d/2],[x+w/2,z+d/2],[x-w/2,z+d/2]];
  function box(kind,x,y,z,w,h,d,solid=false) {
    if(!batches.has(kind))batches.set(kind,[]);
    batches.get(kind).push(new THREE.Matrix4().makeScale(w,h,d).setPosition(x,y,z));
    if(solid)colliders.push(footprint(x,z,w,d));
  }
  function sign(text,x,y,z,w,h,bg='white',fg='dark',roundel=false) {
    if(roundel){
      sign(text,x+.6,y,z,w-1.2,h,bg,fg);
      const map=canvasTex(256,256,g=>{g.fillStyle=colors.purple;g.fillRect(0,0,256,256);g.fillStyle='#fff';g.font='bold 72px system-ui';g.textAlign='center';g.textBaseline='middle';g.fillText('NE18',128,132);});
      const badge=new THREE.Mesh(new THREE.CircleGeometry(h*.46,32),new THREE.MeshBasicMaterial({map,side:THREE.DoubleSide}));
      badge.position.set(x-w/2+h*.6,y,z+.01);group.add(badge);return;
    }
    const map=canvasTex(1024,256,(g,cw,ch)=>{
      g.fillStyle=colors[bg];g.fillRect(0,0,cw,ch);
      g.fillStyle=colors[fg];g.font='600 90px system-ui';g.textAlign='center';g.textBaseline='middle';g.fillText(text,512,130,960);
    });
    const mesh=new THREE.Mesh(new THREE.PlaneGeometry(w,h),new THREE.MeshBasicMaterial({map,side:THREE.DoubleSide}));
    mesh.position.set(x,y,z);group.add(mesh);
  }
  function canopy(x,z,w,d,y=3.3) {
    box('cream',x,y,z,w,.22,d);box('metal',x,y-.15,z+d/2,w,.12,.12);
    const bays=Math.max(1,Math.ceil(w/7));
    for(let i=0;i<=bays;i++)for(const side of [-1,1])box('metal',x-w/2+.3+(w-.6)*i/bays,y/2,z+side*(d/2-.3),.16,y,.16,true);
  }
  // The east link crosses the existing road on a clearly marked pedestrian table.
  box('paving',69,.065,-22,102,.09,6);
  canopy(58,-22,80,4.8);
  for(let x=66;x<74;x+=1.25)box('white',x,.12,-22,.65,.025,4.2);
  canopy(64,-26.5,5,9);canopy(77,-26.5,5,9);
  sign('MRT / Mall  >',29,2.65,-19.55,5,.65,'dark','white');
  sign('<  SIT Campus Heart',85,2.65,-19.55,6,.65,'dark','white');

  // Station forecourt: an open canopy, gates and two escalators descending into a dark well.
  canopy(58,-39,20,20,4.1);
  box('purple',58,3.45,-28.95,19,.9,.18);
  sign('Punggol Coast',58,3.45,-28.84,9.5,.86,'white','dark',true);
  sign('North East Line / To city',58,2.72,-29,8,.42,'dark','white');
  box('dark',57,-2.9,-39.5,8,.2,9);
  box('metal',53.08,-1,-39.5,.16,4,9);
  box('metal',60.92,-1,-39.5,.16,4,9);
  box('dark',57,-1,-43.92,8,4,.16);
  // Guard the visual shaft and gates: underground travel is not part of gameplay.
  colliders.push(footprint(57,-39.5,8,9));
  for(const x of [55,59]) {
    for(let i=0;i<18;i++){
      const z=-35.25-i*.46,y=-.08-i*.15;
      box('metal',x,y-.08,z,2.5,.16,.46);
      box('yellow',x,y+.015,z+.2,2.5,.025,.045);
      for(const side of [-1,1])box('dark',x+side*1.35,y+.85,z,.12,.13,.5);
    }
  }
  for(const x of [52.5,55.5,58.5,61.5]){
    box('metal',x,.52,-33, .48,1.04,1.6,true);
    box('blue',x,1.06,-32.7,.32,.08,.3);
    box('teal',x+.6,.65,-33,.7,.7,.08,true);
  }
  for(const x of [52.7,61.3])box('metal',x,.55,-39.5,.12,1.1,9,true);

  // Three-storey mall with a recessed, accessible arcade on the south frontage.
  box('cream',98,5.7,-46,40,11.4,26,true);
  box('glass',98,7.2,-32.91,39,6.8,.14);
  for(const y of [4.1,7.5,10.9])box('white',98,y,-32.8,40,.24,.3);
  for(let x=79;x<=117;x+=3)box('cream',x,7.4,-32.75,.12,6.7,.25);
  box('cream',98,11.65,-46,41,.45,27);
  sign('Punggol Coast Mall',98,10,-32.56,18,1.1,'cream','dark');
  box('paving',98,.07,-29,42,.1,8);
  canopy(98,-29,41,7,3.65);
  // Punggol Coast Mall shops: the recessed interiors sit in front of the main shell.
  // Keep every fixture behind z=-27.7 so the covered pedestrian route remains clear.
  Object.assign(colors,{peach:'#dca78d',pink:'#efd5db',mint:'#8acfc0',wood:'#d5cbbb',steel:'#b9c5c5',black:'#24252a'});
  const shopStatic = new Map();
  function fixture(geometry,material,x,y,z,rotation=0) {
    const matrix=new THREE.Matrix4().compose(new THREE.Vector3(x,y,z),new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,1,0),rotation),new THREE.Vector3(1,1,1));
    geometry.applyMatrix4(matrix);
    if(!shopStatic.has(material))shopStatic.set(material,[]);
    shopStatic.get(material).push(geometry);
  }
  const shopMats=Object.fromEntries(Object.entries(colors).map(([k,color])=>[k,new THREE.MeshLambertMaterial({color})]));
  const glow=new THREE.MeshBasicMaterial({color:'#ffe7a0'});
  const glass=new THREE.MeshPhongMaterial({color:'#c2e2e8',transparent:true,opacity:.13,shininess:65,depthWrite:false,side:THREE.DoubleSide});
  function cylinder(kind,x,y,z,r,h,segments=16){fixture(new THREE.CylinderGeometry(r,r,h,segments),shopMats[kind],x,y,z);}
  function art(draw,x,y,z,w,h,cw=1024,ch=512,transparent=false,lit=false){
    const map=canvasTex(cw,ch,draw);map.anisotropy=8;map.wrapS=map.wrapT=THREE.ClampToEdgeWrapping;
    const params={map,transparent,side:THREE.DoubleSide,alphaTest:transparent?.02:0};
    const material=lit?new THREE.MeshBasicMaterial(params):new THREE.MeshLambertMaterial(params);
    const mesh=new THREE.Mesh(new THREE.PlaneGeometry(w,h),material);mesh.position.set(x,y,z);group.add(mesh);return mesh;
  }
  function lettering(lines,x,y,z,w,h,color,bg=null,lit=false){
    return art((g,cw,ch)=>{if(bg){g.fillStyle=bg;g.fillRect(0,0,cw,ch);}g.fillStyle=color;g.textAlign='center';g.textBaseline='middle';g.font=`600 ${ch*.76/lines.length}px Arial`;lines.forEach((t,i)=>g.fillText(t,cw/2,ch*(i+.5)/lines.length,cw*.94));},x,y,z,w,h,2048,Math.max(256,Math.round(2048*h/w)),!bg,lit);
  }
  function pane(x,z,w,h,rotation=0){
    const mesh=new THREE.Mesh(new THREE.PlaneGeometry(w,h),glass);mesh.position.set(x,h/2+.13,z);mesh.rotation.y=rotation;group.add(mesh);
    // Match each glass segment with a thin rotated polygon, not a solid bounding box.
    const c=Math.cos(rotation),s=Math.sin(rotation);
    colliders.push([[-w/2,-.055],[w/2,-.055],[w/2,.055],[-w/2,.055]].map(([u,v])=>[x+u*c+v*s,z-u*s+v*c]));
  }
  function cup(x,y,z,brand='mint'){
    fixture(new THREE.CylinderGeometry(.105,.075,.26,12),shopMats[brand],x,y+.13,z);
    cylinder('white',x,y+.27,z,.115,.025);box('black',x+.025,y+.37,z,.022,.2,.022);
  }
  for(const x of [86,108]){
    box('white',x,.14,-30.3,17,.12,5.1);
    box(x===86?'peach':'white',x,1.78,-32.72,17,3.3,.12);
    for(const side of [-1,1])box('white',x+side*8.45,1.8,-30.35,.16,3.35,4.85,true);
    box('white',x,3.45,-30.3,17,.16,5.1);
    for(const dx of [-6,-2,2,6])for(const z of [-31.6,-29])fixture(new THREE.CylinderGeometry(.11,.11,.025,16),glow,x+dx,3.35,z);
  }

  // Playmade: timber fascia, peach kitchen and pastel polygon counter cladding.
  const woodMap=canvasTex(1024,256,(g,w,h)=>{
    g.fillStyle='#cec6b4';g.fillRect(0,0,w,h);
    for(let i=0;i<360;i++){const x=(i*71.17)%w;g.strokeStyle=i%3?'rgba(98,87,65,.10)':'rgba(255,255,245,.22)';g.lineWidth=1+i%3;g.beginPath();g.moveTo(x,0);g.bezierCurveTo(x-5,80,x+6,170,x+2,h);g.stroke();}
    for(let x=0;x<w;x+=128){g.fillStyle='rgba(80,70,55,.18)';g.fillRect(x,0,2,h);}
  });woodMap.anisotropy=8;
  const timber=new THREE.MeshLambertMaterial({map:woodMap});
  fixture(new THREE.BoxGeometry(17,.85,.3),timber,86,3.1,-27.95);
  lettering(['play MADE'],86,3.15,-27.785,5.2,.65,'#f5f5ff',null,true);
  fixture(new THREE.BoxGeometry(12,.09,.12),glow,88.1,2.63,-27.95);
  box('white',88,.71,-28.8,12.4,1.12,.85,true);
  fixture(new THREE.BoxGeometry(12.4,.12,.88),timber,88,.2,-28.8);
  box('white',88,1.31,-28.8,12.65,.12,1.02);
  art((g,w,h)=>{
    g.fillStyle='#f4f1ec';g.fillRect(0,0,w,h);
    const tri=(c,pts)=>{g.fillStyle=c;g.beginPath();pts.forEach(([x,y],i)=>i?g.lineTo(x*w,y*h):g.moveTo(x*w,y*h));g.closePath();g.fill();g.strokeStyle='#77766f';g.lineWidth=3;g.stroke();};
    tri('#eed5df',[[.23,0],[1,0],[1,1],[.78,1]]);tri('#8acebd',[[.23,0],[.78,1],[.12,1]]);tri('#f4ce5e',[[0,.5],[.12,1],[0,1]]);
    g.fillStyle='#202326';g.textAlign='center';g.font='100px Arial';g.fillText('play',w*.53,h*.46);g.font='bold 90px Arial';g.fillText('MADE',w*.58,h*.78);
    g.beginPath();g.arc(w*.53,h*.5,h*.43,.5,5.6);g.lineWidth=7;g.strokeStyle='#202326';g.stroke();
  },88,.76,-28.365,12.4,1.02,4096,337);
  fixture(new THREE.BoxGeometry(12.4,.055,.06),glow,88,.25,-28.34);
  box('wood',87.5,1.06,-32.17,12,.12,.62);
  for(let i=0;i<8;i++){
    const x=84.2+i*.9;cylinder('steel',x,1.52,-32.15,.28,.79);cylinder('black',x,1.94,-32.15,.29,.065);
    box('black',x,1.35,-31.83,.09,.12,.14);box('cream',x,1.66,-31.865,.22,.27,.015);
    for(const dx of [-.34,.34])box('black',x+dx,1.7,-32.15,.08,.22,.09);
  }
  for(const [i,x] of [89,92].entries()){
    box('black',x,2.96,-29.7,.07,.75,.07);box('black',x,2.43,-29.7,2.8,1.18,.13);
    art((g,w,h)=>{
      g.fillStyle=i?'#f4c4d8':'#c5f1ed';g.fillRect(0,0,w,h);g.fillStyle='#f8e29b';g.beginPath();g.moveTo(0,h);g.lineTo(w,0);g.lineTo(w,h);g.fill();
      g.fillStyle='#213d4b';g.font='bold 62px Arial';g.fillText(i?'Fresh handmade pearls':'Hot Favourites',35,75);
      for(let j=0;j<6;j++){
        const cx=80+(j%3)*325,cy=130+Math.floor(j/3)*190;
        g.fillStyle=['#dc898c','#d6a068','#91b89a'][j%3];g.fillRect(cx,cy,65,108);g.fillStyle='#fff';g.fillRect(cx-5,cy-5,75,10);
        g.fillStyle='#35424a';for(let k=0;k<5;k++){g.beginPath();g.arc(cx+10+k*10,cy+94-(k%2)*8,5,0,Math.PI*2);g.fill();}
        g.font='bold 22px Arial';g.fillText(['Milk tea','Fruit tea','Pearl tea'][j%3],cx+82,cy+25);g.font='18px Arial';g.fillText('Freshly brewed',cx+82,cy+62);g.fillText('Handmade daily',cx+82,cy+92);
      }
    },x,2.43,-29.625,2.67,1.06,1024,512,false,true);
  }
  lettering(['CASH','PAYMENT'],83.5,1.14,-28.27,1.15,.48,'#223237','#a9dfdf');
  box('white',93,1.69,-28.75,.8,.77,.32);box('black',93,1.73,-28.57,.65,.59,.02);
  art((g,w,h)=>{g.fillStyle='#cef2e3';g.fillRect(0,0,w,h);g.fillStyle='#315450';g.font='bold 60px Arial';g.textAlign='center';g.fillText('ORDER HERE',w/2,95);for(let i=0;i<6;i++){g.fillStyle=['#eda3b5','#e5c97d','#86beb3'][i%3];g.fillRect(85+i%3*280,180+Math.floor(i/3)*145,180,100);}},93,1.73,-28.55,.58,.52);
  lettering(['SELF KIOSK'],93,2.23,-28.55,1.5,.28,'#24252a','#eadcaa');
  box('wood',79.8,.58,-28.65,4.2,.95,.3,true);pane(79.8,-28.46,4.2,2.45);
  for(const [i,y] of [1.05,1.62,2.18].entries())art((g,w,h)=>{g.fillStyle=['#efb8cf','#a0d8dd','#f1dc8e'][i];g.beginPath();g.arc(w/2,h/2,h*.46,0,Math.PI*2);g.fill();g.fillStyle='#fff';g.textAlign='center';g.font='bold 48px Arial';g.fillText(['HANDMADE','FRESH','PEARLS'][i],w/2,h*.53);},80.65,y,-28.38,.59,.52,512,512,true);
  for(const x of [85,88.8]){
    cylinder('steel',x,.69,-27.85,.055,1.05);cylinder('steel',x,.18,-27.85,.2,.07);cylinder('black',x,1.23,-27.85,.09,.09);
    colliders.push(footprint(x,-27.85,.35,.35));
  }
  box('black',86.9,1.15,-27.85,3.8,.13,.045);
  cup(84.6,1.38,-28.7);cup(85,1.38,-28.7,'pink');
  box('wood',86,1.61,-28.8,.36,.47,.24);
  lettering(['play','MADE'],86,1.61,-28.67,.3,.3,'#35413c','#d5cbbb');

  // Luckin Coffee: curved clear frontage and white interior with the blue service bar.
  box('blue',103.15,.73,-30.55,5.3,1.18,.8,true);box('white',103.15,1.36,-30.55,5.5,.1,.94);
  box('blue',103.15,1.7,-32.62,5.6,2.6,.04);
  box('white',104.5,1.1,-32.05,2.1,.12,.7);
  box('steel',104.6,1.61,-32.03,1.35,.86,.5);box('black',104.6,1.5,-31.75,1.15,.4,.035);
  for(const x of [104.25,104.8]){box('steel',x,1.4,-31.68,.06,.2,.14);cup(x,1.17,-31.65,'blue');}
  cylinder('black',105.6,1.75,-32.08,.18,.5);cylinder('steel',105.6,1.34,-32.08,.15,.35);
  for(let i=0;i<10;i++)for(let j=0;j<5;j++){
    const geo=new THREE.CylinderGeometry(.15,.15,.05,20);geo.rotateX(Math.PI/2);fixture(geo,shopMats.steel,107.2+i*.64,1.12+j*.42,-32.61);
    const lid=new THREE.CylinderGeometry(.125,.125,.07,20);lid.rotateX(Math.PI/2);fixture(lid,shopMats.white,107.2+i*.64,1.12+j*.42,-32.58);
  }
  for(const x of [109.2,113.3]){
    box('white',x,.42,-31.7,2.8,.58,.65,true);box('blue',x,.75,-31.7,2.8,.15,.68);box('blue',x,1.03,-32.02,2.8,.5,.12);
    cylinder('white',x,.83,-30.35,.56,.09);cylinder('steel',x,.48,-30.35,.055,.64);cylinder('white',x,.19,-30.35,.28,.06);
    for(const dx of [-.9,.9]){
      box('white',x+dx,.55,-29.9,.5,.08,.48);box('white',x+dx,.87,-29.66,.5,.58,.07);
      for(const lx of [-.19,.19])for(const lz of [-.18,.18])box('white',x+dx+lx,.34,-29.9+lz,.045,.4,.045);
    }
    colliders.push(footprint(x,-30.25,2.4,1.4));cup(x,.88,-30.35,'blue');
  }
  // Rounded left corner joins the straight glass frontage; right end leaves a 1.5 m entry.
  const arc=[];for(let i=0;i<=10;i++){const t=Math.PI-i*Math.PI/20;arc.push([102+2.4*Math.cos(t),-30.5+2.4*Math.sin(t)]);}
  arc.push([114.9,-28.1]);
  for(let i=1;i<arc.length;i++){
    const [ax,az]=arc[i-1],[bx,bz]=arc[i],length=Math.hypot(bx-ax,bz-az),angle=-Math.atan2(bz-az,bx-ax);
    pane((ax+bx)/2,(az+bz)/2,length,3.12,angle);
    fixture(new THREE.BoxGeometry(length,.055,.06),shopMats.steel,(ax+bx)/2,.15,(az+bz)/2,angle);
    fixture(new THREE.BoxGeometry(length,.055,.06),shopMats.steel,(ax+bx)/2,3.28,(az+bz)/2,angle);
    box('steel',ax,1.72,az,.035,3.14,.035);
  }
  for(const x of [105.2,108.4,111.6,114.9])box('steel',x,1.72,-28.1,.025,3.14,.035);
  lettering(['luckin coffee'],110.2,2.92,-28.025,6.9,.65,'#ffffff',null,true);
  lettering(['LUCK','IN','HAND'],113.25,1.95,-28.015,1.55,1.35,'#1F3A93');
  art((g,w,h)=>{
    g.fillStyle='#1F3A93';g.beginPath();g.arc(w/2,h/2,w*.48,0,Math.PI*2);g.fill();
    g.strokeStyle='#fff';g.lineWidth=17;g.lineCap='round';
    for(const side of [-1,1]){
      const path=pts=>{g.beginPath();pts.forEach(([x,y],i)=>i?g.lineTo(w/2+x*side,y):g.moveTo(w/2+x*side,y));g.stroke();};
      path([[25,220],[65,150],[75,65]]);path([[60,160],[120,120],[140,70]]);path([[65,140],[25,100]]);
    }
    g.fillStyle='#fff';g.beginPath();g.moveTo(207,205);g.lineTo(170,175);g.lineTo(190,242);g.lineTo(231,302);g.lineTo(245,375);g.lineTo(283,375);g.lineTo(280,300);g.lineTo(322,242);g.lineTo(342,175);g.lineTo(300,205);g.closePath();g.fill();
    g.font='28px Arial';g.textAlign='center';g.fillText('luckin coffee',256,440);
  },101.2,2.55,-28.05,1.25,1.25,512,512,true,true);
  cup(102,1.41,-30.4,'blue');cup(102.4,1.41,-30.4,'blue');
  box('wood',103,1.64,-30.4,.35,.46,.23);
  for(const [material,pieces] of shopStatic){
    const geometry=mergeGeometries(pieces,false);pieces.forEach(p=>p.dispose());
    const mesh=new THREE.Mesh(geometry,material);mesh.castShadow=mesh.receiveShadow=true;group.add(mesh);
  }

  // Taxi/bus waiting area stays out of the campus-to-station route.
  canopy(58,-12,15,4,2.9);
  sign('BUS / TAXI',58,2.5,-9.92,6,.55,'blue','white');
  box('blue',66,1.6,-12,.18,3.2,.18,true);
  sign('BUS',66,2.6,-11.85,1.1,.65,'blue','white');
  for(const x of [53,58,63]){models.push({model:'bench',x,z:-12.5,h:.85,w:2,d:.5});colliders.push(footprint(x,-12.5,2,.5));}
  for(const [x,z] of [[45,-53],[73,-55],[122,-52],[122,-14]]){
    box('cream',x,.3,z,2.6,.6,2.6,true);
    models.push({kit:'nature',model:'tree_palmTall',x,z,y:.6,h:7,radius:2});
  }
  for(const [kind,matrices] of batches){
    const mesh=new THREE.InstancedMesh(new THREE.BoxGeometry(1,1,1),new THREE.MeshLambertMaterial({color:colors[kind]}),matrices.length);
    matrices.forEach((matrix,i)=>mesh.setMatrixAt(i,matrix));mesh.castShadow=mesh.receiveShadow=true;group.add(mesh);
  }
  instanceModels(group,models);
  return colliders;
}
