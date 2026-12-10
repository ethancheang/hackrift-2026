import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
// Campus Heart is the default; ?map=floorplan opens the full Punggol floor plan.
const useFloorplan = new URLSearchParams(location.search).get('map') === 'floorplan';
const {
  buildWorld, collide, SPAWN, MAP_BOUNDS, BUILDING_OUTLINES, GREEN_PTS, FLOORS, floorY, levelAtY,
  FLOOR_AREAS, LIFTS, ROOMS, NEIGHBOURHOOD = [], floorWalkable, clampFloor, roomAt, setViewLevel, buildingAt
} = await import(useFloorplan ? './world-floorplan.js' : './world.js');
import { startCampusSession, pollCampusSession, answerCampusQuestion, endCampusSession, campusVoiceIds, fetchCampusSpeech } from '../api/campus-session.js';
import { showReceipt } from '../ui/campus-receipt.js';
import { SEARCH_NOT_CONFIGURED, searchNotConfigured } from '../../shared/search-status.js';
import { exposureForHeard } from '../ui/exposure-meter.js';
import { preferUnspoken } from './strangers.js';

const $ = s => document.querySelector(s);
const scene = new THREE.Scene();
scene.background = new THREE.Color('#cbdfe7');
scene.fog = new THREE.Fog('#cbdfe7', 160, 480);
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.domElement.setAttribute('aria-label', 'SIT campus. Use WASD or arrow keys to walk.');
$('#world').append(renderer.domElement);
const camera = new THREE.PerspectiveCamera(55, 1, .1, 650);
function resize() {
  const { clientWidth, clientHeight } = document.documentElement;
  renderer.setSize(clientWidth, clientHeight, false);
  camera.aspect = clientWidth / clientHeight;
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
// Only what is drawn can block the camera, so hidden floors above an indoor player never pull it into their head.
let viewKey = '';
function applyView(l, inBuilding = null) {
  viewKey = `${l}|${inBuilding}`;
  setViewLevel(l, inBuilding);
  buildings.length = 0; scene.traverseVisible(o => { if (o.userData.building) buildings.push(o); });
  const indoor = l > 2 && !!inBuilding;
  scene.background.set(indoor ? '#e9e2d6' : '#cbdfe7'); scene.fog.color.copy(scene.background);
  scene.fog.near = indoor ? 40 : 160; scene.fog.far = indoor ? 140 : 480;
}
applyView(2);
scene.updateMatrixWorld(true);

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
function clear(a, b, level = levelAtY(a.y)) {
  if(levelAtY(a.y)!==levelAtY(b.y))return false;
  const steps = Math.ceil(a.distanceTo(b) / .4);
  const canWalk = level > 2 ? (x, z) => floorWalkable(level, x, z) : walkable;
  for (let i = 0; i <= steps; i++) {
    const t = steps ? i / steps : 0;
    if (!canWalk(a.x + (b.x-a.x)*t, a.z + (b.z-a.z)*t)) return false;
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
  return (p.y>0?floorNodes[levelAtY(p.y)]:nodes).slice().sort((a,b) => a.p.distanceToSquared(p)-b.p.distanceToSquared(p)).find(n => clear(p,n.p));
}
// A finer graph follows the narrow upper corridors and goes around furniture.
const floorNodes={}, allUpper=Object.values(FLOOR_AREAS).flat(2);
const upperBounds={x1:Math.min(...allUpper.map(p=>p[0])),x2:Math.max(...allUpper.map(p=>p[0])),z1:Math.min(...allUpper.map(p=>p[1])),z2:Math.max(...allUpper.map(p=>p[1]))};
for(const l of FLOORS.filter(l=>l>2)) {
  const list=floorNodes[l]=[], lookup=new Map(), pts=FLOOR_AREAS[l].flat();
  if(!pts.length) continue;
  const x1=Math.min(...pts.map(p=>p[0])), x2=Math.max(...pts.map(p=>p[0]));
  const z1=Math.min(...pts.map(p=>p[1])), z2=Math.max(...pts.map(p=>p[1]));
  for(let x=Math.floor(x1),i=0;x<=x2;x++,i++)for(let z=Math.floor(z1),j=0;z<=z2;z++,j++) {
    if(floorWalkable(l,x,z)){const n={p:new THREE.Vector3(x,floorY(l),z),i,j,links:[]};list.push(n);lookup.set(`${i},${j}`,n);}
  }
  for(const n of list)for(const [di,dj] of [[1,0],[0,1],[1,1],[1,-1]]){const b=lookup.get(`${n.i+di},${n.j+dj}`);if(b&&clear(n.p,b.p)){n.links.push(b);b.links.push(n);}}
  let component=0;
  for(const seed of list)if(seed.component===undefined){const todo=[seed];seed.component=component++;for(let i=0;i<todo.length;i++)for(const n of todo[i].links)if(n.component===undefined){n.component=seed.component;todo.push(n);}}
}
const spawn = new THREE.Vector3(SPAWN[0],0,SPAWN[1]);
const reachable = [], seen = new Set(), seed = nearest(spawn);
if (seed) { reachable.push(seed); seen.add(seed); }
for (let i = 0; i < reachable.length; i++) for (const n of reachable[i].links) if (!seen.has(n)) { seen.add(n); reachable.push(n); }
function randomSpot(n) {
  const component=n?.level>2?nearest(n.mesh.position)?.component:null;
  const pool=n?.level>2?floorNodes[n.level].filter(v=>v.component===component):reachable;
  return pool.length?pool[Math.floor(Math.random()*pool.length)].p.clone():n.mesh.position.clone();
}
function route(a,b) {
  if(levelAtY(a.y)!==levelAtY(b.y))return [];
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

const roles = [
  ['female-a','Girl with a laptop'], ['female-b','Student in a hoodie'],
  ['female-c','Auntie with a tote bag'], ['female-d','Lady with an umbrella'],
  ['female-e','Girl with headphones'], ['female-f','Auntie on her phone'],
  ['male-b','Student with headphones'], ['male-c','Guy in a blue cap'],
  ['male-d','Uncle on his phone'], ['male-e','Runner in black'], ['male-f','Uncle with kopi']
];
const player = new THREE.Group(); player.position.copy(spawn); scene.add(player);
const npcs = [];
let level=2;
let playerActor, ready = false;
// SIT outfits: the Kenney palette has an unused black band at the top. Paint SIT colours there and point only
// each character's shirt vertices at them, so trousers that share the shirt's swatch keep their colour.
const OUTFITS = { red: '#b3261e', navy: '#26324a', white: '#f2eee8', black: '#202126' };
let outfitTexture = null;
function outfitMap(original) {
  if (outfitTexture) return outfitTexture;
  const c = document.createElement('canvas'); c.width = c.height = 512; const g = c.getContext('2d');
  g.drawImage(original.image, 0, 0, 512, 512);
  Object.values(OUTFITS).forEach((hex, i) => { const grad = g.createLinearGradient(0, 0, 0, 128); grad.addColorStop(0, hex); grad.addColorStop(1, new THREE.Color(hex).multiplyScalar(.78).getStyle()); g.fillStyle = grad; g.fillRect(i * 64, 0, 64, 128); });
  outfitTexture = original.clone(); outfitTexture.image = c; outfitTexture.needsUpdate = true; return outfitTexture;
}
const SKIN = new Set(['10,3','11,3','12,3','13,3','14,3','15,3','0,2','1,2']);
function dress(model, outfit) {
  const index = Object.keys(OUTFITS).indexOf(outfit); if (index < 0) return;
  model.traverse(o => {
    if (!o.isMesh || o.name.indexOf('body') < 0 || !o.material.map) return;
    // The rig's torso bone owns the shirt; arm bones own the sleeves. Mesh space is not upright, so use bones, not height.
    const geo = o.geometry.clone(), uv = geo.attributes.uv, si = geo.attributes.skinIndex, sw = geo.attributes.skinWeight;
    const bone = i => { let best = 0, w = 0; for (let k = 0; k < 4; k++) if (sw.getComponent(i, k) > w) { w = sw.getComponent(i, k); best = si.getComponent(i, k); } return o.skeleton.bones[best].name; };
    const cell = i => `${Math.floor((uv.getX(i) % 1) * 16)},${Math.floor((uv.getY(i) % 1) * 4)}`;
    const counts = new Map();
    for (let i = 0; i < uv.count; i++) if (bone(i) === 'torso' && !SKIN.has(cell(i))) counts.set(cell(i), (counts.get(cell(i)) || 0) + 1);
    const shirt = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0]; if (!shirt) return;
    for (let i = 0; i < uv.count; i++) if (cell(i) === shirt && /^(torso|arm-)/.test(bone(i))) uv.setXY(i, (index * 64 + 32) / 512, 64 / 512);
    o.geometry = geo; o.material = o.material.clone(); o.material.map = outfitMap(o.material.map);
  });
}
function character(gltf, mesh = new THREE.Group(), outfit = null) {
  const model = clone(gltf.scene); dress(model, outfit);
  const bounds = new THREE.Box3().setFromObject(model), height = bounds.max.y-bounds.min.y;
  model.scale.multiplyScalar(1.9/height);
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
const startButton = $('#start');
const nearbySpawns = [...reachable].sort((a, b) => a.p.distanceToSquared(spawn) - b.p.distanceToSquared(spawn));
// Decorative shop staff never enter npcs, pathfinding, or conversation selection.
const shopStaff = [];
function addShopStaff(models) {
  for (const [i, x, z, outfit, facing] of [
    [0, 84.1, -30.05, 'black', 0], [1, 87.1, -30.8, 'black', .25],
    [2, 101.7, -31.6, 'white', 0], [3, 105.5, -31.05, 'white', Math.PI]
  ]) {
    const actor = character(models[i + 1], undefined, outfit);
    actor.mesh.name = outfit === 'black' ? 'Playmade staff' : 'Luckin staff';
    actor.mesh.position.set(x, .2, z); actor.mesh.rotation.y = facing;
    const uniform = new THREE.MeshLambertMaterial({color: outfit === 'black' ? '#202126' : '#1F3A93'});
    if (outfit === 'black') {
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(.52, .58, .18, 12), uniform);
      cap.position.set(0, 1.87, 0); actor.mesh.add(cap);
      const brim = new THREE.Mesh(new THREE.BoxGeometry(.8, .055, .4), uniform);
      brim.position.set(0, 1.79, .48); actor.mesh.add(brim);
    } else {
      const apron = new THREE.Mesh(new THREE.BoxGeometry(.57, .52, .08), uniform);
      apron.position.set(0, .68, .36); actor.mesh.add(apron);
      for (const x of [-.19, .19]) {
        const strap = new THREE.Mesh(new THREE.BoxGeometry(.075, .18, .08), uniform);
        strap.position.set(x, .98, .33); actor.mesh.add(strap);
      }
    }
    shopStaff.push({...actor, facing, phase:i*1.7});
  }
}
function updateShopStaff(dt) {
  for (const staff of shopStaff) {
    staff.mesh.visible = level === 2;
    if (!paused) {
      staff.mixer.update(dt);
      staff.phase += dt * .35;
      staff.mesh.rotation.y = staff.facing + Math.sin(staff.phase) * .18;
    }
  }
}
const loader = new GLTFLoader();
Promise.all(['male-a',...roles.map(r=>r[0])].map(id => loader.loadAsync(`/assets/characters/character-${id}.glb`))).then(models => {
  playerActor = character(models[0],player,'red');
  if(!useFloorplan) addShopStaff(models);
  for (let i=0;i<30;i++) {
    const k=i%roles.length, [,name]=roles[k];
    // Students mostly wear SIT red or navy; aunties, uncles and the runner keep their own clothes.
    const student=/Student|Girl|Guy/.test(name), actor=character(models[k+1],undefined,student?(i%3===0?'red':i%3===1?'navy':null):(i%5===0?'white':null));
    actor.mesh.position.copy(i<8 ? (nearbySpawns[12+i*3]?.p ?? spawn) : randomSpot());
    const npcLevel=i<20?2:3+(i-20)%6, seated=i>=26;
    if(npcLevel>2){
      const room=ROOMS.find(r=>r.level===npcLevel&&r.seat);
      const p=seated?room.seat:LIFTS.find(d=>d.level===npcLevel&&d.group===(i%2?'D':'B')).p;
      actor.mesh.position.set(p[0],floorY(npcLevel),p[1]);clampFloor(npcLevel,actor.mesh.position);
      if(seated)animate(actor,'sit');
    }
    npcs.push({...actor,level:npcLevel,seated,name,voiceIndex:k,state:'idle',pause:Math.random()*3,path:[],speed:2.4+Math.random()*1.2});
  }
  ready = true;
  updateStartButtons();
}).catch(error => {
  console.error('Character loading failed', error);
  $('#start-error').textContent = 'The campus could not load. Reload to try again.';
});

let paused = false;
let playing = false, starting = false;
let clock = 0, nextEncounter = 0, talker = null, conversation = null;
let state = null, pollTimer, replying = false;
const heard = new Map();
const heardNotes = new Set();
const voices = campusVoiceIds().catch(() => []);
const bubble = $('#bubble');
const choices = $('#choices');
const canvas = renderer.domElement;

function updateStartButtons() {
  startButton.disabled = !ready || starting || !$('#ok').checked;
  startButton.textContent = starting ? 'Starting…' : ready ? 'Enter campus' : 'Loading campus…';
}

function statusMessage(message) {
  const label = $('#run-status');
  if (label.textContent !== message) label.textContent = message;
}

function updateExposure() {
  const score = state ? exposureForHeard(state.mode, state.findings, heard.keys()) : 0;
  $('#exposure-score').textContent = String(score);
  $('#exposure-fill').style.width = score + '%';
  $('#exposure-bar').setAttribute('aria-label', 'Exposure ' + score + ' out of 100');
}

function updateRun(next) {
  state = next;
  clearTimeout(pollTimer);
  if (next.status === 'question') {
    statusMessage('A stranger wants to ask you something.');
  } else if (next.status === 'complete' || next.status === 'incomplete') {
    if (searchNotConfigured(next.reason)) {
      statusMessage(nextConversation() ? SEARCH_NOT_CONFIGURED + '. A stranger has something to say.' : SEARCH_NOT_CONFIGURED + '.');
    } else if (nextConversation()) {
      statusMessage('Keep walking. A stranger has something to say.');
    } else if (next.status === 'incomplete') {
      statusMessage('Search coverage is incomplete. Check your receipt.');
    } else if (!next.findings.length) {
      statusMessage('No sourced findings. You can keep roaming or end the run.');
    } else {
      statusMessage('See the sources on your receipt.');
    }
  } else {
    statusMessage('Looking for public sources…');
    pollTimer = setTimeout(refreshRun, 1000);
  }
}

async function refreshRun() {
  const sessionId = state.sessionId;
  try {
    const next = await pollCampusSession(sessionId);
    if (playing && state.sessionId === sessionId) updateRun(next);
  } catch (error) {
    if (!playing || state.sessionId !== sessionId) return;
    if (error.status === 404 || error.status === 410) {
      statusMessage('The search session ended. You can open your receipt.');
      return;
    }
    statusMessage('Reconnecting to your search…');
    pollTimer = setTimeout(refreshRun, 2500);
  }
}

async function begin() {
  if (!ready || starting || playing) return;
  starting = true;
  updateStartButtons();
  $('#start-error').textContent = '';
  try {
    const next = await startCampusSession({
      firstName: $('#first-name').value.trim(),
      middleName: $('#middle-name').value.trim(),
      lastName: $('#last-name').value.trim(),
      consent: $('#ok').checked,
    });
    $('#intro').hidden = true;
    $('#hud').hidden = false;
    $('#help').hidden = false;
    $('#minimap').hidden = false;
    window.speechSynthesis?.getVoices();
    canvas.tabIndex = 0;
    canvas.focus();
    keys.clear();
    playing = true;
    nextEncounter = clock + 3;
    updateExposure();
    updateRun(next);
  } catch (error) {
    $('#start-error').textContent = error.status ? error.message : 'Could not start the game. Please try again.';
  } finally {
    starting = false;
    updateStartButtons();
  }
}

function setPaused(value) {
  if (!playing || paused === value) return;
  paused = value;
  keys.clear();
  dragging = false;
  if (paused) {
    closeLift();
    npcAudio?.pause();
    window.speechSynthesis?.pause();
    chimeContext?.suspend().catch(() => {});
    $('#pause-screen').showModal();
  } else {
    $('#pause-screen').close();
    window.speechSynthesis?.resume();
    playVoice();
    chimeContext?.resume().catch(() => {});
    if (bubble.hidden) canvas.focus();
    else choices.querySelector('button:not(:disabled)')?.focus();
  }
}

$('#ok').addEventListener('change', updateStartButtons);
$('#form').addEventListener('submit', event => {
  event.preventDefault();
  if ($('#ok').checked) begin();
});
$('#pause-screen').addEventListener('cancel', event => { event.preventDefault(); setPaused(false); });
$('#pause').addEventListener('click', () => setPaused(true));
$('#resume').addEventListener('click', () => setPaused(false));
$('#pause-end').addEventListener('click', finish);
$('#end').addEventListener('click', finish);
addEventListener('pagehide', event => {
  if (!event.persisted && playing) endCampusSession(state.sessionId, { keepalive: true }).catch(() => {});
});

let voiceRequest, npcAudio, audioSource;
function stopSpeech() {
  voiceRequest?.abort();
  npcAudio?.pause();
  if (audioSource) URL.revokeObjectURL(audioSource);
  npcAudio = audioSource = null;
  window.speechSynthesis?.cancel();
}

function localSpeech(text) {
  const speech = window.speechSynthesis;
  if (!speech || paused || !playing) return;
  const voices = speech.getVoices().filter(voice => voice.localService);
  const voice = voices.find(option => option.lang.toLowerCase() === 'en-sg') ??
    voices.find(option => option.lang.toLowerCase().startsWith('en-'));
  if (!voice) return;
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.voice = voice;
  utterance.lang = voice.lang;
  speech.speak(utterance);
}

function playVoice() {
  if (!npcAudio || paused || !playing) return;
  const request = voiceRequest;
  npcAudio.play().catch(() => {
    if (!request.signal.aborted) localSpeech($('#line').textContent);
  });
}

async function speak(text, voiceIndex) {
  stopSpeech();
  const request = new AbortController();
  voiceRequest = request;
  try {
    const available = await voices;
    if (request.signal.aborted || !playing) return;
    if (!available.length) { localSpeech(text); return; }
    const clip = await fetchCampusSpeech(state.sessionId, text, available[voiceIndex % available.length], request.signal);
    if (request.signal.aborted || !playing) return;
    audioSource = URL.createObjectURL(clip);
    npcAudio = new Audio(audioSource);
    playVoice();
  } catch {
    if (!request.signal.aborted) localSpeech(text);
  }
}

function nextConversation() {
  if (state.prompt) return { question: state.prompt };
  const finding = state.findings.find(row => row.line && row.dialogueStatus !== 'withheld' && !heard.has(row.id));
  if (finding) return { finding };
  const note = state.notes?.find(row => !heardNotes.has(row.id));
  return note ? { note } : null;
}

function leaveConversation() {
  stopSpeech();
  bubble.hidden = true;
  choices.replaceChildren();
  conversation = null;
  if (talker) {
    talker.state = 'wander';
    talker.path = route(talker.mesh.position, randomSpot(talker));
    talker = null;
  }
  nextEncounter = clock + 3;
  if (playing && !paused) canvas.focus();
}

async function reply(answer) {
  if (replying || !conversation?.question) return;
  const promptId = conversation.question.id;
  replying = true;
  for (const button of choices.children) button.disabled = true;
  try {
    const next = await answerCampusQuestion(state.sessionId, promptId, answer);
    if (!playing) return;
    leaveConversation();
    updateRun(next);
  } catch (error) {
    if (!playing) return;
    if (error.status === 404 || error.status === 409 || error.status === 410) {
      leaveConversation();
      await refreshRun();
    } else {
      $('#conversation-status').textContent = 'Your answer did not go through. Try again.';
      for (const button of choices.children) button.disabled = false;
      choices.firstElementChild?.focus();
    }
  } finally {
    replying = false;
  }
}

function addChoice(label, select) {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = label;
  button.addEventListener('click', select);
  choices.append(button);
}

async function finish() {
  if (!playing) return;
  const lastState = state;
  playing = false;
  clearTimeout(pollTimer);
  $('#pause-screen').close();
  paused = false;
  window.speechSynthesis?.resume();
  leaveConversation();
  roomToast.hidden = true;
  closeLift();
  liftTrip = null;
  liftFade.style.opacity = '0';
  liftPrompt.hidden = true;
  keys.clear();
  $('#help').hidden = true;
  $('#minimap').hidden = true;
  $('#end').disabled = true;
  statusMessage('Preparing your receipt…');
  let receipt;
  try {
    receipt = await endCampusSession(lastState.sessionId);
  } catch {
    receipt = { ...lastState, status: 'interrupted', reason: 'connection-lost', score: null };
  }
  $('#hud').hidden = true;
  showReceipt(receipt, heard);
}
function startApproach(upcoming) {
  if (!upcoming) return;
  const candidates=npcs.filter(n=>n.level===level && (n.state==='wander'||n.state==='idle')).sort((a,b)=>a.mesh.position.distanceToSquared(player.position)-b.mesh.position.distanceToSquared(player.position));
  const reachable=[];
  for (const candidate of candidates) {
    const path=route(candidate.mesh.position,player.position);
    if (!path.length) continue;
    reachable.push({ npc: candidate, path, distance: candidate.mesh.position.distanceTo(player.position) });
  }
  const pick=preferUnspoken(reachable, item => item.distance, item => item.npc.met);
  let n=pick?.npc;
  if (n) n.path=pick.path;
  if(!n) {
    n=npcs.find(n=>n.state==='wander'||n.state==='idle');
    const doors=LIFTS.filter(d=>d.level===level).map(d=>({d,p:new THREE.Vector3(d.p[0],floorY(level),d.p[1])})).sort((a,b)=>a.p.distanceToSquared(player.position)-b.p.distanceToSquared(player.position));
    const arrival=doors.find(({p})=>route(p,player.position).length);
    if(!n||!arrival)return;
    n.level=level;n.seated=false;n.mesh.position.copy(arrival.p);n.path=route(n.mesh.position,player.position);
  }
  conversation = upcoming;
  n.seated = false;
  talker = n;
  n.state = 'approach';
  n.repath = clock + 1;
}

function startTalk(n) {
  n.state = 'talk';
  n.met = true;
  animate(n, 'interact-right');
  n.mesh.lookAt(player.position);
  keys.clear();
  statusMessage('Talking with a stranger.');
  $('#bubble b').textContent = n.name;
  const { question, finding, note } = conversation;
  $('#conversation-status').textContent = note ? 'Search note' : '';
  const line = question ? question.question : (finding ?? note).line;
  const spoken = /^Eh\b/iu.test(line) ? line : 'Eh ' + line;
  $('#line').textContent = spoken;
  choices.replaceChildren();
  if (question) {
    addChoice('Yes', () => reply('yes'));
    addChoice('No', () => reply('no'));
  } else {
    if (finding) {
      heard.set(finding.id, spoken);
      $('#count').textContent = String(heard.size);
      $('#count-label').textContent = heard.size === 1 ? ' reveal heard' : ' reveals heard';
      updateExposure();
    } else {
      heardNotes.add(note.id);
    }
    addChoice('Keep walking', () => { leaveConversation(); updateRun(state); });
  }
  bubble.hidden = false;
  choices.firstElementChild.focus();
  speak(spoken, n.voiceIndex);
}

const keys=new Set(); let yaw=Math.PI, pitch=.42, zoom=10, dragging=false;
if(useFloorplan){yaw=-2.36;pitch=.58;zoom=18;}
addEventListener('keydown',e=>{
  if(!playing)return;
  if(e.key==='Escape' && liftPanel.open) { e.preventDefault();closeLift();return; }
  if(e.code==='KeyP' || e.key==='Escape') {
    e.preventDefault(); if(!e.repeat)setPaused(!paused); return;
  }
  if(paused)return;
  if(liftPanel.open){if(e.key==='Escape'){e.preventDefault();closeLift();}else if(/^[1-9]$/.test(e.key)){e.preventDefault();chooseLift(Number(e.key)-1);}return;}
  if(liftTrip)return;
  if(e.code==='KeyE'&&!e.repeat){e.preventDefault();openLift();return;}
  if(/INPUT|TEXTAREA|BUTTON/.test(e.target.tagName))return;
  keys.add(e.key.toLowerCase());
  if(['Space','ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.code)) e.preventDefault();

});
addEventListener('keyup',e=>keys.delete(e.key.toLowerCase()));
addEventListener('blur',()=>{keys.clear();dragging=false;});
renderer.domElement.addEventListener('pointerdown',e=>{ if(!playing || paused) return; dragging=true;renderer.domElement.setPointerCapture(e.pointerId); });
renderer.domElement.addEventListener('pointermove',e=>{if(!dragging)return;yaw-=e.movementX*.005;pitch=THREE.MathUtils.clamp(pitch+e.movementY*.004,.12,1.2);});
renderer.domElement.addEventListener('pointerup',()=>{dragging=false;});
renderer.domElement.addEventListener('pointercancel',()=>dragging=false);
renderer.domElement.addEventListener('wheel',e=>{e.preventDefault();if(!playing || paused)return;zoom=THREE.MathUtils.clamp(zoom+e.deltaY*.015,6,30);},{passive:false});

const delta=new THREE.Vector3();
function step(n,dt,speed) {
  const target=n.path[0]; if(!target) {animate(n,'idle');return;}
  delta.subVectors(target,n.mesh.position);const d=delta.length();
  if(d<.12){n.path.shift();return;}
  const previous=n.mesh.position.clone();n.mesh.position.addScaledVector(delta,Math.min(d,speed*dt)/d);if(n.level>2)clampFloor(n.level,n.mesh.position,previous);else collide(n.mesh.position,colliders,radius);
  n.mesh.rotation.y=Math.atan2(delta.x,delta.z);animate(n,speed>8?'sprint':'walk');
}
const ray=new THREE.Raycaster(), focus=new THREE.Vector3(), desired=new THREE.Vector3(), direction=new THREE.Vector3();
camera.position.copy(spawn).add(useFloorplan
  ? new THREE.Vector3(Math.sin(yaw)*Math.cos(pitch)*zoom, Math.sin(pitch)*zoom+2, Math.cos(yaw)*Math.cos(pitch)*zoom)
  : new THREE.Vector3(0,7,-14));
let cameraIndoors=false;
function updateCamera(dt) {
  const inBuilding = level > 2 || useFloorplan ? buildingAt(player.position.x, player.position.z) : null;
  if(!!inBuilding!==cameraIndoors){cameraIndoors=!!inBuilding;zoom=cameraIndoors?5.5:10;pitch=cameraIndoors?.25:.42;}
  if (`${level}|${inBuilding}` !== viewKey) applyView(level, inBuilding);
  for(const n of npcs) n.mesh.visible = useFloorplan ? n.level===level : (level===2 || n.level<=level);
  focus.copy(player.position);focus.y+=1.4;
  desired.set(Math.sin(yaw)*Math.cos(pitch),Math.sin(pitch),Math.cos(yaw)*Math.cos(pitch)).multiplyScalar(zoom).add(focus);
  if(inBuilding)desired.y=Math.min(desired.y,floorY(level)+3.1);
  camera.position.lerp(desired,1-Math.exp(-8*dt));
  if(inBuilding)camera.position.y=Math.min(camera.position.y,floorY(level)+3.1);
  direction.subVectors(camera.position,focus);const distance=direction.length();direction.normalize();
  ray.set(focus,direction);ray.far=distance+.4;
  const hit=ray.intersectObjects(buildings,false)[0];
  if(hit && hit.distance<distance+.4) camera.position.copy(focus).addScaledVector(direction,Math.max(.2,hit.distance-.4));
  camera.position.y=Math.max(player.position.y+.5,camera.position.y);camera.lookAt(focus);
}
const map=$('#minimap'), ctx=map.getContext('2d'), pad=12;
const mapBounds={x1:Math.min(MAP_BOUNDS.x1,upperBounds.x1),x2:Math.max(MAP_BOUNDS.x2,upperBounds.x2),z1:Math.min(MAP_BOUNDS.z1,upperBounds.z1),z2:Math.max(MAP_BOUNDS.z2,upperBounds.z2)};
const scale=Math.min((map.width-pad*2)/(mapBounds.x2-mapBounds.x1),(map.height-pad*2-18)/(mapBounds.z2-mapBounds.z1));
const mx=x=>pad+(x-mapBounds.x1)*scale, mz=z=>pad+(z-mapBounds.z1)*scale;
function polygon(pts,color) {ctx.fillStyle=color;ctx.beginPath();pts.forEach(([x,z],i)=>i?ctx.lineTo(mx(x),mz(z)):ctx.moveTo(mx(x),mz(z)));ctx.closePath();ctx.fill();}
function minimap() {
  ctx.fillStyle='#f3eee3';ctx.fillRect(0,0,map.width,map.height);polygon(GREEN_PTS,'#98b57b');
  for(const b of BUILDING_OUTLINES)polygon(b.pts,b.kind==='hub'?'#b66a58':'#a5aaac');
  for(const b of NEIGHBOURHOOD){polygon(b.pts,b.color);ctx.fillStyle='#24333b';ctx.font='9px system-ui';ctx.textAlign='center';ctx.fillText(b.name,mx((b.pts[0][0]+b.pts[2][0])/2),mz(b.pts[2][1])+10);ctx.textAlign='left';}
  if(level>2)for(const pts of FLOOR_AREAS[level])polygon(pts,'#dbb664');
  for(const d of LIFTS.filter(d=>d.level===level)){ctx.fillStyle='#315e77';ctx.fillRect(mx(d.p[0])-2,mz(d.p[1])-2,4,4);}
  ctx.save();ctx.translate(mx(player.position.x),mz(player.position.z));ctx.rotate(-player.rotation.y);
  ctx.fillStyle='#163d50';ctx.beginPath();ctx.moveTo(0,7);ctx.lineTo(-4,-4);ctx.lineTo(4,-4);ctx.closePath();ctx.fill();ctx.restore();
  if(talker){ctx.fillStyle='#bf3028';ctx.beginPath();ctx.arc(mx(talker.mesh.position.x),mz(talker.mesh.position.z),4,0,Math.PI*2);ctx.fill();}
  ctx.fillStyle='#24333b';ctx.font='11px system-ui';
  const here=useFloorplan && LIFTS.find(d=>d.level===level);
  const floorName=here ? LIFTS.filter(d=>d.level===level).sort((a,b)=>(a.p[0]-player.position.x)**2+(a.p[1]-player.position.z)**2-(b.p[0]-player.position.x)**2-(b.p[1]-player.position.z)**2)[0].title.split('·')[0].trim() : `Level ${level}`;
  ctx.fillText(`${useFloorplan ? 'SIT Punggol' : 'Campus Heart'} · ${useFloorplan ? floorName : `Level ${level}`} · N \u2191`,8,map.height-8);
}
let last=performance.now();
function frame(now) {
  const dt=Math.min(.05,(now-last)/1000);last=now;
  if(playing && !paused) {
    clock+=dt;
    const f=Number(keys.has('w')||keys.has('arrowup'))-Number(keys.has('s')||keys.has('arrowdown'))+stick.f;
    const r=Number(keys.has('d')||keys.has('arrowright'))-Number(keys.has('a')||keys.has('arrowleft'))+stick.r;
    if((f||r) && talker?.state!=='talk' && !liftPanel.open && !liftTrip) {
      delta.set(-Math.sin(yaw)*f+Math.cos(yaw)*r,0,-Math.cos(yaw)*f-Math.sin(yaw)*r).normalize();
      const speed=keys.has('shift')||stick.mag>.9?11:6.5;
      const previous=player.position.clone();player.position.addScaledVector(delta,speed*dt);if(level>2)clampFloor(level,player.position,previous);else collide(player.position,colliders,radius);
      player.rotation.y=Math.atan2(delta.x,delta.z);animate(playerActor,speed>8?'sprint':'walk');
    } else animate(playerActor,'idle');
    if (!talker && !liftPanel.open && !liftTrip && clock >= nextEncounter) startApproach(nextConversation());
    for(const n of npcs) {
      if(n.state==='idle'&&!n.seated){n.pause-=dt;if(n.pause<=0){n.path=route(n.mesh.position,randomSpot(n));n.state='wander';}}
      if(n.state==='wander'){step(n,dt,n.speed);if(!n.path.length){n.state='idle';n.pause=1+Math.random()*4;animate(n,'idle');}}
      if(n.state==='approach'&&!liftPanel.open&&!liftTrip){
        if(n.level===level&&n.mesh.position.distanceTo(player.position)<=2.05 && clear(n.mesh.position,player.position))startTalk(n);
        else {if(clock>=n.repath){n.path=route(n.mesh.position,player.position);n.repath=clock+1;}step(n,dt,clear(n.mesh.position,player.position)?Math.min(10,Math.max(0,n.mesh.position.distanceTo(player.position)-2)/dt):10);}
      }
    }
    updateLift(dt);updateRoomToast();minimap();
  }
  updateShopStaff(dt);
  if(playing && !paused) {playerActor?.mixer.update(dt);for(const n of npcs)n.mixer.update(dt);}
  sun.target.position.copy(player.position);sun.position.copy(player.position).add(new THREE.Vector3(-80,140,65));
  if(!paused)updateCamera(dt);
  if(talker?.state==='talk') {
    delta.copy(talker.mesh.position);delta.y+=2.2;delta.project(camera);
    $('#bubble').style.left=`${THREE.MathUtils.clamp((delta.x+1)*innerWidth/2,bubble.offsetWidth / 2 + 8, innerWidth - bubble.offsetWidth / 2 - 8)}px`;
    $('#bubble').style.top=`${THREE.MathUtils.clamp((1-delta.y)*innerHeight/2,bubble.offsetHeight + 12, innerHeight - 32)}px`;
  }
  renderer.render(scene,camera);requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
const liftStyle=document.createElement('style');
liftStyle.textContent=`#lift-prompt{position:fixed;bottom:28px;left:50%;transform:translateX(-50%);padding:10px 16px;background:#203943;color:white;border-radius:8px;z-index:6}#lift-panel{width:min(360px,85vw);padding:22px;border:0;border-radius:12px;background:#f3eee3;color:#203943;box-shadow:0 10px 60px #0007}#lift-panel::backdrop{background:#14232b66}#lift-panel button{display:block;width:100%;margin-top:10px;padding:12px;text-align:left;border:1px solid #adb8b6;border-radius:6px;background:white;color:#203943}#lift-panel button:disabled{opacity:.5}#lift-fade{position:fixed;inset:0;z-index:100;background:black;opacity:0;pointer-events:none;transition:opacity .3s linear}`;
document.head.append(liftStyle);
const liftPrompt=document.createElement('div');liftPrompt.id='lift-prompt';liftPrompt.textContent='Press E for lift';liftPrompt.hidden=true;
const liftPanel=document.createElement('dialog');liftPanel.id='lift-panel';liftPanel.setAttribute('aria-label','Choose lift floor');
const liftFade=document.createElement('div');liftFade.id='lift-fade';liftFade.setAttribute('aria-hidden','true');
document.body.append(liftPrompt,liftPanel,liftFade);
let liftOptions=[],liftTrip=null,chimeContext;
function nearbyLift(){return LIFTS.filter(d=>d.level===level).find(d=>Math.hypot(player.position.x-d.p[0],player.position.z-d.p[1])<2);}
function closeLift(){liftPanel.close();keys.clear();}
liftPanel.addEventListener('cancel',e=>{e.preventDefault();closeLift();});
function openLift(){
  const door=nearbyLift();if(!door||!playing||talker?.state==='talk'||liftTrip)return;
  keys.clear();liftOptions=LIFTS.filter(d=>d.group===door.group);
  liftPanel.replaceChildren();const title=document.createElement('h2');title.textContent=`Lift ${door.id[0]}`;liftPanel.append(title);
  liftOptions.forEach((d,i)=>{const button=document.createElement('button');button.textContent=`${i+1}. ${d.title}${d.id===door.id?' (here)':''}`;button.disabled=d.id===door.id;button.addEventListener('click',()=>chooseLift(i));liftPanel.append(button);});
  const cancel=document.createElement('button');cancel.textContent='Cancel · Esc';cancel.onclick=closeLift;liftPanel.append(cancel);liftPanel.showModal();
}
function chime(){
  try{const AudioContext=window.AudioContext||window.webkitAudioContext;if(!AudioContext)return;chimeContext??=new AudioContext();chimeContext.resume().catch(()=>{});
    for(const [i,f] of [660,880].entries()){const oscillator=chimeContext.createOscillator(),gain=chimeContext.createGain(),t=chimeContext.currentTime+i*.14;oscillator.frequency.value=f;gain.gain.setValueAtTime(0,t);gain.gain.linearRampToValueAtTime(.045,t+.02);gain.gain.exponentialRampToValueAtTime(.001,t+.35);oscillator.connect(gain);gain.connect(chimeContext.destination);oscillator.start(t);oscillator.stop(t+.36);}
  }catch(error){console.debug('Lift chime unavailable',error);}
}
function chooseLift(index){
  const destination=liftOptions[index],door=nearbyLift();
  if(!liftPanel.open||!destination||!door||destination.id===door.id||talker?.state==='talk'||!playing)return;
  closeLift();chime();
  if (talker) leaveConversation();
  liftTrip={destination,elapsed:0,moved:false};liftFade.style.opacity='1';liftPrompt.hidden=true;
}
function updateLift(dt){
  liftPrompt.hidden=!playing||!!liftTrip||liftPanel.open||talker?.state==='talk'||!nearbyLift();
  if(!liftTrip)return;
  liftTrip.elapsed+=dt;
  if(liftTrip.elapsed>=.6&&!liftTrip.moved){
    const d=liftTrip.destination;level=d.level;player.position.set(d.p[0],floorY(level),d.p[1]);
    // Camera sits off to one side so the lift doors behind the player never hide them.
    player.rotation.y=d.angle;yaw=d.angle+Math.PI+.9;
    cameraIndoors=level>2&&!!buildingAt(d.p[0],d.p[1]);
    zoom=cameraIndoors?5.5:10;pitch=cameraIndoors?.25:.42;
    camera.position.copy(player.position).add(new THREE.Vector3(Math.sin(yaw)*Math.cos(pitch)*zoom,Math.sin(pitch)*zoom+1.4,Math.cos(yaw)*Math.cos(pitch)*zoom));
    liftTrip.moved=true;liftFade.style.opacity='0';nextEncounter=clock+3;
  }
  if(liftTrip.elapsed>=.95)liftTrip=null;
}

const roomToast=document.createElement('div');
roomToast.id='room-toast';roomToast.setAttribute('role','status');roomToast.hidden=true;
roomToast.style.cssText='position:fixed;top:80px;left:50%;transform:translateX(-50%);padding:10px 16px;border-radius:8px;background:#203943;color:white;z-index:6;pointer-events:none;max-width:85vw';
document.body.append(roomToast);
// One local light follows occupied rooms instead of adding dozens of shader lights.
const roomLight=new THREE.PointLight('#ffdba0',12,10,2);roomLight.visible=false;scene.add(roomLight);
let currentRoom=null, roomToastUntil=0;
function updateRoomToast(){
  const room=roomAt(level,player.position.x,player.position.z);
  if(room!==currentRoom){currentRoom=room;if(room){roomToast.textContent=room.name;roomToastUntil=clock+2;}}
  roomLight.visible=playing&&!!room;
  if(room)roomLight.position.set(room.x,floorY(level)+2.6,room.z);
  roomToast.hidden=!playing||!room||clock>=roomToastUntil;
}

// Touch: a virtual joystick on phones and tablets, since drag already orbits the camera.
const stick={f:0,r:0,mag:0};
if(matchMedia('(pointer:coarse)').matches){
  const pad=document.createElement('div'),knob=document.createElement('div');pad.id='stick';pad.append(knob);document.body.append(pad);
  const st=document.createElement('style');st.textContent='#stick{position:fixed;left:22px;bottom:26px;width:116px;height:116px;border-radius:50%;background:#ffffffb0;box-shadow:0 4px 16px #17202a30;z-index:4;touch-action:none}#stick div{position:absolute;left:38px;top:38px;width:40px;height:40px;border-radius:50%;background:#7a1f17}#lift-prompt{cursor:pointer}';document.head.append(st);
  let id=null;const R=46;
  const move=e=>{const b=pad.getBoundingClientRect();let x=e.clientX-b.left-58,y=e.clientY-b.top-58;const d=Math.hypot(x,y);if(d>R){x*=R/d;y*=R/d;}knob.style.transform=`translate(${x}px,${y}px)`;stick.r=x/R;stick.f=-y/R;stick.mag=Math.min(1,d/R);};
  const end=()=>{id=null;knob.style.transform='';stick.f=stick.r=stick.mag=0;};
  pad.addEventListener('pointerdown',e=>{if(!playing||paused)return;id=e.pointerId;pad.setPointerCapture(id);move(e);});
  pad.addEventListener('pointermove',e=>{if(e.pointerId===id)move(e);});
  pad.addEventListener('pointerup',end);pad.addEventListener('pointercancel',end);
  liftPrompt.textContent='Tap for lift';liftPrompt.addEventListener('click',openLift);
  $('#help').textContent='Joystick: walk (push far to run) · Drag: look';
}
