# Footprint (HackRift 2026)

Walk around SIT Campus Heart. Strangers come up and tell you things about yourself that they found online. At the end you see your digital footprint score, where each item came from, and how to remove it.

Prototype: uses a fictional sample profile (`persona.js`). No real search yet.

## Run
1. Node 18+.
2. Copy `.env.example` to `.env` and put the ElevenLabs key in it (ask the team; never commit it). Without it, the game falls back to the browser's voice.
3. `node server.js`, then open http://localhost:8765.

Controls: WASD or arrow keys to walk, drag to look around, Space to reply.

## Test

From this directory, `npm test` runs the ranking checks with Node's built-in test runner. No install step.
