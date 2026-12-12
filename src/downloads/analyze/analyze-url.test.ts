import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, test } from 'node:test';

import { setV2EngineForTests, type V2EnginePort } from '@/downloads/v2/engine-port';

import { analyzeMediaUrl, reasonForHttpStatus } from './analyze-url';

type Call = { url: string; method: string; headers: Record<string, string> };

const realFetch = globalThis.fetch;
let calls: Call[] = [];

function install(handler: (call: Call, index: number) => Response | Promise<Response>): void {
  calls = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const call: Call = {
      url: String(input),
      method: init?.method ?? 'GET',
      headers: Object.fromEntries(Object.entries((init?.headers ?? {}) as Record<string, string>)),
    };
    calls.push(call);
    const response = await handler(call, calls.length - 1);
    if (!response.url) {
      Object.defineProperty(response, 'url', { value: call.url });
    }
    return response;
  }) as typeof fetch;
}

function reply(body: Uint8Array | string, status: number, contentType: string | null, extra: Record<string, string> = {}): Response {
  const headers: Record<string, string> = { ...extra };
  if (contentType) headers['content-type'] = contentType;
  return new Response((typeof body === 'string' ? new TextEncoder().encode(body) : body) as unknown as BodyInit, { status, headers });
}

const bytes = (...values: number[]) => new Uint8Array([...values, ...new Array(Math.max(0, 64 - values.length)).fill(0)]);
/** The first bytes of belaviyo's `sample` (an FLV with no extension). */
const FLV = bytes(0x46, 0x4c, 0x56, 0x01, 0x05, 0x00, 0x00, 0x00, 0x09, 0x00, 0x00, 0x00, 0x00, 0x12, 0x00, 0x01);
const MP3 = bytes(0x49, 0x44, 0x33, 3, 0, 0, 0, 0, 0, 0x21);

// Real answers of the engine's classifier (the Kotlin Probe, recorded 2026-12-12 by LiveCorpusProbeHarness).
const WIRE_DASH_UHD = {
  ok: true, kind: 'dash', finalUrl: 'https://dash.akamaized.net/dash264/TestCasesUHD/2b/11/MultiRate.mpd', contentType: 'application/dash+xml',
  container: 'mp4', sizeBytes: 1005688386, resumable: true, durationMs: 718998, mergesAudio: true, redirects: 0,
  variants: [
    { id: '3', width: 3840, height: 2160, bitrate: 10870369, frameRate: 59.94, videoCodec: 'hev1.2.4.L153.90', needsAudioMux: false, estimatedBytes: 1005688386, decodable: true },
    { id: '2', width: 3840, height: 2160, bitrate: 8308466, frameRate: 59.94, videoCodec: 'hev1.2.4.L153.90', needsAudioMux: false, estimatedBytes: 769000000, decodable: true },
  ],
  audioTracks: [{ id: 'a1', language: 'en', label: null, bitrate: 128000, codec: 'mp4a.40.2', isDefault: true }],
};
const WIRE_HLS_DOLBY = {
  ok: true, kind: 'hls', finalUrl: 'https://media.developer.dolby.com/DolbyVision_Atmos/profile5_HLS/master.m3u8', contentType: 'application/vnd.apple.mpegurl',
  container: 'mp4', sizeBytes: null, resumable: true, durationMs: 175008, mergesAudio: false, redirects: 0,
  variants: [
    { id: 'https://media.developer.dolby.com/DolbyVision_Atmos/profile5_HLS/video/dvh1/2/medium.m3u8', width: 3840, height: 2160, bitrate: 14000000, frameRate: null, videoCodec: 'dvh1.05.09', needsAudioMux: true, estimatedBytes: 300000000, decodable: true },
    { id: 'https://media.developer.dolby.com/DolbyVision_Atmos/profile5_HLS/video/avc1/3/medium.m3u8', width: 1920, height: 1080, bitrate: 6000000, frameRate: null, videoCodec: 'avc1.640028', needsAudioMux: true, estimatedBytes: 130000000, decodable: true },
  ],
  audioTracks: [{ id: 'aud', language: 'en', label: 'English', bitrate: 384000, codec: 'ec-3', isDefault: true }],
};
const failure = (reason: string, httpStatus: number | null, message: string) => ({ ok: false, reason, httpStatus, message, authChallenge: null, disguisedAs: null });

function engineAnswering(answer: (url: string) => unknown): void {
  setV2EngineForTests({ probe: async (request: { url: string }) => answer(request.url) } as unknown as V2EnginePort);
}

beforeEach(() => {
  setV2EngineForTests(null);
});
afterEach(() => {
  globalThis.fetch = realFetch;
  setV2EngineForTests(null);
});

describe('analyzeMediaUrl: what a probe answer means', () => {
  test('HTTP statuses become what happened, not "network error"', () => {
    assert.equal(reasonForHttpStatus(200), null);
    assert.equal(reasonForHttpStatus(206), null);
    assert.equal(reasonForHttpStatus(403), 'ACCESS_DENIED');
    assert.equal(reasonForHttpStatus(401), 'ACCESS_DENIED');
    assert.equal(reasonForHttpStatus(404), 'NOT_FOUND');
    assert.equal(reasonForHttpStatus(410), 'NOT_FOUND');
    assert.equal(reasonForHttpStatus(503), 'NETWORK_ERROR');
  });

  test('an expired signed link (Brightcove: 403, empty body) says access denied', async () => {
    install(() => reply('', 403, null));
    const result = await analyzeMediaUrl('https://manifest.prod.boltdns.net/m/master.m3u8?fastly_token=abc');
    assert.equal(result.downloadable, false);
    assert.equal(result.unsupportedReason, 'ACCESS_DENIED');
  });

  test('a removed file says not found', async () => {
    install(() => reply('Not here', 404, 'text/plain'));
    assert.equal((await analyzeMediaUrl('https://cdn.example/a.mp4')).unsupportedReason, 'NOT_FOUND');
  });
});

describe('analyzeMediaUrl: the probe is a ranged GET that works on any server', () => {
  test('a pre-signed link (signed for GET, so HEAD would be 403) is read with GET and a Range, never HEAD', async () => {
    install((call) => (call.method === 'HEAD' ? reply('', 403, null) : reply(FLV, 206, 'application/octet-stream', { 'content-range': 'bytes 0-63/533653' })));
    const result = await analyzeMediaUrl('https://bucket.s3.example/sample?X-Amz-Signature=abc');
    assert.equal(result.downloadable, true);
    assert.equal(result.container, 'flv');
    assert.deepEqual(calls.map((c) => c.method), ['GET']);
    assert.match(calls[0]!.headers.Range ?? '', /^bytes=0-\d+$/);
    assert.equal(result.fileSize, '533653');
  });

  test('a server that ignores the range (200) is read only up to the prefix', async () => {
    let cancelled = false;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        controller.enqueue(new Uint8Array(4096).fill(0));
      },
      cancel() {
        cancelled = true;
      },
    });
    install(() => new Response(stream, { status: 200, headers: { 'content-type': 'application/octet-stream', 'content-length': '9999999999' } }));
    const result = await analyzeMediaUrl('https://cdn.example/blob');
    assert.equal(cancelled, true);
    assert.equal(result.downloadable, false);
  });

  test('416 and 405 on the range are retried as a plain GET', async () => {
    install((call, index) => (index === 0 ? reply('', 416, null) : reply(FLV, 200, 'application/octet-stream')));
    const result = await analyzeMediaUrl('https://cdn.example/sample');
    assert.equal(result.container, 'flv');
    assert.equal(calls.length, 2);
    assert.equal(calls[1]!.headers.Range, undefined);
  });

  test('a connection that fails once is retried once', async () => {
    install((_call, index) => {
      if (index === 0) throw new TypeError('Network request failed');
      return reply(FLV, 206, 'video/x-flv');
    });
    const result = await analyzeMediaUrl('https://cdn.example/clip.flv');
    assert.equal(result.downloadable, true);
    assert.equal(calls.length, 2);
  });

  test('a link that never answers ends as a network error, not a hang', async () => {
    install(() => {
      throw new TypeError('Network request failed');
    });
    const result = await analyzeMediaUrl('https://cdn.example/clip.flv');
    assert.equal(result.unsupportedReason, 'NETWORK_ERROR');
  });
});

describe('analyzeMediaUrl: the bytes decide what a link is (no engine: the local analysis)', () => {
  test('belaviyo `sample`: no extension, application/octet-stream — an FLV by its bytes', async () => {
    install(() => reply(FLV, 200, 'application/octet-stream'));
    const result = await analyzeMediaUrl('https://cdn.jsdelivr.net/gh/belaviyo/download-with/samples/sample');
    assert.equal(result.downloadable, true);
    assert.equal(result.container, 'flv');
    assert.equal(result.mimeType, 'video/x-flv');
    assert.equal(result.variants?.[0]?.streamType, 'PROGRESSIVE');
  });

  test('an audio link is audio: MP3 by its bytes under a generic type', async () => {
    install(() => reply(MP3, 200, 'application/octet-stream'));
    const result = await analyzeMediaUrl('https://cdn.example/track');
    assert.equal(result.mediaType, 'audio');
    assert.equal(result.container, 'mp3');
    assert.equal(result.variants?.[0]?.streamType, 'AUDIO');
  });

  test('a link that answers with a web page is NO_MEDIA with the page type (the page route takes it)', async () => {
    install(() => reply('<!DOCTYPE html><html><head><title>v</title>', 200, 'text/html; charset=UTF-8'));
    const result = await analyzeMediaUrl('https://www.dailymotion.com/video/x9vbgu4');
    assert.equal(result.unsupportedReason, 'NO_MEDIA');
    assert.equal(result.mimeType, 'text/html');
  });

  test('an MPD is never read as HLS (it was: `.mpd` took the playlist path and failed as "unsupported stream")', async () => {
    install(() => reply('<?xml version="1.0"?><MPD xmlns="urn:mpeg:dash:schema:mpd:2011"/>', 200, 'application/dash+xml'));
    const result = await analyzeMediaUrl('https://dash.akamaized.net/a/Manifest.mpd');
    assert.notEqual(result.container, 'hls');
    assert.equal(result.unsupportedReason, 'UNSUPPORTED_STREAM');
  });
});

describe('analyzeMediaUrl: the engine\'s classifier decides files, HLS and DASH', () => {
  test('a multi-quality DASH manifest becomes its qualities, each a distinct download (representationId)', async () => {
    install(() => reply('<?xml version="1.0"?><MPD xmlns="urn:mpeg:dash:schema:mpd:2011"/>', 200, 'application/dash+xml'));
    engineAnswering(() => WIRE_DASH_UHD);
    const result = await analyzeMediaUrl('https://dash.akamaized.net/dash264/TestCasesUHD/2b/11/MultiRate.mpd');
    assert.equal(result.downloadable, true);
    assert.equal(result.variants?.length, 2);
    assert.deepEqual(result.variants?.map((v) => v.representationId), ['3', '2']);
    assert.ok(result.variants?.every((v) => v.streamType === 'DASH' && v.downloadable));
  });

  test('a manifest served as text/plain (Bitmovin) is still a manifest', async () => {
    install(() => reply('<?xml version="1.0"?>\n<MPD xmlns="urn:mpeg:dash:schema:mpd:2011"></MPD>', 200, 'text/plain'));
    engineAnswering(() => WIRE_DASH_UHD);
    assert.equal((await analyzeMediaUrl('https://cdn.example/stream/manifest')).downloadable, true);
  });

  test('an HLS master with a separate audio group lists its video qualities (Dolby)', async () => {
    install(() => reply('#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1\nv.m3u8\n', 200, 'audio/x-mpegurl'));
    engineAnswering(() => WIRE_HLS_DOLBY);
    const result = await analyzeMediaUrl('https://media.developer.dolby.com/DolbyVision_Atmos/profile5_HLS/master.m3u8');
    assert.equal(result.downloadable, true);
    assert.deepEqual(result.variants?.map((v) => v.label), ['2160p', '1080p']);
    assert.ok(result.variants?.every((v) => v.streamType === 'HLS' && v.representationId));
  });

  test('the file the engine accepts is offered once, with the type its bytes proved', async () => {
    install(() => reply(FLV, 206, 'application/octet-stream', { 'content-range': 'bytes 0-63/533653' }));
    engineAnswering((url) => ({
      ok: true, kind: 'progressive', finalUrl: url, contentType: 'video/x-flv', container: 'flv', sizeBytes: 533653, resumable: false,
      variants: [], audioTracks: [], durationMs: null, mergesAudio: false, redirects: 0,
    }));
    const result = await analyzeMediaUrl('https://cdn.jsdelivr.net/gh/belaviyo/download-with/samples/sample');
    assert.equal(result.downloadable, true);
    assert.equal(result.variants?.length, 1);
    assert.equal(result.variants?.[0]?.container, 'flv');
  });

  test('the engine\'s refusals are told as what they are', async () => {
    const cases: [ReturnType<typeof failure>, string][] = [
      [failure('HTTP_403', 403, 'Access denied'), 'ACCESS_DENIED'],
      [failure('HTTP_404', 404, 'Not found'), 'NOT_FOUND'],
      [failure('LIVE_UNSUPPORTED', null, 'live DASH stream'), 'LIVE_STREAM'],
      [failure('DRM_PROTECTED', null, 'encrypted HLS (EXT-X-KEY)'), 'DRM_PROTECTED'],
      [failure('NETWORK', null, 'Could not reach the server'), 'NETWORK_ERROR'],
    ];
    for (const [wire, expected] of cases) {
      install(() => reply('#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1\nv.m3u8\n', 200, 'application/vnd.apple.mpegurl'));
      engineAnswering(() => wire);
      const result = await analyzeMediaUrl('https://cdn.example/master.m3u8');
      assert.equal(result.downloadable, false, wire.reason);
      assert.equal(result.unsupportedReason, expected, wire.reason);
    }
  });
});

describe('analyzeMediaUrl: plain http in a build that cannot open it (release)', () => {
  test('the link is read over https, as the browser opens a page', async () => {
    install(() => reply('<?xml version="1.0"?><MPD xmlns="urn:mpeg:dash:schema:mpd:2011"/>', 200, 'application/dash+xml'));
    engineAnswering(() => ({ ...WIRE_DASH_UHD, finalUrl: 'https://ftp.itec.aau.at/a.mpd' }));
    const result = await analyzeMediaUrl('http://ftp.itec.aau.at/datasets/a.mpd', { cleartextAllowed: false });
    assert.equal(result.downloadable, true);
    assert.equal(calls[0]!.url, 'https://ftp.itec.aau.at/datasets/a.mpd');
    assert.ok(result.variants?.every((v) => v.sourceUrl.startsWith('https://')));
  });

  test('a site with no secure version is told so, not "network error"', async () => {
    install(() => {
      throw new TypeError('Network request failed');
    });
    const result = await analyzeMediaUrl('http://old.example/clip.mp4', { cleartextAllowed: false });
    assert.equal(result.unsupportedReason, 'INSECURE_SOURCE');
  });

  test('a secure address that sends the link back to plain http leaves nothing this build can open', async () => {
    install(() => {
      const response = reply(FLV, 206, 'video/x-flv');
      Object.defineProperty(response, 'url', { value: 'http://cdn.example/clip.flv' });
      return response;
    });
    const result = await analyzeMediaUrl('https://cdn.example/clip.flv', { cleartextAllowed: false });
    assert.equal(result.unsupportedReason, 'INSECURE_SOURCE');
  });

  test('a debug build opens http as asked', async () => {
    install(() => reply(FLV, 206, 'video/x-flv'));
    const result = await analyzeMediaUrl('http://cdn.example/clip.flv', { cleartextAllowed: true });
    assert.equal(result.downloadable, true);
    assert.equal(calls[0]!.url, 'http://cdn.example/clip.flv');
  });
});
