// Serves the game and proxies ElevenLabs text-to-speech so the API key never reaches the browser.
// Run npm start from breadcrumbs/. Credentials are loaded before serving requests.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createCampusHandler } from './campus-api.js';
import { loadDiscoverySettings, missingDiscoveryKeys } from './discovery/settings.mjs';
import { createSearchSession } from './discovery/workflow.mjs';
import { searchFailureLog } from '../shared/search-status.js';

const root = fileURLToPath(new URL('../', import.meta.url));
await loadDiscoverySettings();
const missingKeys = missingDiscoveryKeys();
const KEY = process.env.ELEVENLABS_API_KEY?.trim();
const PORT = Number(process.env.PORT) || 8765;
const MODEL = 'eleven_flash_v2_5'; // lowest latency
// Only these voices can be requested, so the proxy can't be used as a free TTS service.
// Singaporean-accent voices from the ElevenLabs library, in the same order as the NPC roles in game.js.
export const VOICES = ['O3B4h9iVPqH69Lunrme0', 'keq9BWrGRYbiHfZFjX0i', 'i9SZdx1xJqqryIiaFdmN', 'SuG4FbxBzXRts1WBLBrE', 'PHS7Re4X5gu9oeMk7Pms'];
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.glb': 'model/gltf-binary' };
const PUBLIC = new Set([
  '/client/index.html',
  '/client/api/campus-session.js',
  '/client/campus/game.js', '/client/campus/world.js', '/client/campus/world-floorplan.js',
  '/client/ui/campus-receipt.js', '/client/ui/campus-ui.css', '/client/ui/exposure-meter.js',
  '/logic/rank.js', '/logic/from-discovery.js', '/shared/findings.js',
  '/shared/search-status.js',
  '/shared/spoken-line.js',
  '/data/campus-layout.json',
]);
const forcedIncomplete = process.env.BREADCRUMBS_FORCE_INCOMPLETE?.trim();
const campus = createCampusHandler({
  voices: VOICES,
  synthesise: KEY ? synthesiseSpeech : undefined,
  ...(forcedIncomplete && searchFailureLog(forcedIncomplete) && {
    createSession: input => createSearchSession({ ...input, forceIncomplete: forcedIncomplete }),
  }),
});
const isPublic = f => PUBLIC.has(f) || (/^\/assets\/[\w\-./]+\.(glb|png|jpg)$/.test(f) && !f.includes('..'));

async function synthesiseSpeech({ text, voice }, signal) {
  const response = await fetch('https://api.elevenlabs.io/v1/text-to-speech/' + voice + '?output_format=mp3_44100_128', {
    method: 'POST',
    headers: { 'xi-api-key': KEY, 'content-type': 'application/json', accept: 'audio/mpeg' },
    body: JSON.stringify({ text, model_id: MODEL }),
    redirect: 'error',
    signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]),
  });
  if (!response.ok) {
    await response.body?.cancel();
    const error = new Error('Speech unavailable.');
    error.status = response.status;
    throw error;
  }
  return Buffer.from(await response.arrayBuffer());
}

createServer(async (req, res) => {
  try {
    const path = new URL(req.url, 'http://x').pathname;
    if (path === '/api/tts' || path.startsWith('/api/campus/')) return await campus(req, res, path);
    if (path === '/api/voices') return res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ voices: KEY ? VOICES : [] }));
    const file = path === '/' ? '/client/index.html' : normalize(path).replaceAll('\\', '/');
    if (!isPublic(file)) return res.writeHead(404).end();
    let content;
    try {
      content = await readFile(join(root, file));
    } catch (error) {
      if (['ENOENT', 'ENOTDIR', 'EISDIR'].includes(error.code)) return res.writeHead(404).end();
      throw error;
    }
    res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream' });
    res.end(content);
  } catch (e) { console.error(e); if (!res.headersSent) res.writeHead(500); res.end(); }
}).listen(PORT, () => {
  console.log(`Breadcrumbs on http://localhost:${PORT} (ElevenLabs ${KEY ? 'on' : 'OFF: no key'})`);
  if (missingKeys.length) console.log('Missing environment variables: ' + missingKeys.join(', '));
});
