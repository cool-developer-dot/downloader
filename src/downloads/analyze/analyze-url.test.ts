import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, test } from 'node:test';

import { plainLinkOutcome } from '@/downloads/quality/format';
import { setV2EngineForTests, type V2EnginePort } from '@/downloads/v2/engine-port';

import { analyzeMediaUrl, linkAsksForLogin, reasonForHttpStatus } from './analyze-url';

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

  test('only a 401 asks for a login (the Add screen then shows the sign-in)', async () => {
    install(() => reply('', 401, null));
    assert.equal(linkAsksForLogin(await analyzeMediaUrl('https://nas.example/film.mp4')), true);
    install(() => reply('', 403, null));
    assert.equal(linkAsksForLogin(await analyzeMediaUrl('https://nas.example/film.mp4')), false);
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

  test('a Smooth Streaming link is asked for by its manifest and becomes its qualities', async () => {
    install(() => reply('<?xml version="1.0"?><SmoothStreamingMedia MajorVersion="2"/>', 200, 'text/xml'));
    const probed: string[] = [];
    engineAnswering((url) => {
      probed.push(url);
      return { ...WIRE_DASH_UHD, finalUrl: 'https://media.example/movie.ism/Manifest' };
    });
    const result = await analyzeMediaUrl('https://media.example/movie.ism');
    assert.equal(calls[0]!.url, 'https://media.example/movie.ism/Manifest');
    assert.deepEqual(probed, ['https://media.example/movie.ism/Manifest']);
    assert.equal(result.downloadable, true);
    assert.ok(result.variants?.every((v) => v.streamType === 'DASH'));
  });

  test('pictures, fonts, subtitles, code and drawings are files to save, never "a stream that cannot be downloaded"', async () => {
    const PNG = bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);
    const cases: [string, Uint8Array | string, string][] = [
      ['photo.png', PNG, 'image/png'],
      ['photo.jpg', bytes(0xff, 0xd8, 0xff, 0xe0), 'image/jpeg'],
      ['photo.webp', bytes(0x52, 0x49, 0x46, 0x46, 0, 0, 1, 0, 0x57, 0x45, 0x42, 0x50), 'image/webp'],
      ['anim.gif', bytes(0x47, 0x49, 0x46, 0x38, 0x39, 0x61), 'image/gif'],
      ['scan.tif', bytes(0x49, 0x49, 0x2a, 0), 'image/tiff'],
      ['art.psd', bytes(0x38, 0x42, 0x50, 0x53), 'image/vnd.adobe.photoshop'],
      ['plan.dwg', bytes(0x41, 0x43, 0x31, 0x30), 'image/vnd.dwg'],
      ['font.woff2', bytes(0x77, 0x4f, 0x46, 0x32), 'font/woff2'],
      ['font.ttf', bytes(0, 1, 0, 0, 0, 0x0c), 'application/octet-stream'],
      ['movie.srt', '1\n00:00:01,000 --> 00:00:02,000\nHello\n', 'text/plain'],
      ['movie.vtt', 'WEBVTT\n\n00:01.000 --> 00:02.000\nHello\n', 'text/plain'],
      ['app.js', 'console.log(1);\n', 'application/javascript'],
      ['site.css', 'body { color: red }\n', 'text/plain'],
    ];
    engineAnswering(() => failure('UNSUPPORTED_FORMAT', null, 'unrecognized container'));
    for (const [name, body, type] of cases) {
      install(() => reply(body, 200, type));
      const result = await analyzeMediaUrl(`https://files.example/${name}`);
      assert.equal(result.variants?.length ?? 0, 0, name);
      assert.equal(plainLinkOutcome(result.unsupportedReason), 'file', `${name}: ${result.unsupportedReason}`);
    }
  });

  test('a protected Smooth Streaming link says it is protected', async () => {
    install(() => reply('<?xml version="1.0"?><SmoothStreamingMedia MajorVersion="2"/>', 200, 'text/xml'));
    engineAnswering(() => failure('DRM_PROTECTED', null, 'DRM-protected Smooth Streaming'));
    assert.equal((await analyzeMediaUrl('https://media.example/movie.ism/Manifest')).unsupportedReason, 'DRM_PROTECTED');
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

  test('an audio file the engine accepts is offered as audio, in its own container, never as a video', async () => {
    const cases: [string, Uint8Array, string, string][] = [
      ['https://cdn.example/song.mp3', MP3, 'mp3', 'audio/mpeg'],
      ['https://cdn.example/clip.ogg', bytes(0x4f, 0x67, 0x67, 0x53), 'ogg', 'audio/ogg'],
      ['https://cdn.example/voice.opus', bytes(0x4f, 0x67, 0x67, 0x53, ...new Array(24).fill(0), 0x4f, 0x70, 0x75, 0x73, 0x48, 0x65, 0x61, 0x64), 'opus', 'audio/opus'],
      ['https://cdn.example/lossless.flac', bytes(0x66, 0x4c, 0x61, 0x43), 'flac', 'audio/flac'],
      ['https://cdn.example/raw.wav', bytes(0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x41, 0x56, 0x45), 'wav', 'audio/wav'],
    ];
    for (const [url, body, container, mime] of cases) {
      install(() => reply(body, 200, 'application/octet-stream'));
      engineAnswering((u) => ({
        ok: true, kind: 'progressive', finalUrl: u, contentType: mime, container, sizeBytes: 5000, resumable: true,
        variants: [], audioTracks: [], durationMs: null, mergesAudio: false, redirects: 0,
      }));
      const result = await analyzeMediaUrl(url);
      assert.equal(result.downloadable, true, url);
      assert.equal(result.mediaType, 'audio', url);
      assert.equal(result.container, container, url);
      assert.equal(result.variants?.[0]?.streamType, 'AUDIO', url);
      assert.equal(result.height, null, `${url}: an audio file has no resolution`);
    }
  });

  test('an audio link the engine refuses is told why, and one it says is a video is not offered as audio', async () => {
    install(() => reply(MP3, 200, 'audio/mpeg'));
    engineAnswering(() => failure('HTTP_403', 403, 'denied'));
    const denied = await analyzeMediaUrl('https://cdn.example/locked.mp3');
    assert.equal(denied.downloadable, false);
    assert.equal(denied.unsupportedReason, 'ACCESS_DENIED');

    engineAnswering((u) => ({
      ok: true, kind: 'progressive', finalUrl: u, contentType: 'video/mp4', container: 'mp4', sizeBytes: 5000, resumable: true,
      variants: [], audioTracks: [], durationMs: null, mergesAudio: false, redirects: 0,
    }));
    const mislabelled = await analyzeMediaUrl('https://cdn.example/not-really.mp3');
    assert.equal(mislabelled.downloadable, false);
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

describe('analyzeMediaUrl: a 403 is retried with the Referer a browser would have sent', () => {
  const hostile = (call: Call) => (call.headers.Referer ? reply(FLV, 206, 'video/x-flv') : reply('', 403, null));

  test('the link\'s own origin lifts hotlink protection, and the Origin goes with it', async () => {
    install(hostile);
    const result = await analyzeMediaUrl('https://cdn.example/media/clip.flv');
    assert.equal(result.downloadable, true);
    assert.equal(calls.length, 2);
    assert.equal(calls[0]!.headers.Referer, undefined);
    assert.equal(calls[1]!.headers.Referer, 'https://cdn.example/');
    assert.equal(calls[1]!.headers.Origin, 'https://cdn.example');
  });

  test('then the page the link came from', async () => {
    install((call) => (call.headers.Referer === 'https://site.example/watch?v=1' ? reply(FLV, 206, 'video/x-flv') : reply('', 403, null)));
    const result = await analyzeMediaUrl('https://cdn.example/media/clip.flv', { pageUrl: 'https://site.example/watch?v=1' });
    assert.equal(result.downloadable, true);
    assert.deepEqual(calls.map((c) => c.headers.Referer ?? null), [null, 'https://cdn.example/', 'https://site.example/watch?v=1']);
  });

  test('access denied is reported only after the retries, never before', async () => {
    install(() => reply('', 403, null));
    const result = await analyzeMediaUrl('https://cdn.example/media/clip.flv', { pageUrl: 'https://site.example/p' });
    assert.equal(result.unsupportedReason, 'ACCESS_DENIED');
    assert.equal(calls.length, 3);
  });

  test('a link that is not refused is not retried, and a given Referer is not overridden', async () => {
    install(() => reply(FLV, 206, 'video/x-flv'));
    await analyzeMediaUrl('https://cdn.example/clip.flv');
    assert.equal(calls.length, 1);
    install(() => reply('', 403, null));
    await analyzeMediaUrl('https://cdn.example/clip.flv', {
      requestContext: { referer: 'https://given.example/' } as never,
    });
    assert.equal(calls.length, 1);
  });
});

describe('analyzeMediaUrl: a web page is searched for its video (the last layer)', () => {
  const page = (body: string) => reply(body, 200, 'text/html; charset=utf-8');
  const WIRE_PROGRESSIVE = (url: string) => ({
    ok: true, kind: 'progressive', finalUrl: url, contentType: 'video/mp4', container: 'mp4', sizeBytes: 1000, resumable: true,
    variants: [], audioTracks: [], durationMs: null, mergesAudio: false, redirects: 0,
  });

  test('og:video on a page leads to the file, verified by the engine like any link', async () => {
    install((call) => (call.url.endsWith('/clip.flv') ? reply(FLV, 200, 'video/x-flv') : page('<html><head><meta property="og:video" content="https://cdn.example/clip.flv"><meta property="og:title" content="A clip"></head></html>')));
    engineAnswering((url) => WIRE_PROGRESSIVE(url));
    const result = await analyzeMediaUrl('https://site.example/watch/1');
    assert.equal(result.downloadable, true);
    assert.equal(result.title, 'A clip');
  });

  test('a page that names no video stays NO_MEDIA with its page type (the Browser then reads it)', async () => {
    install(() => page('<html><body>hello</body></html>'));
    const result = await analyzeMediaUrl('https://site.example/about');
    assert.equal(result.unsupportedReason, 'NO_MEDIA');
    assert.equal(result.mimeType, 'text/html');
  });

  const dmMeta = (extra: object) => JSON.stringify({
    title: 'Midnight Sun', duration: 87, posters: { '240': 'https://s1.dmcdn.net/a/240', '720': 'https://s1.dmcdn.net/a/720' },
    qualities: { auto: [{ type: 'application/x-mpegURL', url: 'https://cdndirector.dailymotion.com/cdn/manifest/video/x7tgad0.m3u8?sec=abc' }] },
    ...extra,
  });
  const dmFetch = (meta: string) => (call: Call) =>
    call.url.includes('/player/metadata/video/') ? reply(meta, 200, 'application/json') : page('<html><head><title>Dailymotion</title></head><body></body></html>');

  test('Dailymotion: the page has no video URL, its public metadata names the HLS stream', async () => {
    install(dmFetch(dmMeta({})));
    engineAnswering(() => WIRE_HLS_DOLBY);
    const result = await analyzeMediaUrl('https://www.dailymotion.com/video/x7tgad0');
    assert.equal(result.downloadable, true);
    assert.equal(result.title, 'Midnight Sun');
    assert.equal(result.thumbnailUrl, 'https://s1.dmcdn.net/a/720');
    assert.ok(calls.some((c) => c.url === 'https://www.dailymotion.com/player/metadata/video/x7tgad0'));
  });

  test('Dailymotion: a removed video is NOT_FOUND, not "no media"', async () => {
    install(dmFetch(JSON.stringify({ error: { type: 'not_found', code: '404' } })));
    assert.equal((await analyzeMediaUrl('https://www.dailymotion.com/video/x2ohmde')).unsupportedReason, 'NOT_FOUND');
  });

  test('Dailymotion: a live stream the engine cannot record says LIVE_STREAM', async () => {
    install(dmFetch(dmMeta({ live_public_status: 'on_air', duration: 0 })));
    engineAnswering(() => failure('LIVE_UNSUPPORTED', null, 'live HLS stream'));
    assert.equal((await analyzeMediaUrl('https://www.dailymotion.com/video/x9vbgu4')).unsupportedReason, 'LIVE_STREAM');
  });
});
