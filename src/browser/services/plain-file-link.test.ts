import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { engineLeavesFile, isTextFile, namesVideoFile, plainFileVerdict, shortLink, type FirstRead } from './plain-file-link';

const verdict = (url: string, read: FirstRead | null, analysisStatus = 'INVALID_MEDIA', finalUrl: string | null = null) =>
  plainFileVerdict({ url, finalUrl, read, analysisStatus });

describe('plainFileVerdict', () => {
  test('a file the video check refused is saved under its own name', () => {
    assert.deepEqual(verdict('https://a.com/x/report.pdf', { kind: 'other', contentType: 'application/pdf' }), {
      kind: 'save',
      fileName: 'report.pdf',
    });
    assert.equal(verdict('https://a.com/song.mp3', { kind: 'media', contentType: 'audio/mpeg' })?.kind, 'save');
    assert.equal(verdict('https://a.com/clip.mpg', { kind: 'media', contentType: 'video/mpeg' }, 'UNSUPPORTED')?.kind, 'save');
    assert.equal(verdict('https://a.com/a.7z', { kind: 'other', contentType: null })?.kind, 'save');
  });

  test('a text file is a file, a page is not', () => {
    assert.equal(verdict('https://a.com/data.json', { kind: 'document', contentType: 'application/json' })?.kind, 'save');
    assert.equal(verdict('https://a.com/notes.txt', { kind: 'document', contentType: 'text/plain; charset=utf-8' })?.kind, 'save');
    assert.equal(verdict('https://a.com/watch.php', { kind: 'document', contentType: 'text/plain' }, 'UNRESOLVED'), null);
    assert.equal(verdict('https://a.com/notes.txt', { kind: 'document', contentType: 'text/html' }, 'UNRESOLVED'), null);
    assert.equal(verdict('https://a.com/video/12', { kind: 'document', contentType: 'text/html' }, 'UNRESOLVED'), null);
    assert.equal(isTextFile('application/json', ['https://api.a.com/v1/items']), false);
    assert.equal(isTextFile(null, ['https://a.com/notes.txt']), false);
  });

  test('an app or a program needs the warning, a protected file is refused', () => {
    assert.equal(verdict('https://a.com/app.apk', { kind: 'other', contentType: null })?.kind, 'confirm');
    assert.equal(verdict('https://a.com/run.py', { kind: 'document', contentType: 'text/plain' })?.kind, 'confirm');
    assert.equal(verdict('https://a.com/movie.mp4.exe', { kind: 'other', contentType: null })?.kind, 'confirm');
    // The link redirects to a program: its real name decides, not the one that was pasted.
    assert.equal(verdict('https://a.com/get.pdf', { kind: 'other', contentType: null }, 'INVALID_MEDIA', 'https://b.com/setup.exe')?.kind, 'confirm');
    assert.equal(verdict('https://a.com/song.m4p', { kind: 'media', contentType: 'audio/mp4' })?.kind, 'protected');
  });

  test('the engine decides whether a media file is saved as it is', () => {
    assert.equal(engineLeavesFile({ ok: false, reason: 'UNSUPPORTED_FORMAT' }), true);
    assert.equal(engineLeavesFile({ ok: false, reason: 'NOT_MEDIA' }), true);
    assert.equal(engineLeavesFile({ ok: true }), true);
    for (const reason of ['DRM_PROTECTED', 'LIVE_UNSUPPORTED', 'NETWORK', 'HTTP_403']) {
      assert.equal(engineLeavesFile({ ok: false, reason }), false, reason);
    }
    assert.equal(engineLeavesFile({ ok: false, reason: 'NOT_MEDIA', disguisedAs: 'apk' }), false);
    assert.equal(engineLeavesFile(null), false);
    assert.equal(namesVideoFile('https://a.com/clip.vob?x=1'), true);
    assert.equal(namesVideoFile('https://a.com/report.pdf'), false);
    assert.equal(namesVideoFile('https://a.com/video'), false);
  });

  test('rights, live and playlists keep their own outcome', () => {
    const video: FirstRead = { kind: 'media', contentType: 'video/mp4' };
    for (const status of ['PROTECTED', 'LIVE_UNSUPPORTED', 'STALE', 'SUPPORTED']) {
      assert.equal(verdict('https://a.com/a.mp4', video, status), null, status);
    }
    assert.equal(verdict('https://a.com/a.m3u8', { kind: 'media', contentType: 'application/vnd.apple.mpegurl' }, 'UNSUPPORTED'), null);
    assert.equal(verdict('https://a.com/a.pdf', { kind: 'failed', contentType: null }), null);
    assert.equal(verdict('https://a.com/a.pdf', null), null);
  });

  test('a row shows the file name, or the site and path', () => {
    assert.equal(shortLink('https://www.a.com/x/My%20file.pdf?dl=1'), 'My file.pdf');
    assert.equal(shortLink('https://www.a.com/watch/12?t=3#x'), 'a.com/watch/12');
    assert.equal(shortLink('https://a.com/'), 'a.com');
  });

  test('a link that names no file is left to the browser', () => {
    assert.equal(verdict('https://a.com/download?id=5', { kind: 'other', contentType: null }), null);
    assert.equal(verdict('https://a.com/releases/v1.0.2', { kind: 'other', contentType: null }), null);
  });
});
