import * as THREE from 'three';
import { FINDINGS, RISK } from './persona.js';

const $ = s => document.querySelector(s);

// ---------- Scene ----------
const scene = new THREE.Scene();
scene.background = new THREE.Color('#cfe3ea');
scene.fog = new THREE.Fog('#cfe3ea', 140, 360);
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
$('#world').appendChild(renderer.domElement);
const camera = new THREE.PerspectiveCamera(55, 1, 0.5, 700);
function resize() { renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); }
addEventListener('resize', resize); resize();

scene.add(new THREE.HemisphereLight('#ffffff', '#8a9a80', 1.2));
const sun = new THREE.DirectionalLight('#fff1d8', 1.5);
sun.position.set(90, 160, 60); sun.castShadow = true;
Object.assign(sun.shadow.camera, { left: -200, right: 200, top: 200, bottom: -200, far: 500 });
sun.shadow.mapSize.set(2048, 2048);
scene.add(sun);

const ground = new THREE.Mesh(new THREE.PlaneGeometry(420, 360), new THREE.MeshLambertMaterial({ color: '#d9d4c7' }));
ground.rotation.x = -Math.PI / 2; ground.position.set(0, 0, -40); ground.receiveShadow = true; scene.add(ground);

function patch(x1, z1, x2, z2, color, y = 0.05) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(x2 - x1, z2 - z1), new THREE.MeshLambertMaterial({ color }));
  m.rotation.x = -Math.PI / 2; m.position.set((x1 + x2) / 2, y, (z1 + z2) / 2); m.receiveShadow = true; scene.add(m);
}

function label(text, x, y, z, size = 1) {
  const c = document.createElement('canvas'), g = c.getContext('2d');
  g.font = 'bold 44px system-ui'; c.width = g.measureText(text).width + 40; c.height = 70;
  g.font = 'bold 44px system-ui'; g.fillStyle = 'rgba(255,255,255,.9)'; g.beginPath(); g.roundRect(0, 0, c.width, c.height, 18); g.fill();
  g.fillStyle = '#17202a'; g.textBaseline = 'middle'; g.fillText(text, 20, 37);
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthWrite: false }));
  s.scale.set(c.width / 14 * size, c.height / 14 * size, 1); s.position.set(x, y, z); scene.add(s);
}

// Simplified Campus Heart layout, after the level 2 plan (metres, north is -z).
const walls = [];
function building(x1, z1, x2, z2, h, color = '#eef0ec') {
  const m = new THREE.Mesh(new THREE.BoxGeometry(x2 - x1, h, z2 - z1), new THREE.MeshLambertMaterial({ color }));
  m.position.set((x1 + x2) / 2, h / 2, (z1 + z2) / 2); m.castShadow = m.receiveShadow = true; scene.add(m);
  // window bands
  for (let y = 4; y < h - 1; y += 4.5) {
    const band = new THREE.Mesh(new THREE.BoxGeometry(x2 - x1 + 0.2, 1.4, z2 - z1 + 0.2), new THREE.MeshLambertMaterial({ color: '#7f9fb0' }));
    band.position.set((x1 + x2) / 2, y, (z1 + z2) / 2); scene.add(band);
  }
  walls.push({ x1, z1, x2, z2 });
}
building(-130, 30, -20, 52, 40);   // W5 south wing
building(-130, -50, -108, 30, 40); // W5 west wing
building(-72, -100, -50, -38, 30); // W6
building(10, 30, 120, 52, 44);     // W3 south wing
building(98, -80, 120, 30, 44);    // W3 east wing
building(48, -150, 70, -110, 36);  // W1 west
building(100, -150, 122, -105, 36); // W1 east
building(72, -40, 94, -5, 6, '#f4e3c4'); // Food court pavilion

patch(14, -80, 88, 22, '#8fbf72');       // Campus Green
patch(-20, 34, 10, 48, '#c9c3b4', 0.08); // Landbridge
patch(70, -105, 100, -82, '#bdb6a5', 0.08); // The Node
for (let i = 0; i < 40; i++) {           // trees around the green
  const t = i / 40, x = 14 + (i % 2 ? 74 * t : 0) + (i % 2 ? 0 : (t < .5 ? 0 : 74)), z = -80 + 102 * ((i * 7) % 40) / 40;
  const tree = new THREE.Mesh(new THREE.SphereGeometry(2.6, 10, 8), new THREE.MeshLambertMaterial({ color: '#4f8a4a' }));
  tree.position.set(x, 4.5, z); tree.castShadow = true; scene.add(tree);
}

label('Block W5', -75, 46, 41); label('Block W6', -61, 34, -69); label('Block W3', 65, 50, 41);
label('Block W1', 85, 42, -128); label('Campus Green', 50, 6, -30, 1.1); label('Food Court', 83, 10, -22);
label('Lectorial 250', 40, 12, 26, .8); label('The Node', 85, 6, -94, .8); label('Landbridge', -5, 6, 41, .8);
label('Campus Boulevard → Punggol Coast Mall', 85, 8, -160, .8);

const BOUNDS = { x1: -150, x2: 150, z1: -165, z2: 70 };
function collide(p, r = 0.8) {
  p.x = Math.max(BOUNDS.x1, Math.min(BOUNDS.x2, p.x)); p.z = Math.max(BOUNDS.z1, Math.min(BOUNDS.z2, p.z));
  for (const w of walls) {
    if (p.x > w.x1 - r && p.x < w.x2 + r && p.z > w.z1 - r && p.z < w.z2 + r) {
      const push = [[w.x1 - r - p.x, 0], [w.x2 + r - p.x, 0], [0, w.z1 - r - p.z], [0, w.z2 + r - p.z]]
        .sort((a, b) => Math.abs(a[0] + a[1]) - Math.abs(b[0] + b[1]))[0];
      p.x += push[0]; p.z += push[1];
    }
  }
}
const inside = (x, z) => walls.some(w => x > w.x1 - 2 && x < w.x2 + 2 && z > w.z1 - 2 && z < w.z2 + 2);
function randomSpot() {
  for (;;) {
    const x = -100 + Math.random() * 200, z = -140 + Math.random() * 200;
    if (!inside(x, z)) return new THREE.Vector3(x, 0, z);
  }
}

// ---------- Characters ----------
function person(color) {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.45, 1, 4, 10), new THREE.MeshLambertMaterial({ color }));
  body.position.y = 0.95; body.castShadow = true;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.33, 14, 10), new THREE.MeshLambertMaterial({ color: '#e7c1a0' }));
  head.position.y = 2.0; head.castShadow = true;
  g.add(body, head); scene.add(g); return g;
}
const player = person('#c2410c');
player.position.set(-5, 0, 60);

// One role per voice in server.js (Kai, Jacqueline, Kopi Gao, Alyssa, Amir).
const NAMES = ['Student with headphones', 'Auntie with a tote bag', 'Uncle on his phone', 'Girl with a laptop', 'Guy in a blue cap'];
const COLORS = ['#2563eb', '#16a34a', '#7c3aed', '#0891b2', '#ca8a04', '#475569', '#db2777', '#65a30d'];
const npcs = Array.from({ length: 18 }, (_, i) => {
  const mesh = person(COLORS[i % COLORS.length]);
  mesh.position.copy(randomSpot());
  return { mesh, name: NAMES[i % NAMES.length], target: randomSpot(), speed: 2 + Math.random() * 1.5, state: 'wander' };
});

// ---------- Input ----------
const keys = new Set();
addEventListener('keydown', e => { keys.add(e.key.toLowerCase()); if (e.code === 'Space') { e.preventDefault(); dismiss(); } });
addEventListener('keyup', e => keys.delete(e.key.toLowerCase()));
let yaw = Math.PI, pitch = 0.35, dragging = false;
renderer.domElement.addEventListener('pointerdown', () => dragging = true);
addEventListener('pointerup', () => dragging = false);
addEventListener('pointermove', e => { if (dragging) { yaw -= e.movementX * 0.005; pitch = Math.max(0.1, Math.min(1.1, pitch + e.movementY * 0.004)); } });

// ---------- Game flow ----------
let playing = false, playerName = 'Alex', revealed = [], nextRevealAt = 0, talker = null, talkEndsAt = 0, clock = 0;
const form = $('#form'), ok = $('#ok');
ok.addEventListener('change', () => $('#start').disabled = !ok.checked);
form.addEventListener('submit', e => {
  e.preventDefault();
  playerName = ($('#name').value.trim().split(/\s+/)[0]) || 'there';
  $('#intro').hidden = true; $('#hud').hidden = false; $('#help').hidden = false;
  $('#total').textContent = FINDINGS.length;
  playing = true; nextRevealAt = clock + 6;
});
$('#end').addEventListener('click', finish);
$('#again').addEventListener('click', () => location.reload());

// Voice: ElevenLabs through our server. Browser speech is only a fallback if the server has no key or fails.
let voices = [], audio = null, pendingAudio = null;
fetch('/api/voices').then(r => r.json()).then(d => voices = d.voices).catch(() => {});
function fetchVoice(text, voice) {
  if (!voice) return Promise.resolve(null);
  return fetch('/api/tts', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text, voice }) })
    .then(r => r.ok ? r.blob() : null).then(b => b && URL.createObjectURL(b)).catch(() => null);
}
const speaking = () => (audio && !audio.paused && !audio.ended) || window.speechSynthesis?.speaking;
let voiceTurn = 0;
function stopVoice() { voiceTurn++; audio?.pause(); audio = null; window.speechSynthesis?.cancel(); }
async function speak(text, clip) {
  stopVoice();
  const turn = voiceTurn, url = await clip;
  if (turn !== voiceTurn) return; // dismissed while the clip was still loading
  if (url) { audio = new Audio(url); audio.play().catch(() => {}); return; }
  if (!('speechSynthesis' in window)) return;
  const u = new SpeechSynthesisUtterance(text);
  u.pitch = 0.8 + Math.random() * 0.5;
  speechSynthesis.speak(u);
}

function startApproach() {
  const free = npcs.filter(n => n.state === 'wander');
  free.sort((a, b) => a.mesh.position.distanceTo(player.position) - b.mesh.position.distanceTo(player.position));
  const n = free[Math.floor(Math.random() * Math.min(3, free.length))];
  n.state = 'approach'; n.speed = 5; talker = n;
  // Generate the audio while they walk over, so it plays the moment they arrive.
  pendingAudio = fetchVoice(FINDINGS[revealed.length].line(playerName), voices[npcs.indexOf(n) % voices.length]);
}

function startTalk(n) {
  const f = FINDINGS[revealed.length];
  revealed.push(f);
  n.state = 'talk';
  $('#bubble b').textContent = n.name;
  $('#line').textContent = f.line(playerName);
  $('#bubble').style.display = 'block';
  $('#count').textContent = revealed.length;
  speak(f.line(playerName), pendingAudio);
  talkEndsAt = clock + 7;
}

function dismiss() {
  if (!talker || talker.state !== 'talk') return;
  stopVoice();
  $('#bubble').style.display = 'none';
  talker.state = 'wander'; talker.speed = 2.5; talker.target = randomSpot(); talker = null;
  if (revealed.length >= FINDINGS.length) setTimeout(finish, 1200);
  else nextRevealAt = clock + 9;
}

function finish() {
  if (!playing) return;
  playing = false; stopVoice();
  $('#bubble').style.display = 'none'; $('#hud').hidden = true; $('#help').hidden = true;
  const score = Math.min(100, revealed.reduce((s, f) => s + RISK[f.risk].points, 0));
  $('#score').textContent = `${score} / 100`;
  $('#band').textContent = score >= 60 ? 'High exposure: a stranger could recognise you, find you and impersonate you.'
    : score >= 30 ? 'Medium exposure: enough for a convincing scam message.'
    : 'Low exposure so far. Keep it that way.';
  $('#rows').innerHTML = '';
  for (const f of revealed) {
    const tr = document.createElement('tr');
    tr.innerHTML = `<td></td><td><a target="_blank" rel="noopener"></a></td><td class="risk r${f.risk}">${RISK[f.risk].label}</td><td></td>`;
    tr.children[0].textContent = f.fact;
    const a = tr.querySelector('a'); a.textContent = f.source; a.href = f.url;
    tr.children[3].textContent = f.fix;
    $('#rows').appendChild(tr);
  }
  if (!revealed.length) $('#rows').innerHTML = '<tr><td colspan="4">You ended before anyone approached you.</td></tr>';
  $('#result').hidden = false;
}

// ---------- Loop ----------
const tmp = new THREE.Vector3();
let last = performance.now();
function step(n, target, dt) {
  tmp.subVectors(target, n.mesh.position); tmp.y = 0;
  const d = tmp.length();
  if (d > 0.05) {
    tmp.multiplyScalar(Math.min(d, n.speed * dt) / d);
    n.mesh.position.add(tmp); collide(n.mesh.position);
    n.mesh.rotation.y = Math.atan2(tmp.x, tmp.z);
  }
  return d;
}

function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now; clock += dt;

  if (playing) {
    const f = (keys.has('w') || keys.has('arrowup')) - (keys.has('s') || keys.has('arrowdown'));
    const r = (keys.has('d') || keys.has('arrowright')) - (keys.has('a') || keys.has('arrowleft'));
    if (f || r) {
      const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
      const mx = fx * f - fz * r, mz = fz * f + fx * r, len = Math.hypot(mx, mz);
      player.position.x += mx / len * 9 * dt; player.position.z += mz / len * 9 * dt;
      collide(player.position);
      player.rotation.y = Math.atan2(mx, mz);
    }
    if (!talker && revealed.length < FINDINGS.length && clock > nextRevealAt) startApproach();
    if (talker?.state === 'talk' && clock > talkEndsAt && !speaking()) dismiss();
  }

  for (const n of npcs) {
    if (n.state === 'wander') { if (step(n, n.target, dt) < 1) n.target = randomSpot(); }
    else if (n.state === 'approach') { if (step(n, player.position, dt) < 2.2) startTalk(n); }
    else if (n.state === 'talk') {
      if (step(n, player.position, dt) < 2) n.speed = 0.01; else n.speed = 5;
      n.mesh.lookAt(player.position.x, 0, player.position.z);
    }
  }

  const cx = player.position.x + Math.sin(yaw) * 14 * Math.cos(pitch), cz = player.position.z + Math.cos(yaw) * 14 * Math.cos(pitch);
  camera.position.set(cx, 2 + 14 * Math.sin(pitch), cz);
  camera.lookAt(player.position.x, 2, player.position.z);

  if (talker?.state === 'talk') {
    tmp.copy(talker.mesh.position); tmp.y = 2.7; tmp.project(camera);
    const b = $('#bubble');
    b.style.left = `${(tmp.x + 1) / 2 * innerWidth}px`; b.style.top = `${(1 - tmp.y) / 2 * innerHeight}px`;
  }

  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
window.__game = { npcs, player, get revealed() { return revealed; }, finish };
