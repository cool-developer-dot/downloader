import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import type { FileType } from '@/files/ui/file-types';

import { openTargetOf, playableQueue } from './open-target';

const target = (fileType: FileType, fileName: string, mimeType: string | null = null) => openTargetOf({ fileType, fileName, mimeType });

describe('Files F1: tapping a file', () => {
  test('video and audio open the Player; a PDF the viewer; an APK its details (never an install)', () => {
    assert.equal(target('video', 'clip.mp4'), 'player');
    assert.equal(target('audio', 'song.mp3'), 'player');
    assert.equal(target('doc', 'guide.pdf'), 'pdf');
    assert.equal(target('doc', 'guide', 'application/pdf'), 'pdf');
    assert.equal(target('apk', 'app.apk'), 'apk-details');
  });

  test('pictures and texts open in VidoraX’s viewers, other documents and anything unknown in Android’s Open with; a ZIP or TAR.GZ on the archive screen', () => {
    assert.equal(target('image', 'photo.jpg'), 'viewer');
    assert.equal(target('image', 'photo.psd'), 'open-with');
    assert.equal(target('doc', 'notes.txt'), 'viewer');
    assert.equal(target('other', 'main.py'), 'viewer');
    for (const name of ['captions.sbv', 'film.smi', 'cd1.idx', 'paper.tex', 'feed.rss', 'lab.ipynb']) assert.equal(target('doc', name), 'viewer', name);
    // A contact or a calendar file belongs to the app that keeps them.
    assert.equal(target('doc', 'ann.vcf'), 'open-with');
    assert.equal(target('doc', 'notes.docx'), 'open-with');
    assert.equal(target('other', 'data.bin'), 'open-with');
    assert.equal(target('archive', 'photos.zip'), 'archive');
    assert.equal(target('archive', 'photos.tar.gz'), 'archive');
    assert.equal(target('archive', 'photos.rar'), 'open-with');
  });

  test('the Player’s queue is the list’s videos and audio, in the order shown', () => {
    assert.deepEqual(
      playableQueue([
        { id: 'a', fileType: 'video' },
        { id: 'b', fileType: 'doc' },
        { id: 'c', fileType: 'audio' },
      ]),
      ['a', 'c'],
    );
  });

  test('⏮ / ⏭ never step onto a file the browser handed to Android (it plays on its own)', () => {
    assert.deepEqual(
      playableQueue([
        { id: 'a', fileType: 'video' },
        { id: 'sysdl:3', fileType: 'audio' },
        { id: 'c', fileType: 'audio' },
      ]),
      ['a', 'c'],
    );
  });
});
