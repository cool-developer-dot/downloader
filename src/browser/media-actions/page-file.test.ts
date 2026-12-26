import assert from 'node:assert/strict';
import { test } from 'node:test';

import { isPlainFileContentType, isPlainFileUrl, pageFileName, plainFilePageName } from './page-file';

test('a page that is itself a file names it; a web page does not', () => {
  assert.equal(pageFileName('https://download.samplelib.com/wav/sample-3s.wav'), 'sample-3s.wav');
  assert.equal(pageFileName('https://x.org/a/clip.ogv?t=1#x'), 'clip.ogv');
  assert.equal(pageFileName('https://x.org/My%20Song.flac'), 'My Song.flac');
  assert.equal(pageFileName('https://x.org/index.html'), null);
  assert.equal(pageFileName('https://x.org/watch'), null);
  assert.equal(pageFileName('https://x.org/'), null);
  assert.equal(pageFileName('file:///sdcard/a.wav'), null);
  assert.equal(pageFileName(null), null);
});

test('a page shown as a plain file (text, JSON, a subtitle, an image) is told apart from a web page and from media', () => {
  for (const type of ['text/plain', 'text/plain; charset=utf-8', 'application/json', 'text/xml', 'image/png', 'image/svg+xml', 'text/vtt']) {
    assert.equal(isPlainFileContentType(type), true, type);
  }
  for (const type of ['text/html', 'text/html; charset=UTF-8', 'application/xhtml+xml', 'video/mp4', 'audio/mpeg', '', null, undefined]) {
    assert.equal(isPlainFileContentType(type), false, String(type));
  }
});

test('a plain-file page is named by its URL, or by its path and type when the URL has no extension', () => {
  assert.equal(plainFilePageName('https://filesamples.com/samples/document/txt/sample1.txt', 'text/plain'), 'sample1.txt');
  assert.equal(plainFilePageName('https://api.example.org/v1/items', 'application/json; charset=utf-8'), 'items.json');
  assert.equal(plainFilePageName('https://cdn.example.org/', 'image/png'), 'download.png');
  assert.equal(plainFilePageName('https://x.org/data', 'application/x-unknown'), 'data');
  assert.equal(plainFilePageName('about:blank', 'text/plain'), null);
  assert.equal(plainFilePageName(null, 'text/plain'), null);
});

test('a page that could not say its type is judged by its address: pictures, documents and text files only', () => {
  for (const url of [
    'https://raw.githubusercontent.com/apache/tika/main/x/testRTF.rtf',
    'https://raw.githubusercontent.com/x/y/main/sample1.xspf',
    'https://raw.githubusercontent.com/x/y/main/icon.svg',
    'https://raw.githubusercontent.com/x/y/main/subs.vtt',
    'https://raw.githubusercontent.com/x/y/main/run.bat',
    'https://raw.githubusercontent.com/x/y/main/site.webmanifest',
  ]) {
    assert.equal(isPlainFileUrl(url), true, url);
  }
  for (const url of [
    'https://x.org/clip.mp4',
    'https://x.org/song.mp3',
    'https://x.org/live.m3u8',
    'https://x.org/index.html',
    'https://timesofindia.indiatimes.com/india/articleshow/12345.cms',
    'https://x.org/watch',
    null,
  ]) {
    assert.equal(isPlainFileUrl(url), false, String(url));
  }
});
