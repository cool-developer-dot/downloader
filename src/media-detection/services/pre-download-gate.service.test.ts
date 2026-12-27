import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, test } from 'node:test';

import type { MediaRequestContext } from '@/downloads/types/request-context';

import { verifyMediaCandidate } from './candidate-verifier.service';
import { clearMimeProbeCache } from './mime-probe.service';
import { runPreDownloadGate } from './pre-download-gate.service';

const realFetch = globalThis.fetch;

function serve(type: string): void {
  globalThis.fetch = (async () =>
    new Response(new Uint8Array(1), {
      status: 206,
      headers: { 'content-type': type, 'content-range': 'bytes 0-0/14467072', 'accept-ranges': 'bytes' },
    })) as typeof fetch;
}

const context = (url: string) =>
  ({ mediaUrl: url, pageUrl: url, originalPageUrl: null, referer: null, userAgent: 'test', headers: {}, cookiesRequired: false, hasCookies: false, capturedAt: Date.now() }) as unknown as MediaRequestContext;

const gate = (url: string, transportStreamFile = false) =>
  runPreDownloadGate({ sourceUrl: url, requestContext: context(url), verifiedAtMs: Date.now(), transport: 'PROGRESSIVE', transportStreamFile });

describe('the check behind the Download button', () => {
  beforeEach(() => clearMimeProbeCache());
  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  test('a video served under a type named after its extension is let through', async () => {
    // What Apache really sends for a camcorder .MOD, an .asf and a .ts recording.
    for (const [name, type] of [
      ['clip.MOD', 'audio/x-mod'],
      ['clip.asf', 'application/vnd.ms-asf'],
      ['clip.ts', 'text/vnd.trolltech.linguist'],
    ] as const) {
      serve(type);
      const result = await gate(`https://files.example/${name}`, name.endsWith('.ts'));
      assert.equal(result.ok, true, `${name}: ${result.ok ? '' : result.reason}`);
    }
  });

  test('a web page or an error in place of the video is still refused', async () => {
    for (const type of ['text/html; charset=utf-8', 'application/json', 'text/plain']) {
      clearMimeProbeCache();
      serve(type);
      const result = await gate('https://files.example/clip.mp4');
      assert.equal(result.ok, false, type);
    }
  });

  test('something a page merely loads still needs a media type, and .asf has one', async () => {
    serve('audio/x-mod');
    assert.equal((await verifyMediaCandidate('https://files.example/a.MOD')).ok, false);
    clearMimeProbeCache();
    serve('application/vnd.ms-asf');
    assert.equal((await verifyMediaCandidate('https://files.example/a.asf')).ok, true);
  });
});
