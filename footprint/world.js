import * as THREE from 'three';

// SIT Punggol Campus Heart, simplified. Shapes were traced by hand from the level 2 and
// level 5 plans (pixel coordinates at 0.26 m per pixel), so sizes and positions are close
// to the real campus but not exact. Origin is the middle of Campus Green; north is -z.
const M = 0.26, OX = 1110, OY = 760;
const P = ([px, py]) => [(px - OX) * M, (py - OY) * M];
const STOREY = 4.5;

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
const BRIDGES = [
  { y: 4, path: [[605, 1068], [660, 1050], [940, 1060]] },
  { y: 4, path: [[1365, 735], [1380, 560], [1395, 470], [1380, 390]] }
];
const LABELS = [
  ['Block W3', 1100, 1095, 50], ['Block W5', 470, 1095, 50], ['Block W1 · Learning Hub', 1350, 260, 46],
  ['Block W6', 450, 680, 49], ['Campus Green', 1110, 760, 8], ['The Node', 1310, 260, 12],
  ['Food Court', 1318, 880, 9], ['Campus Boulevard → Punggol Coast Mall & MRT', 1450, 120, 10]
];
// Playable area: the campus heart (Campus Green and the plaza under the W4 bridge).
// The rest of the campus stays visible as scenery.
export const MAP_BOUNDS = { x1: P([640, 0])[0], x2: P([1250, 0])[0], z1: P([0, 560])[1], z2: P([0, 1100])[1] };
export const SPAWN = P([780, 1000]);
export const FOOTPRINTS = BLOCKS.map(b => ({ name: b.name, kind: b.kind, pts: b.pts.map(P) }));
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

function label(scene, text, x, y, z) {
  const c = document.createElement('canvas'), g = c.getContext('2d');
  g.font = 'bold 40px system-ui'; c.width = Math.ceil(g.measureText(text).width) + 36; c.height = 62;
  g.font = 'bold 40px system-ui'; g.fillStyle = 'rgba(255,255,255,.92)';
  g.beginPath(); g.roundRect(0, 0, c.width, c.height, 14); g.fill();
  g.fillStyle = '#7a1f17'; g.fillRect(0, 0, 8, c.height);
  g.fillStyle = '#1b2228'; g.textBaseline = 'middle'; g.fillText(text, 22, 33);
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthWrite: false }));
  s.scale.set(c.width / 12, c.height / 12, 1); s.position.set(x, y, z); scene.add(s);
}

function inside([x, z], pts) {
  let hit = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, zi] = pts[i], [xj, zj] = pts[j];
    if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) hit = !hit;
  }
  return hit;
}

export function buildWorld(scene) {
  // Ground: paving, roads, campus green
  const paving = canvasTex(128, 128, (g, w) => {
    g.fillStyle = '#d6d2c8'; g.fillRect(0, 0, w, w);
    g.strokeStyle = '#c4bfb3'; g.lineWidth = 2;
    for (let i = 0; i <= w; i += 32) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i, w); g.moveTo(0, i); g.lineTo(w, i); g.stroke(); }
  }, [120, 120]);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(900, 900), new THREE.MeshLambertMaterial({ map: paving }));
  ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);

  const flat = (pts, color, y) => { const m = extrude(pts, 0.02, new THREE.MeshLambertMaterial({ color }), y); m.castShadow = false; scene.add(m); return m; };
  flat([[1520, 60], [1575, 60], [1575, 1300], [1520, 1300]].map(P), '#5b5f63', 0.01); // New Punggol Road
  flat([[1100, 95], [1700, 60], [1700, 90], [1100, 125]].map(P), '#8d8a84', 0.02);  // Campus Boulevard link
  const grass = canvasTex(128, 128, (g, w) => { g.fillStyle = '#7fae5f'; g.fillRect(0, 0, w, w); for (let i = 0; i < 900; i++) { g.fillStyle = Math.random() < .5 ? '#73a356' : '#8cb96a'; g.fillRect(Math.random() * w, Math.random() * w, 2, 3); } }, [0.15, 0.15]);
  flat(GREEN_PTS, '#7fae5f', 0.03).material = new THREE.MeshLambertMaterial({ map: grass });
  // rain gardens
  for (const [cx, cy, rx, ry] of [[1180, 900, 26, 14], [1060, 620, 20, 10], [1460, 500, 22, 40]]) {
    const pond = new THREE.Mesh(new THREE.CircleGeometry(1, 28), new THREE.MeshLambertMaterial({ color: '#5f93a6' }));
    pond.rotation.x = -Math.PI / 2; const [x, z] = P([cx, cy]); pond.position.set(x, 0.07, z); pond.scale.set(rx * M, ry * M, 1); scene.add(pond);
  }

  // Buildings
  for (const b of FOOTPRINTS) {
    const def = BLOCKS[FOOTPRINTS.indexOf(b)];
    const building = extrude(b.pts, def.h * STOREY, MATS[b.kind]); building.userData.building = true; scene.add(building);
    if (b.kind === 'core') { // green wall strips on the corner cores, as on the real towers
      const [x, z] = b.pts.reduce((a, p) => [a[0] + p[0] / 8, a[1] + p[1] / 8], [0, 0]);
      for (const a of [0.4, 2.0, 3.6, 5.2]) {
        const g = new THREE.Mesh(new THREE.BoxGeometry(1.2, def.h * STOREY * 0.9, 5), new THREE.MeshLambertMaterial({ color: '#4c8a43' }));
        g.position.set(x + Math.cos(a) * 12.2, def.h * STOREY * 0.48, z + Math.sin(a) * 12.2); g.rotation.y = -a; scene.add(g);
      }
    }
  }

  // Canopy walk bridges at level 5
  const bridgeMat = new THREE.MeshLambertMaterial({ color: '#efece6' }), glassMat = new THREE.MeshLambertMaterial({ color: '#a7c3cf', transparent: true, opacity: .5 });
  for (const br of BRIDGES) {
    const pts = br.path.map(P);
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, az] = pts[i], [bx, bz] = pts[i + 1], len = Math.hypot(bx - ax, bz - az), y = br.y * STOREY;
      const g = new THREE.Group(); g.position.set((ax + bx) / 2, 0, (az + bz) / 2); g.rotation.y = -Math.atan2(bz - az, bx - ax);
      const deck = new THREE.Mesh(new THREE.BoxGeometry(len + 2, 0.8, 5), bridgeMat); deck.position.y = y; deck.castShadow = true;
      const roof = new THREE.Mesh(new THREE.BoxGeometry(len + 2, 0.3, 6), bridgeMat); roof.position.y = y + 3.6;
      const glassA = new THREE.Mesh(new THREE.BoxGeometry(len + 2, 2.8, 0.1), glassMat); glassA.position.set(0, y + 2, 2.4);
      const glassB = glassA.clone(); glassB.position.z = -2.4;
      g.add(deck, roof, glassA, glassB); scene.add(g);
    }
  }

  // Forest courtyard: instanced trees across Campus Green, plus a few along the edges
  const spots = [];
  const [gx1, gz1] = P([985, 560]), [gx2, gz2] = P([1240, 965]);
  for (let tries = 0; spots.length < 170 && tries < 4000; tries++) {
    const p = [gx1 + Math.random() * (gx2 - gx1), gz1 + Math.random() * (gz2 - gz1)];
    const [cx] = P([1110, 0]);
    if (inside(p, GREEN_PTS) && Math.abs(p[0] - cx) > 6) spots.push(p); // keep a path open through the middle
  }
  for (const px of [[700, 1000], [860, 990], [640, 900], [520, 930], [1470, 620], [1180, 480], [860, 820]]) spots.push(P(px));
  const trunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.25, 0.35, 4, 6), new THREE.MeshLambertMaterial({ color: '#6b5440' }), spots.length);
  const crown = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(2.8, 1), new THREE.MeshLambertMaterial({ color: '#3f7a3a' }), spots.length);
  crown.castShadow = true;
  const mtx = new THREE.Matrix4(), color = new THREE.Color();
  spots.forEach(([x, z], i) => {
    const s = 0.8 + Math.random() * 0.9;
    mtx.makeScale(1, s, 1).setPosition(x, 2 * s, z); trunk.setMatrixAt(i, mtx);
    mtx.makeScale(s, s * 0.9, s).setPosition(x, 4 * s + 1.6, z); crown.setMatrixAt(i, mtx);
    crown.setColorAt(i, color.setHSL(0.28 + Math.random() * 0.05, 0.4, 0.27 + Math.random() * 0.1));
  });
  scene.add(trunk, crown);

  for (const [text, px, py, storeys] of LABELS) { const [x, z] = P([px, py]); label(scene, text, x, storeys + 4, z); }

  // Low hedges mark the edge of the playable area, skipping stretches inside buildings.
  const hedge = new THREE.InstancedMesh(new THREE.BoxGeometry(2.1, 1.1, 1.2), new THREE.MeshLambertMaterial({ color: '#3f7a3a' }), 400);
  let hn = 0; const { x1, x2, z1, z2 } = MAP_BOUNDS, hm = new THREE.Matrix4();
  const edges = [[x1, z1, x2, z1], [x2, z1, x2, z2], [x2, z2, x1, z2], [x1, z2, x1, z1]];
  for (const [ax, az, bx, bz] of edges) {
    const len = Math.hypot(bx - ax, bz - az), rot = Math.atan2(bz - az, bx - ax);
    for (let d = 1; d < len && hn < 400; d += 2) {
      const x = ax + (bx - ax) * d / len, z = az + (bz - az) * d / len;
      if (FOOTPRINTS.some(b => inside([x, z], b.pts))) continue;
      hm.makeRotationY(-rot).setPosition(x, 0.55, z); hedge.setMatrixAt(hn++, hm);
    }
  }
  hedge.count = hn; hedge.castShadow = true; scene.add(hedge);

  const colliders = FOOTPRINTS.filter(b => b.kind !== 'podium' || b.name === 'Food Court' || b.name === 'W6').map(b => b.pts);
  return { colliders, inside };
}

// Resolve both penetration and the person's radius near an exterior wall.
export function collide(p, colliders, r = 0.6) {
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
  p.x = Math.max(MAP_BOUNDS.x1+r,Math.min(MAP_BOUNDS.x2-r,p.x));
  p.z = Math.max(MAP_BOUNDS.z1+r,Math.min(MAP_BOUNDS.z2-r,p.z));
}
export { inside };
