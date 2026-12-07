import * as THREE from 'three';

// SIT Punggol Campus Heart, simplified. Shapes were traced by hand from the level 2 and
// level 5 plans (pixel coordinates at 0.26 m per pixel), so sizes and positions are close
// to the real campus but not exact. Origin is the middle of Campus Green; north is -z.
const M = 0.16, OX = 1110, OY = 760;
const P = ([px, py]) => [(px - OX) * M, (py - OY) * M];
export const STOREY = 3.6;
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
export const MAP_BOUNDS = { x1: P([700, 0])[0], x2: P([1245, 0])[0], z1: P([0, 560])[1], z2: P([0, 1090])[1] };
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

export function buildWorld(scene) {
  // Ground: paving, roads, campus green
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(900, 900), new THREE.MeshLambertMaterial({ map: photoTex('assets/textures/rectangular_paving.jpg', 900 / 4) }));
  ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);

  const flat = (pts, color, y) => { const m = extrude(pts, 0.02, new THREE.MeshLambertMaterial({ color }), y); m.castShadow = false; scene.add(m); return m; };
  flat([[1520, 60], [1575, 60], [1575, 1300], [1520, 1300]].map(P), '#5b5f63', 0.01); // New Punggol Road
  flat([[1100, 95], [1700, 60], [1700, 90], [1100, 125]].map(P), '#8d8a84', 0.02);  // Campus Boulevard link
  flat(GREEN_PTS, '#7fae5f', 0.03).material = new THREE.MeshLambertMaterial({ map: photoTex('assets/textures/leafy_grass.jpg', 1 / 5) });
  // rain gardens
  for (const [cx, cy, rx, ry] of [[1180, 900, 26, 14], [1060, 620, 20, 10], [1460, 500, 22, 40]]) {
    const pond = new THREE.Mesh(new THREE.CircleGeometry(1, 28), new THREE.MeshLambertMaterial({ color: '#5f93a6' }));
    pond.rotation.x = -Math.PI / 2; const [x, z] = P([cx, cy]); pond.position.set(x, 0.07, z); pond.scale.set(rx * M, ry * M, 1); scene.add(pond);
  }

  // Buildings
  for (const b of FOOTPRINTS) {
    const def = BLOCKS[FOOTPRINTS.indexOf(b)];
    // Atriums are open voids: draw only a glass skylight on top so level 5 corridors stay visible.
    const building = b.kind === 'atrium' ? extrude(b.pts, 0.2, MATS.atrium, def.h * STOREY) : extrude(b.pts, (b.kind === 'tower' || b.kind === 'hub' || b.kind === 'core') ? floorY(3)-.4 : def.h * STOREY, MATS[b.kind]);
    building.userData.building = b.kind !== 'atrium'; scene.add(building);
    if (b.kind === 'core' && b.name !== 'W3' && b.name !== 'W5') { // green wall strips on the corner cores, as on the real towers
      const [x, z] = b.pts.reduce((a, p) => [a[0] + p[0] / 8, a[1] + p[1] / 8], [0, 0]);
      for (const a of [0.4, 2.0, 3.6, 5.2]) {
        const g = new THREE.Mesh(new THREE.BoxGeometry(1.2, def.h * STOREY * 0.9, 5), new THREE.MeshLambertMaterial({ color: '#4c8a43' }));
        g.position.set(x + Math.cos(a) * (48 * M + 0.5), def.h * STOREY * 0.48, z + Math.sin(a) * (48 * M + 0.5)); g.rotation.y = -a; scene.add(g);
      }
    }
  }

  buildUpper(scene);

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
  colliders.push(...GROUND_LOBBIES);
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
  fixtures.push({l,x,z,w,h,d,kind,bottom});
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
  fixtures.push({l,x,z:z+2,w:.7,h:.45,d:.7,kind:'wood',bottom:0});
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
    prop(l,x+dx,z-3,1.5,.7,1.5,'wood');if(l===8){prop(l,x+dx,z-3,.35,1.8,.35,'wood',.7);prop(l,x+dx,z-3,2.2,1.8,2.2,'green',2);}else prop(l,x+dx,z-3,1.4,.8,1.4,'green',.7);
    prop(l,x+dx,z+2,1.2,.5,2,'wood');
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
FLOOR_OBSTACLES[2].push(...FOOTPRINTS.filter(b=>b.kind!=='podium'||b.name==='Food Court'||b.name==='W6').map(b=>b.pts),...GROUND_LOBBIES);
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

function buildUpper(scene) {
  const books=canvasTex(128,128,(g)=>{g.fillStyle='#694d37';g.fillRect(0,0,128,128);for(let y=0;y<128;y+=32)for(let x=4;x<124;x+=10){g.fillStyle=['#a85d48','#5c8184','#bda95b'][x%3];g.fillRect(x,y+3,7,25);}});
  const mats=Object.fromEntries(Object.entries({cream:'#e6dfcf',metal:'#657780',wood:'#a3764e',green:'#53804b',cushion:'#9da9aa',screen:'#345b70'}).map(([k,color])=>[k,new THREE.MeshLambertMaterial({color})]));
  mats.glass=new THREE.MeshLambertMaterial({color:'#a9d1dc',transparent:true,opacity:.28,side:THREE.DoubleSide,depthWrite:false});
  mats.glow=new THREE.MeshBasicMaterial({color:'#ffe5a5'});
  mats.books=new THREE.MeshLambertMaterial({map:books});
  const batches=new Map();
  function box(w,h,d,x,y,z,kind,angle=0) {
    if(!batches.has(kind))batches.set(kind,[]);
    batches.get(kind).push(new THREE.Matrix4().compose(new THREE.Vector3(x,y,z),new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,1,0),angle),new THREE.Vector3(w,h,d)));
  }
  function edge(a,b,y,h,kind,width=.09){box(Math.hypot(b[0]-a[0],b[1]-a[1]),h,width,(a[0]+b[0])/2,y,(a[1]+b[1])/2,kind,-Math.atan2(b[1]-a[1],b[0]-a[0]));}
  for(const l of FLOORS.filter(l=>l>2)) for(const pts of FLOOR_AREAS[l]) {
    const y=floorY(l);
    // Every corridor/room is a rectangle. The two irregular Library plates share geometry across floors.
    if(pts===LIBRARY){/* Shared Library deck is instanced below. */}
    else {const [a,b,c]=pts;box(Math.hypot(b[0]-a[0],b[1]-a[1]),.25,Math.hypot(c[0]-b[0],c[1]-b[1]),(a[0]+c[0])/2,y-.125,(a[1]+c[1])/2,'cream',-Math.atan2(b[1]-a[1],b[0]-a[0]));}
    pts.forEach((a,i)=>{const b=pts[(i+1)%pts.length],steps=Math.ceil(Math.hypot(b[0]-a[0],b[1]-a[1])/.4);
      for(let k=0;k<steps;k++) {
        const at=t=>[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t],mid=at((k+.5)/steps);
        if(FLOOR_AREAS[l].some(other=>other!==pts&&inside(mid,other)))continue;
        edge(at(k/steps),at((k+1)/steps),y+.55,1.1,'glass');edge(at(k/steps),at((k+1)/steps),y+1.1,.06,'metal');
      }
    });
  }
  const libraryDeck=extrude(LIBRARY,.25,mats.cream);
  const libraryFloors=new THREE.InstancedMesh(libraryDeck.geometry,mats.cream,2);
  [4,5].forEach((l,i)=>libraryFloors.setMatrixAt(i,new THREE.Matrix4().makeTranslation(0,floorY(l)-.25,0)));
  libraryFloors.receiveShadow=true;libraryFloors.userData.building=true;scene.add(libraryFloors);
  for(const p of fixtures)box(p.w,p.h,p.d,p.x,floorY(p.l)+p.bottom+p.h/2,p.z,p.kind);
  for(const lift of LIFTS) {
    const y=floorY(lift.level),[x,z]=lift.p,fx=Math.sin(lift.angle),fz=Math.cos(lift.angle),offset=lift.level===2?.9:1.5,doorX=x-fx*offset,doorZ=z-fz*offset;
    if(lift.level===2){const facadeX=P([lift.group==='A'?945:1255,0])[0];box(facadeX-doorX,2.55,1.6,(facadeX+doorX)/2,y+1.275,doorZ,'metal');}
    box(1.6,2.55,.22,doorX,y+1.275,doorZ,'metal',lift.angle);
    box(1.3,2.25,.25,doorX+fx*.04,y+1.15,doorZ+fz*.04,'cream',lift.angle);
    box(.04,2.25,.28,doorX+fx*.06,y+1.15,doorZ+fz*.06,'metal',lift.angle);
    box(1.6,.3,.3,doorX,y+2.7,doorZ,'glow',lift.angle);
  }
  for(const [kind,transforms] of batches){const mesh=new THREE.InstancedMesh(new THREE.BoxGeometry(1,1,1),mats[kind],transforms.length);transforms.forEach((m,i)=>mesh.setMatrixAt(i,m));mesh.receiveShadow=true;mesh.userData.building=kind!=='glass'&&kind!=='glow';scene.add(mesh);}
}
