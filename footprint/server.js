// Serves the game and proxies ElevenLabs text-to-speech so the API key never reaches the browser.
// Run: node server.js   (key from ELEVENLABS_API_KEY or a .env file next to this one)
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('.', import.meta.url));
const env = await readFile(join(root, '.env'), 'utf8').catch(() => '');
const KEY = process.env.ELEVENLABS_API_KEY || env.match(/^ELEVENLABS_API_KEY=(.+)$/m)?.[1]?.trim();
const PORT = Number(process.env.PORT) || 8765;
const MODEL = 'eleven_flash_v2_5'; // lowest latency
// Only these voices can be requested, so the proxy can't be used as a free TTS service.
// Singaporean-accent voices from the ElevenLabs library, in the same order as the NPC roles in game.js.
export const VOICES = ['O3B4h9iVPqH69Lunrme0', 'keq9BWrGRYbiHfZFjX0i', 'i9SZdx1xJqqryIiaFdmN', 'SuG4FbxBzXRts1WBLBrE', 'PHS7Re4X5gu9oeMk7Pms'];
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.glb': 'model/gltf-binary' };
const PUBLIC = new Set(['/index.html', '/game.js', '/persona.js', '/world.js', '/flow.js', '/shared/findings.js', '/logic/rank.js', '/world-floorplan.js', '/data/campus-layout.json']);
const isPublic = f => PUBLIC.has(f) || (/^\/assets\/[\w\-./]+\.(glb|png|jpg)$/.test(f) && !f.includes('..'));

async function tts(req, res) {
  let body = '';
  for await (const chunk of req) { body += chunk; if (body.length > 4000) return res.writeHead(413).end(); }
  const { text, voice } = JSON.parse(body || '{}');
  if (!KEY) return res.writeHead(503, { 'content-type': 'text/plain' }).end('No ElevenLabs key configured');
  if (typeof text !== 'string' || !text || text.length > 400 || !VOICES.includes(voice)) return res.writeHead(400).end();
  const r = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voice}?output_format=mp3_44100_128`, {
    method: 'POST', headers: { 'xi-api-key': KEY, 'content-type': 'application/json', accept: 'audio/mpeg' },
    body: JSON.stringify({ text, model_id: MODEL })
  });
  if (!r.ok) { console.error('ElevenLabs', r.status, await r.text()); return res.writeHead(502).end(); }
  res.writeHead(200, { 'content-type': 'audio/mpeg', 'cache-control': 'no-store' });
  res.end(Buffer.from(await r.arrayBuffer()));
}

createServer(async (req, res) => {
  try {
    const path = new URL(req.url, 'http://x').pathname;
    if (req.method === 'POST' && path === '/api/tts') return await tts(req, res);
    if (path === '/api/voices') return res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ voices: KEY ? VOICES : [] }));
    const file = path === '/' ? '/index.html' : normalize(path).replaceAll('\\', '/');
    if (!isPublic(file)) return res.writeHead(404).end();
    res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream' });
    res.end(await readFile(join(root, file)));
  } catch (e) { console.error(e); if (!res.headersSent) res.writeHead(500); res.end(); }
}).listen(PORT, () => console.log(`Footprint on http://localhost:${PORT} (ElevenLabs ${KEY ? 'on' : 'OFF: no key'})`));
