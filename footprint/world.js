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
const LABELS = [
  ['Block W3', 1100, 1095, 50], ['Block W5', 470, 1095, 50], ['Block W1 Â· Learning Hub', 1350, 260, 46],
  ['Block W6', 450, 680, 49], ['Campus Green', 1110, 760, 8], ['The Node', 1310, 260, 12],
  ['Food Court', 1318, 880, 9], ['Campus Boulevard â†’ Punggol Coast Mall & MRT', 1450, 120, 10]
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
    const building = extrude(b.pts, def.h * STOREY, MATS[b.kind]); building.userData.building = true; scene.add(building);
    if (b.kind === 'core') { // green wall strips on the corner cores, as on the real towers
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

  for (const [text, px, py, storeys] of LABELS) { const [x, z] = P([px, py]); label(scene, text, x, storeys * STOREY / 4.5 + 3, z); }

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
function corridor(a,b,width=3.6) {
  const dx=b[0]-a[0], dz=b[1]-a[1], len=Math.hypot(dx,dz), nx=-dz/len*width/2, nz=dx/len*width/2;
  // Small overlapping ends keep the inset corridors connected at bends.
  const ex=dx/len*.75, ez=dz/len*.75;
  return [[a[0]-ex+nx,a[1]-ez+nz],[a[0]-ex-nx,a[1]-ez-nz],[b[0]+ex-nx,b[1]+ez-nz],[b[0]+ex+nx,b[1]+ez+nz]];
}
export const UPPER_AREAS = [...bridgePaths.flatMap(path=>path.slice(1).map((b,i)=>corridor(path[i],b))),LIBRARY,LIBRARY_ENTRY];
const rect = (x,z,w,d) => [[x-w/2,z-d/2],[x+w/2,z-d/2],[x+w/2,z+d/2],[x-w/2,z+d/2]];
const shelves = [[1332,215],[1362,215],[1338,255],[1368,255]].map(P);
const tables = [[1368,295],[1335,300]].map(P);
export const UPPER_OBSTACLES = [...shelves.map(([x,z])=>rect(x,z,1,4)),...tables.map(([x,z])=>rect(x,z,2.8,3.4))];
export const UPPER_IDLE = [[1378,335],[1375,370]].map(P);
function stop(id,level,px,py,angle,title,group) {return {id,level,p:P([px,py]),angle,title,group};}
export const LIFTS = [
  stop('A0','ground',936,1045,-Math.PI/2,'Ground · Plaza','A'),
  stop('A5','upper',932,1060,-Math.PI/2,'Level 5 · Link Bridge','A'),
  stop('B0','ground',1234,800,-Math.PI/2,'Ground · Campus Green','B'),
  stop('B5','upper',1365,729,Math.PI,'Level 5 · Canopy Walk to Library','B'),
  stop('C5','upper',1386,375,-Math.PI/2,'Level 5 · Library','B')
];

export const GROUND_LOBBIES = LIFTS.filter(d=>d.level==='ground').map(d=>{
  const doorX=d.p[0]+.9, facadeX=P([d.group==='A'?945:1255,0])[0];
  return rect((doorX+facadeX)/2,d.p[1],facadeX-doorX+.3,1.6);
});

// Inset each convex floor polygon so a person's radius stays behind the glass.
function inset(pts,r) {
  const area=pts.reduce((sum,a,i)=>{const b=pts[(i+1)%pts.length];return sum+a[0]*b[1]-b[0]*a[1];},0), sign=Math.sign(area);
  const lines=pts.map((a,i)=>{const b=pts[(i+1)%pts.length],dx=b[0]-a[0],dz=b[1]-a[1],len=Math.hypot(dx,dz);return {a:[a[0]-sign*dz/len*r,a[1]+sign*dx/len*r],d:[dx,dz]};});
  return lines.map((l,i)=>{const prev=lines[(i+lines.length-1)%lines.length],cross=prev.d[0]*l.d[1]-prev.d[1]*l.d[0];const q=[l.a[0]-prev.a[0],l.a[1]-prev.a[1]],t=(q[0]*l.d[1]-q[1]*l.d[0])/cross;return [prev.a[0]+prev.d[0]*t,prev.a[1]+prev.d[1]*t];});
}
const safeAreas=UPPER_AREAS.map(p=>inset(p,.55));
// W5's facade meets the first bridge exactly at its endpoint. Retreat the two
// end vertices by a body width so neither the player nor an NPC clips that wall.
{
  const [a,b]=bridgePaths[0],len=Math.hypot(b[0]-a[0],b[1]-a[1]);
  for(const i of [0,1]){safeAreas[0][i][0]+=(b[0]-a[0])/len*.9;safeAreas[0][i][1]+=(b[1]-a[1])/len*.9;}
}
function project(p,pts) {
  if(inside([p.x,p.z],pts)) return [p.x,p.z];
  let best,dist=Infinity;
  pts.forEach((a,i)=>{const b=pts[(i+1)%pts.length],dx=b[0]-a[0],dz=b[1]-a[1],t=Math.max(0,Math.min(1,((p.x-a[0])*dx+(p.z-a[1])*dz)/(dx*dx+dz*dz))),q=[a[0]+dx*t,a[1]+dz*t],d=(p.x-q[0])**2+(p.z-q[1])**2;if(d<dist){dist=d;best=q;}});
  return best;
}
export function upperWalkable(x,z) {
  if(!safeAreas.some(pts=>{const q=project({x,z},pts);return Math.hypot(q[0]-x,q[1]-z)<1e-6;}))return false;
  return !UPPER_OBSTACLES.some(pts=>inside([x,z],pts)||Math.hypot(...project({x,z},pts).map((v,i)=>v-(i?z:x)))<.55);
}
export function clampUpper(p,previous) {
  const q=safeAreas.map(pts=>project(p,pts)).sort((a,b)=>(a[0]-p.x)**2+(a[1]-p.z)**2-(b[0]-p.x)**2-(b[1]-p.z)**2)[0];
  p.x=q[0];p.z=q[1];
  collide(p,UPPER_OBSTACLES,.55,false);
  if(!upperWalkable(p.x,p.z) && previous){p.x=previous.x;p.z=previous.z;}
  p.y=UPPER_Y;
}

function buildUpper(scene) {
  const cream=new THREE.MeshLambertMaterial({color:'#e6dfcf'}), metal=new THREE.MeshLambertMaterial({color:'#657780'});
  const glass=new THREE.MeshLambertMaterial({color:'#a9d1dc',transparent:true,opacity:.28,side:THREE.DoubleSide});
  const wood=new THREE.MeshLambertMaterial({color:'#a3764e'}), glow=new THREE.MeshBasicMaterial({color:'#ffe5a5'});
  function box(w,h,d,x,y,z,mat,angle=0) {const m=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),mat);m.position.set(x,y,z);m.rotation.y=angle;m.receiveShadow=true;m.userData.building=true;scene.add(m);return m;}
  const edgeBatches=new Map();
  function edge(a,b,y,h,mat,width=.09) {
    const dx=b[0]-a[0],dz=b[1]-a[1],matrix=new THREE.Matrix4();
    matrix.compose(new THREE.Vector3((a[0]+b[0])/2,y,(a[1]+b[1])/2),new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,1,0),-Math.atan2(dz,dx)),new THREE.Vector3(Math.hypot(dx,dz),h,width));
    if(!edgeBatches.has(mat))edgeBatches.set(mat,[]);edgeBatches.get(mat).push(matrix);
  }
  // Draw only exposed union edges, leaving all junctions and the Library entrance open.
  for(const pts of UPPER_AREAS) {
    const deck=extrude(pts,.3,cream,UPPER_Y-.3);scene.add(deck);
    const roof=extrude(pts,.15,cream,UPPER_Y+3.4);roof.userData.building=true;scene.add(roof);
    pts.forEach((a,i)=>{const b=pts[(i+1)%pts.length],steps=Math.ceil(Math.hypot(b[0]-a[0],b[1]-a[1])/.4);
      for(let k=0;k<steps;k++) {
        const at=t=>[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t],mid=at((k+.5)/steps);
        if(UPPER_AREAS.some(other=>other!==pts&&inside(mid,other)))continue;
        const aa=at(k/steps),bb=at((k+1)/steps);
        edge(aa,bb,UPPER_Y+1.35,2.7,glass);edge(aa,bb,UPPER_Y+1.1,.06,metal);
      }
    });
  }
  for(const [mat,transforms] of edgeBatches){const mesh=new THREE.InstancedMesh(new THREE.BoxGeometry(1,1,1),mat,transforms.length);transforms.forEach((matrix,i)=>mesh.setMatrixAt(i,matrix));mesh.userData.building=true;scene.add(mesh);}
  const books=canvasTex(256,256,(g,w,h)=>{g.fillStyle='#694d37';g.fillRect(0,0,w,h);for(let row=0;row<4;row++){for(let x=6;x<w-6;x+=12){g.fillStyle=['#a85d48','#5c8184','#bda95b','#576884'][(x/12+row|0)%4];g.fillRect(x,row*64+7,9,48);}g.fillStyle='#dab58a';g.fillRect(0,row*64+57,w,7);}});
  const shelfMesh=new THREE.InstancedMesh(new THREE.BoxGeometry(1,2.2,4),new THREE.MeshLambertMaterial({map:books}),shelves.length);
  const matrix=new THREE.Matrix4();shelves.forEach(([x,z],i)=>shelfMesh.setMatrixAt(i,matrix.makeTranslation(x,UPPER_Y+1.1,z)));shelfMesh.userData.building=true;scene.add(shelfMesh);
  for(const [x,z] of tables){box(1.8,.12,2.5,x,UPPER_Y+.78,z,wood);box(.25,.75,1.8,x,UPPER_Y+.375,z,metal);for(const dx of [-1,1]){box(.6,.08,.65,x+dx,UPPER_Y+.45,z,wood);box(.08,.7,.65,x+dx*1.3,UPPER_Y+.7,z,wood);}}
  // Benches occupy the outer deck margin; the central 3.6 m corridor stays free.
  const [a,b]=bridgePaths[0].slice(1),dx=b[0]-a[0],dz=b[1]-a[1],len=Math.hypot(dx,dz),angle=-Math.atan2(dz,dx);
  for(const t of [.25,.5,.75]) {const x=a[0]+dx*t-dz/len*1.45,z=a[1]+dz*t+dx/len*1.45;
    box(2,.15,.5,x,UPPER_Y+.5,z,wood,angle);
    UPPER_OBSTACLES.push(rect(x,z,2.2,.65));
  }
  for(const path of bridgePaths) for(let i=0;i<path.length-1;i++){const a=path[i],b=path[i+1];for(let t=.2;t<1;t+=.3)box(.7,.08,.35,a[0]+(b[0]-a[0])*t,UPPER_Y+3.2,a[1]+(b[1]-a[1])*t,glow);}
  for(const [px,py] of [[1330,220],[1375,260],[1365,310]]){const [x,z]=P([px,py]);box(1.4,.1,.8,x,UPPER_Y+3.2,z,glow);const light=new THREE.PointLight('#ffdba0',9,13,2);light.position.set(x,UPPER_Y+2.8,z);scene.add(light);}
  const [lx,lz]=P([1378,395]);label(scene,'Library',lx,UPPER_Y+2.7,lz);
  for(const lift of LIFTS) {
    const y=lift.level==='upper'?UPPER_Y:0,[x,z]=lift.p,fx=Math.sin(lift.angle),fz=Math.cos(lift.angle);
    // The landing sits in front of the visible door, safely inside its walkable area.
    const doorX=x-fx*.9,doorZ=z-fz*.9;
    if(lift.level==='ground'){
      const facadeX=P([lift.group==='A'?945:1255,0])[0];
      box(facadeX-doorX,2.55,1.6,(facadeX+doorX)/2,y+1.275,doorZ,metal);
    }
    if(lift.level==='upper')UPPER_OBSTACLES.push(rect(doorX,doorZ,Math.abs(fx)>.5?.3:1.6,Math.abs(fx)>.5?1.6:.3));
    box(1.6,2.55,.22,doorX,y+1.275,doorZ,metal,lift.angle);
    box(1.3,2.25,.25,doorX+fx*.04,y+1.15,doorZ+fz*.04,cream,lift.angle);
    box(.04,2.25,.28,doorX+fx*.06,y+1.15,doorZ+fz*.06,metal,lift.angle);
    box(1.6,.3,.3,doorX,y+2.7,doorZ,glow,lift.angle);
    label(scene,`LIFT ${lift.id[0]} ${lift.level==='ground'?'?':'?'}`,doorX,y+3.2,doorZ);
  }
}
