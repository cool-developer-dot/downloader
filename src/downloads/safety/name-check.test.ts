import assert from 'node:assert/strict';
import { test } from 'node:test';

import { nameCheck } from './name-check';

test('a program called like a video is disguised, one called like a program is a program', () => {
  assert.deepEqual(nameCheck('film.mp4', 'apk'), { risky: true, reason: 'disguised', detected: 'apk' });
  assert.deepEqual(nameCheck('App.apk', 'apk'), { risky: true, reason: 'program', detected: 'apk' });
  assert.deepEqual(nameCheck('song.mp3.exe', null), { risky: true, reason: 'double_extension', detected: null });
});

test('a ZIP is only suspicious when it is called like a picture, a song or a film', () => {
  assert.equal(nameCheck('book.epub', 'zip').risky, false);
  assert.equal(nameCheck('photos.zip', 'zip').risky, false);
  assert.equal(nameCheck('photo.jpg', 'zip').reason, 'disguised');
  assert.equal(nameCheck('notes.txt', null).risky, false);
});
