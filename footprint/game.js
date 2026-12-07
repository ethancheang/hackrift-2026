import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { buildWorld, collide, SPAWN, MAP_BOUNDS, FOOTPRINTS, GREEN_PTS } from './world.js';
import { FINDINGS } from './persona.js';
import { PREPARED_LABEL, revealQueue, needsClarify, askClarify, hideClarify, showDebrief } from './flow.js';

const $ = s => document.querySelector(s);
const scene = new THREE.Scene();
scene.background = new THREE.Color('#cbdfe7');
scene.fog = new THREE.Fog('#cbdfe7', 160, 480);
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
$('#world').append(renderer.domElement);
const camera = new THREE.PerspectiveCamera(55, 1, .1, 650);
function resize() {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize); resize();
scene.add(new THREE.HemisphereLight('#e6f3ff', '#9b9671', 1.7));
const sun = new THREE.DirectionalLight('#ffe2b5', 2.1);
sun.position.set(-80, 140, 65); sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -95, right: 95, top: 95, bottom: -95, near: 1, far: 400 });
sun.shadow.normalBias = .035;
scene.add(sun, sun.target);
const { colliders, inside } = buildWorld(scene);
const buildings = [];
scene.traverse(o => { if (o.userData.building) buildings.push(o); });
scene.updateMatrixWorld(true);

const style = document.createElement('style');
style.textContent = `#minimap{position:fixed;right:14px;bottom:14px;width:min(220px,32vw);height:auto;border-radius:10px;box-shadow:0 4px 16px #17202a30;pointer-events:none}#prepared-tag{display:block;font-size:11px;font-weight:400;margin-top:2px}#bubble{z-index:3;cursor:pointer}#help{max-width:58vw}#choices{position:fixed;z-index:5;bottom:90px;left:50%;transform:translateX(-50%);display:flex;gap:8px}#hud{gap:8px;font-size:14px}@media(max-width:550px){#hud{align-items:flex-start}#hud>button{max-width:145px;font-size:12px}#help{font-size:11px}}`;
document.head.append(style);
const hudText = $('#count').parentElement;
hudText.replaceChildren();
const count = document.createElement('span'); count.id = 'count'; count.textContent = '0';
hudText.append(count, '/3 strangers');
const tag = document.createElement('small'); tag.id = 'prepared-tag'; tag.textContent = PREPARED_LABEL; hudText.append(tag);
$('#help').textContent = 'WASD / arrows: walk Â· Shift: sprint Â· Drag: orbit Â· Scroll: zoom Â· Space / click: dismiss';

// A shared walkability graph keeps walkers and approaching strangers out of buildings.
const radius = .5, grid = 4, nodes = [], lookup = new Map();
const obstacles = colliders.map(pts => ({pts,
  x1:Math.min(...pts.map(p=>p[0]))-radius-.05, x2:Math.max(...pts.map(p=>p[0]))+radius+.05,
  z1:Math.min(...pts.map(p=>p[1]))-radius-.05, z2:Math.max(...pts.map(p=>p[1]))+radius+.05
}));
function walkable(x, z) {
  if (x < MAP_BOUNDS.x1 + radius || x > MAP_BOUNDS.x2 - radius || z < MAP_BOUNDS.z1 + radius || z > MAP_BOUNDS.z2 - radius) return false;
  for (const b of obstacles) {
    if(x<b.x1 || x>b.x2 || z<b.z1 || z>b.z2) continue;
    if(inside([x,z],b.pts)) return false;
    for(let i=0,j=b.pts.length-1;i<b.pts.length;j=i++) {
      const [ax,az]=b.pts[j],[bx,bz]=b.pts[i],dx=bx-ax,dz=bz-az;
      const t=THREE.MathUtils.clamp(((x-ax)*dx+(z-az)*dz)/(dx*dx+dz*dz),0,1);
      if((x-ax-t*dx)**2+(z-az-t*dz)**2<(radius+.05)**2) return false;
    }
  }
  return true;
}
function clear(a, b) {
  const steps = Math.ceil(a.distanceTo(b) / .4);
  for (let i = 0; i <= steps; i++) {
    const t = steps ? i / steps : 0;
    if (!walkable(a.x + (b.x-a.x)*t, a.z + (b.z-a.z)*t)) return false;
  }
  return true;
}
for (let x = MAP_BOUNDS.x1 + grid, i = 0; x < MAP_BOUNDS.x2; x += grid, i++) {
  for (let z = MAP_BOUNDS.z1 + grid, j = 0; z < MAP_BOUNDS.z2; z += grid, j++) {
    if (walkable(x,z)) { const n = { p: new THREE.Vector3(x,0,z), i,j, links:[] }; nodes.push(n); lookup.set(`${i},${j}`, n); }
  }
}
for (const n of nodes) for (const [di,dj] of [[1,0],[0,1],[1,1],[1,-1]]) {
  const b = lookup.get(`${n.i+di},${n.j+dj}`); if (b && clear(n.p,b.p)) {n.links.push(b);b.links.push(n);}
}
function nearest(p) {
  return nodes.slice().sort((a,b) => a.p.distanceToSquared(p)-b.p.distanceToSquared(p)).find(n => clear(p,n.p));
}
const spawn = new THREE.Vector3(SPAWN[0],0,SPAWN[1]);
const reachable = [], seen = new Set(), seed = nearest(spawn);
if (seed) { reachable.push(seed); seen.add(seed); }
for (let i = 0; i < reachable.length; i++) for (const n of reachable[i].links) if (!seen.has(n)) { seen.add(n); reachable.push(n); }
function randomSpot() { return reachable[Math.floor(Math.random()*reachable.length)].p.clone(); }
function route(a,b) {
  if (clear(a,b)) return [b.clone()];
  const start = nearest(a), end = nearest(b);
  if (!start || !end) return [];
  const queue = [start], parent = new Map([[start,null]]);
  for (let i = 0; i < queue.length && !parent.has(end); i++) for (const n of queue[i].links) if (!parent.has(n)) { parent.set(n,queue[i]); queue.push(n); }
  if (!parent.has(end)) return [];
  const result = [b.clone()];
  for (let n = end; n; n = parent.get(n)) result.unshift(n.p.clone());
  return result;
}

const VOICES = { kai:'O3B4h9iVPqH69Lunrme0', jacqueline:'keq9BWrGRYbiHfZFjX0i', kopi:'i9SZdx1xJqqryIiaFdmN', alyssa:'SuG4FbxBzXRts1WBLBrE', amir:'PHS7Re4X5gu9oeMk7Pms' };
const roles = [
  ['female-a','Girl with a laptop','alyssa'], ['female-b','Student in a hoodie','alyssa'],
  ['female-c','Auntie with a tote bag','jacqueline'], ['female-d','Lady with an umbrella','jacqueline'],
  ['female-e','Girl with headphones','alyssa'], ['female-f','Auntie on her phone','jacqueline'],
  ['male-b','Student with headphones','kai'], ['male-c','Guy in a blue cap','amir'],
  ['male-d','Uncle on his phone','kopi'], ['male-e','Runner in black','kai'], ['male-f','Uncle with kopi','kopi']
];
const player = new THREE.Group(); player.position.copy(spawn); scene.add(player);
const npcs = [];
let playerActor, ready = false;
function character(gltf, mesh = new THREE.Group()) {
  const model = clone(gltf.scene);
  const bounds = new THREE.Box3().setFromObject(model), height = bounds.max.y-bounds.min.y;
  model.scale.multiplyScalar(1.7/height);
  model.position.y -= bounds.min.y*1.7/height;
  model.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  mesh.add(model); scene.add(mesh);
  const mixer = new THREE.AnimationMixer(model), actions = new Map(gltf.animations.map(c => [c.name,mixer.clipAction(c)]));
  const actor = { mesh,mixer,actions,animation:null };
  animate(actor,'idle'); return actor;
}
function animate(actor,name) {
  if (actor.animation === name) return;
  const next = actor.actions.get(name) || actor.actions.get('idle');
  if (!next) return;
  const previous = actor.actions.get(actor.animation);
  next.reset().play(); if (previous) next.crossFadeFrom(previous,.22,true);
  actor.animation = name;
}
const startButton = $('#start'); startButton.textContent = 'Loading campusâ€¦'; startButton.disabled = true;
const loader = new GLTFLoader();
Promise.all(['male-a',...roles.map(r=>r[0])].map(id => loader.loadAsync(`./assets/characters/character-${id}.glb`))).then(models => {
  playerActor = character(models[0],player);
  for (let i=0;i<30;i++) {
    const k=i%roles.length, [,name,voice]=roles[k], actor=character(models[k+1]);
    actor.mesh.position.copy(i<8 ? reachable.slice().sort((a,b)=>a.p.distanceToSquared(spawn)-b.p.distanceToSquared(spawn))[12+i*3].p : randomSpot());
    npcs.push({...actor,name,voice:VOICES[voice],state:'idle',pause:Math.random()*3,path:[],speed:1.1+Math.random()*.7});
  }
  ready=true; startButton.textContent='Start walking'; startButton.disabled=!$('#ok').checked;
}).catch(error => { console.error('Character loading failed',error); startButton.textContent='Could not load characters. Reload to retry.'; });

let playing=false, playerName='Alex', clock=0, nextEncounter=0, talker=null, encounter=0, completed=0;
const queue=revealQueue(FINDINGS), answers={};
let resolveLine=null, pendingAudio=null;
$('#ok').addEventListener('change',()=>startButton.disabled=!ready || !$('#ok').checked);
$('#form').addEventListener('submit',e=>{
  e.preventDefault(); if(!ready || !$('#ok').checked) return;
  playerName=$('#name').value.trim().split(/\s+/)[0] || 'there';
  $('#intro').hidden=true; $('#hud').hidden=false; $('#help').hidden=false; $('#minimap').hidden=false;
  playing=true; nextEncounter=clock+10; if(!queue.length) finish();
});
$('#end').addEventListener('click',finish);
$('#again').addEventListener('click',()=>location.reload());

// Prefetch through the existing server and guard every asynchronous playback turn.
let audio=null, voiceTurn=0;
const urls=new Set();
fetch('/api/voices').then(r=>r.json()).then(d=>Array.isArray(d.voices)?d.voices:[]).catch(()=>{});
function fetchVoice(text,voice) {
  if(!voice) return Promise.resolve(null);
  const turn=encounter;
  return fetch('/api/tts',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({text,voice})})
    .then(r=>r.ok?r.blob():null).then(blob=>{
      if(!blob || !playing || turn!==encounter) return null;
      const url=URL.createObjectURL(blob); urls.add(url); return url;
    }).catch(()=>null);
}
function stopVoice() { voiceTurn++; audio?.pause(); audio=null; window.speechSynthesis?.cancel(); }
function browserSpeech(text,turn) {
  if(turn!==voiceTurn || !playing || !window.speechSynthesis) return;
  const u=new SpeechSynthesisUtterance(text); u.lang='en-SG'; window.speechSynthesis.speak(u);
}
async function speak(text,clip) {
  stopVoice(); const turn=voiceTurn, url=await clip;
  if(turn!==voiceTurn || !playing) return;
  if(!url) { browserSpeech(text,turn); return; }
  audio=new Audio(url); audio.addEventListener('error',()=>browserSpeech(text,turn),{once:true});
  audio.play().catch(()=>browserSpeech(text,turn));
}
function showLine(text,clip) {
  $('#bubble b').textContent=talker.name; $('#line').textContent=text; $('#bubble').style.display='block';
  speak(text,clip); return new Promise(resolve=>resolveLine=resolve);
}
function dismiss() {
  if(!resolveLine) return;
  stopVoice(); $('#bubble').style.display='none'; const resolve=resolveLine; resolveLine=null; resolve();
}
function releaseClips() { for(const url of urls) URL.revokeObjectURL(url); urls.clear(); }
function startApproach() {
  const candidates=npcs.filter(n=>n.state==='wander'||n.state==='idle').sort((a,b)=>a.mesh.position.distanceToSquared(player.position)-b.mesh.position.distanceToSquared(player.position));
  const n=candidates.find(n=>{ n.path=route(n.mesh.position,player.position); return n.path.length; });
  if(!n) return;
  encounter++; talker=n; n.state='approach'; n.repath=clock+1;
  const f=queue[completed];
  pendingAudio=fetchVoice(needsClarify(f)?f.clarify(playerName):f.line(playerName),n.voice);
}
async function startTalk(n) {
  n.state='talk'; animate(n,'interact-right'); n.mesh.lookAt(player.position);
  const turn=encounter, f=queue[completed];
  answers[f.id]='yes';
  if(needsClarify(f)) {
    $('#bubble b').textContent=n.name; $('#line').textContent=f.clarify(playerName); $('#bubble').style.display='block';
    speak(f.clarify(playerName),pendingAudio);
    const answer=await askClarify();
    if(!playing || turn!==encounter) return;
    stopVoice(); hideClarify(); answers[f.id]=answer;
    const text=answer==='no'?'Oh sorry ah, wrong person':f.line(playerName);
    await showLine(text,fetchVoice(text,n.voice));
  } else await showLine(f.line(playerName),pendingAudio);
  if(!playing || turn!==encounter) return;
  completed++; count.textContent=completed;
  n.state='wander'; n.path=route(n.mesh.position,randomSpot()); talker=null; releaseClips();
  if(completed>=queue.length) finish(); else nextEncounter=clock+10;
}
function finish() {
  if(!playing) return;
  playing=false; encounter++; stopVoice(); dismiss(); hideClarify(); releaseClips(); keys.clear();
  if(talker) { talker.state='idle'; animate(talker,'idle'); } talker=null;
  $('#bubble').style.display='none'; $('#hud').hidden=true; $('#help').hidden=true; $('#minimap').hidden=true;
  showDebrief({findings:FINDINGS,answers,prepared:true});
}

const keys=new Set(); let yaw=Math.PI, pitch=.35, zoom=14, dragging=false, dragDistance=0;
addEventListener('keydown',e=>{
  if(!playing || /INPUT|TEXTAREA|BUTTON/.test(e.target.tagName)) return;
  keys.add(e.key.toLowerCase());
  if(['Space','ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.code)) e.preventDefault();
  if(e.code==='Space' && !e.repeat) dismiss();
});
addEventListener('keyup',e=>keys.delete(e.key.toLowerCase()));
addEventListener('blur',()=>{keys.clear();dragging=false;});
renderer.domElement.addEventListener('pointerdown',e=>{ if(!playing) return; dragging=true;dragDistance=0;renderer.domElement.setPointerCapture(e.pointerId); });
renderer.domElement.addEventListener('pointermove',e=>{if(!dragging)return;dragDistance+=Math.abs(e.movementX)+Math.abs(e.movementY);yaw-=e.movementX*.005;pitch=THREE.MathUtils.clamp(pitch+e.movementY*.004,.12,1.2);});
renderer.domElement.addEventListener('pointerup',()=>{if(dragging && dragDistance<5)dismiss();dragging=false;});
renderer.domElement.addEventListener('pointercancel',()=>dragging=false);
renderer.domElement.addEventListener('wheel',e=>{e.preventDefault();zoom=THREE.MathUtils.clamp(zoom+e.deltaY*.015,6,30);},{passive:false});
$('#bubble').addEventListener('click',dismiss);

const delta=new THREE.Vector3();
function step(n,dt,speed) {
  const target=n.path[0]; if(!target) {animate(n,'idle');return;}
  delta.subVectors(target,n.mesh.position);const d=delta.length();
  if(d<.12){n.path.shift();return;}
  n.mesh.position.addScaledVector(delta,Math.min(d,speed*dt)/d); collide(n.mesh.position,colliders,radius);
  n.mesh.rotation.y=Math.atan2(delta.x,delta.z);animate(n,speed>3?'sprint':'walk');
}
const ray=new THREE.Raycaster(), focus=new THREE.Vector3(), desired=new THREE.Vector3(), direction=new THREE.Vector3();
camera.position.copy(spawn).add(new THREE.Vector3(0,7,-14));
function updateCamera(dt) {
  focus.copy(player.position);focus.y=1.4;
  desired.set(Math.sin(yaw)*Math.cos(pitch),Math.sin(pitch),Math.cos(yaw)*Math.cos(pitch)).multiplyScalar(zoom).add(focus);
  camera.position.lerp(desired,1-Math.exp(-8*dt));
  direction.subVectors(camera.position,focus);const distance=direction.length();direction.normalize();
  ray.set(focus,direction);ray.far=distance+.4;
  const hit=ray.intersectObjects(buildings,false)[0];
  if(hit && hit.distance<distance+.4) camera.position.copy(focus).addScaledVector(direction,Math.max(.2,hit.distance-.4));
  camera.position.y=Math.max(.5,camera.position.y);camera.lookAt(focus);
}
const map=$('#minimap'), ctx=map.getContext('2d'), pad=12;
const scale=Math.min((map.width-pad*2)/(MAP_BOUNDS.x2-MAP_BOUNDS.x1),(map.height-pad*2)/(MAP_BOUNDS.z2-MAP_BOUNDS.z1));
const mx=x=>pad+(x-MAP_BOUNDS.x1)*scale, mz=z=>pad+(z-MAP_BOUNDS.z1)*scale;
function polygon(pts,color) {ctx.fillStyle=color;ctx.beginPath();pts.forEach(([x,z],i)=>i?ctx.lineTo(mx(x),mz(z)):ctx.moveTo(mx(x),mz(z)));ctx.closePath();ctx.fill();}
function minimap() {
  ctx.fillStyle='#f3eee3';ctx.fillRect(0,0,map.width,map.height);polygon(GREEN_PTS,'#98b57b');
  for(const b of FOOTPRINTS)polygon(b.pts,b.kind==='hub'?'#b66a58':'#a5aaac');
  ctx.save();ctx.translate(mx(player.position.x),mz(player.position.z));ctx.rotate(-player.rotation.y);
  ctx.fillStyle='#163d50';ctx.beginPath();ctx.moveTo(0,7);ctx.lineTo(-4,-4);ctx.lineTo(4,-4);ctx.closePath();ctx.fill();ctx.restore();
  if(talker){ctx.fillStyle='#bf3028';ctx.beginPath();ctx.arc(mx(talker.mesh.position.x),mz(talker.mesh.position.z),4,0,Math.PI*2);ctx.fill();}
  ctx.fillStyle='#24333b';ctx.font='11px system-ui';ctx.fillText('Campus Heart Â· N â†‘',10,map.height-8);
}
let last=performance.now();
function frame(now) {
  const dt=Math.min(.05,(now-last)/1000);last=now;clock+=dt;
  if(playing) {
    const f=Number(keys.has('w')||keys.has('arrowup'))-Number(keys.has('s')||keys.has('arrowdown'));
    const r=Number(keys.has('d')||keys.has('arrowright'))-Number(keys.has('a')||keys.has('arrowleft'));
    if((f||r) && talker?.state!=='talk') {
      delta.set(-Math.sin(yaw)*f+Math.cos(yaw)*r,0,-Math.cos(yaw)*f-Math.sin(yaw)*r).normalize();
      const speed=keys.has('shift')?5.5:2.6;
      player.position.addScaledVector(delta,speed*dt);collide(player.position,colliders,radius);
      player.rotation.y=Math.atan2(delta.x,delta.z);animate(playerActor,speed>3?'sprint':'walk');
    } else animate(playerActor,'idle');
    if(!talker && completed<queue.length && clock>=nextEncounter)startApproach();
    for(const n of npcs) {
      if(n.state==='idle'){n.pause-=dt;if(n.pause<=0){n.path=route(n.mesh.position,randomSpot());n.state='wander';}}
      if(n.state==='wander'){step(n,dt,n.speed);if(!n.path.length){n.state='idle';n.pause=1+Math.random()*4;animate(n,'idle');}}
      if(n.state==='approach'){
        if(n.mesh.position.distanceTo(player.position)<=2.05 && clear(n.mesh.position,player.position))startTalk(n);
        else {if(clock>=n.repath){n.path=route(n.mesh.position,player.position);n.repath=clock+1;}step(n,dt,clear(n.mesh.position,player.position)?Math.min(5.5,Math.max(0,n.mesh.position.distanceTo(player.position)-2)/dt):5.5);}
      }
    }
    minimap();
  }
  playerActor?.mixer.update(dt);for(const n of npcs)n.mixer.update(dt);
  sun.target.position.copy(player.position);sun.position.copy(player.position).add(new THREE.Vector3(-80,140,65));
  updateCamera(dt);
  if(talker?.state==='talk') {
    delta.copy(talker.mesh.position);delta.y=2.2;delta.project(camera);
    $('#bubble').style.left=`${THREE.MathUtils.clamp((delta.x+1)*innerWidth/2,155,Math.max(155,innerWidth-155))}px`;
    $('#bubble').style.top=`${THREE.MathUtils.clamp((1-delta.y)*innerHeight/2,150,innerHeight-80)}px`;
  }
  renderer.render(scene,camera);requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
window.__game={npcs,player,finish,get answers(){return answers;}};
