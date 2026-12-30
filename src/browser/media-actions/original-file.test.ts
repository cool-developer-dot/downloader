import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { MediaRequestContext } from '@/downloads/types/request-context';

import { resolveOriginalFile } from './original-file';

const PLAYED = 'https://samplelib.com/preview/mp4/sample-10s-2160p.mp4';
const FULL = 'https://samplelib.com/mp4/sample-10s-2160p.mp4';
const requestContext = { pageUrl: 'https://samplelib.com/sample-videos.html' } as unknown as MediaRequestContext;
const base = {
  offeredUrl: PLAYED,
  player: { currentSrc: PLAYED, originalFile: FULL },
  requestContext,
  sameFile: (a: string, b: string) => a === b,
  gate: async (request: { sourceUrl: string }) => ({ ok: true as const, finalUrl: request.sourceUrl, requestContext }),
};

test('the full file offered beside the player is saved instead of the reduced copy', async () => {
  assert.equal((await resolveOriginalFile(base))?.url, FULL);
});

test('the played file is kept when the page names no original, or names it for another video', async () => {
  assert.equal(await resolveOriginalFile({ ...base, player: { currentSrc: PLAYED, originalFile: null } }), null);
  assert.equal(await resolveOriginalFile({ ...base, player: null }), null);
  assert.equal(await resolveOriginalFile({ ...base, offeredUrl: 'https://samplelib.com/preview/mp4/other.mp4' }), null);
});

test('the played file is kept when the original does not answer, answers too late, or fails', async () => {
  assert.equal(await resolveOriginalFile({ ...base, gate: async () => ({ ok: false }) }), null);
  assert.equal(await resolveOriginalFile({ ...base, timeoutMs: 5, gate: () => new Promise(() => {}) }), null);
  assert.equal(await resolveOriginalFile({ ...base, gate: async () => { throw new Error('network'); } }), null);
});
