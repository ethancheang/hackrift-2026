import assert from 'node:assert/strict';
import test from 'node:test';
import { searchFailureLog, searchFailureStatus, searchNotConfigured, speechFailureLog } from './search-status.js';

test('a timeout already on the session is a short HUD status and one named server line', () => {
  assert.equal(searchFailureStatus('reveal-coverage-timeout'), 'Search timed out');
  assert.equal(searchFailureLog('reveal-coverage-timeout'),
    'Search incomplete: Exa failed because the extra public-credit search timed out.');
  assert.equal(searchNotConfigured('reveal-coverage-timeout'), false);
});

test('provider failures name Exa or Gemma and stay out of the not-configured note', () => {
  assert.match(searchFailureLog('evidence-check-failed'), /Gemma\/Adaption/);
  assert.match(searchFailureLog('search-failed'), /Exa/);
  assert.match(searchFailureLog('original-unavailable'), /Exa/);
  assert.equal(searchFailureStatus('evidence-check-failed'), 'Search failed');
  assert.equal(searchFailureLog('exa-access-denied'), '');
  assert.equal(searchFailureStatus('insufficient-sourced-reveals'), '');
  assert.equal(searchFailureLog('insufficient-sourced-reveals'), '');
});

test('an ElevenLabs failure names that step without copying the request', () => {
  const timeout = new Error('https://api.elevenlabs.io/v1/text-to-speech/secret-voice');
  timeout.name = 'TimeoutError';
  assert.equal(speechFailureLog(timeout), 'ElevenLabs failed because the request timed out.');
  const denied = new Error('Speech unavailable.');
  denied.status = 401;
  assert.equal(speechFailureLog(denied), 'ElevenLabs failed because HTTP 401.');
  assert.equal(speechFailureLog(new Error('Set ELEVENLABS_API_KEY to sk-live-secret')),
    'ElevenLabs failed because speech is unavailable.');
});
