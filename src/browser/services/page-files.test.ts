import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { runInNewContext } from 'node:vm';

import { buildPageFilesScript, pageFilesInHtml } from './page-files';

const EXTENSIONS = ['mp4', 'mp3', 'pdf', 'jpg'];
const PAGE = 'https://example.com/files/index.html';

describe('files a page links to', () => {
  test('from its HTML: songs, documents, pictures and players, each once, in page order', () => {
    const html = `
      <a class="x" href="song.mp3">Song</a>
      <a href='/docs/guide.PDF?v=1&amp;lang=en'>Guide</a>
      <a href=photo.jpg>Photo</a>
      <a href="song.mp3#again">Song again</a>
      <a href="/wiki/File:Photo.jpg">About the photo</a>
      <a href="page.html">Page</a> <a data-href="hidden.mp4">No</a> <a href="mailto:a@b.c">Mail</a>
      <video poster="p.jpg" src="//cdn.example.com/stream?id=7"></video>
      <audio controls><source src="live.mp3"></audio>`;
    assert.deepEqual(pageFilesInHtml(html, PAGE, EXTENSIONS), [
      'https://example.com/files/song.mp3',
      'https://example.com/docs/guide.PDF?v=1&lang=en',
      'https://example.com/files/photo.jpg',
      'https://cdn.example.com/stream?id=7',
      'https://example.com/files/live.mp3',
    ]);
  });

  test('a <base> address is respected', () => {
    assert.deepEqual(pageFilesInHtml('<base href="/other/"><a href="a.pdf">A</a>', PAGE, EXTENSIONS), ['https://example.com/other/a.pdf']);
  });

  test('from the page itself: the same rules', () => {
    const posted: string[] = [];
    const anchors = ['https://example.com/a.mp3', 'https://example.com/a.mp3#t', 'https://example.com/File:B.jpg', 'https://example.com/c.PDF?x=1', 'https://example.com/d'];
    runInNewContext(buildPageFilesScript('r1', EXTENSIONS), {
      document: {
        querySelectorAll: (selector: string) =>
          selector.startsWith('video') ? [{ currentSrc: 'https://example.com/stream', src: '' }] : anchors.map((href) => ({ href })),
      },
      location: { href: PAGE },
      window: { ReactNativeWebView: { postMessage: (raw: string) => posted.push(raw) } },
    });
    const { payload } = JSON.parse(posted[0]!) as { payload: { requestId: string; links: string[] } };
    assert.equal(payload.requestId, 'r1');
    assert.deepEqual(payload.links, ['https://example.com/stream', 'https://example.com/a.mp3', 'https://example.com/c.PDF?x=1']);
  });
});
