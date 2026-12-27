import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { folderAtPath, folderBefore, folderVisited } from './folder-places';
import { inCollection, isScreenshot } from './smart-collections';

const folders = [
  { id: 'm', name: 'Movies', parentId: null },
  { id: 'y', name: '2026', parentId: 'm' },
  { id: 'n', name: 'Notes', parentId: null },
];

describe('Files: places', () => {
  test('a typed path finds its folder', () => {
    assert.equal(folderAtPath('Movies/2026', folders, ['VidoraX']), 'y');
    assert.equal(folderAtPath('/vidorax/movies/', folders, ['VidoraX']), 'm');
    assert.equal(folderAtPath('Files › Movies › 2026', folders, ['VidoraX', 'Files']), 'y');
    assert.equal(folderAtPath('/', folders, ['VidoraX']), 'root');
    assert.equal(folderAtPath('Movies/2025', folders, ['VidoraX']), null);
  });

  test('Back walks the folders in the order they were opened', () => {
    for (const id of ['m', 'y', 'n']) folderVisited(id);
    assert.equal(folderBefore('n'), 'y');
    folderVisited('y');
    assert.equal(folderBefore('y'), 'm');
    assert.equal(folderBefore(null), null);
  });
});

describe('Files: smart collections', () => {
  const now = Date.parse('2026-12-26T12:00:00Z');
  const facts = { bytes: 5, tagged: false, watched: false, now };
  const file = { id: '1', fileName: 'a.mp4', fileType: 'video' as const, downloadedAt: '2026-12-24T00:00:00Z', completed: false };

  test('each rule picks its files', () => {
    assert.ok(inCollection('week', file, facts));
    assert.ok(!inCollection('old', file, facts));
    assert.ok(inCollection('old', { ...file, downloadedAt: '2026-01-01T00:00:00Z' }, facts));
    assert.ok(!inCollection('old', { ...file, downloadedAt: null }, facts));
    assert.ok(inCollection('unwatched', file, facts));
    assert.ok(!inCollection('unwatched', file, { ...facts, watched: true }));
    assert.ok(inCollection('large', file, { ...facts, bytes: 200 * 1024 * 1024 }));
    assert.ok(inCollection('tagged', file, { ...facts, tagged: true }));
  });

  test('screenshots by the names phones give them', () => {
    for (const fileName of ['Screenshot_20261224-101500.png', 'Screen Shot 2026.jpg', 'screenshot-1.webp']) assert.ok(isScreenshot({ fileName }), fileName);
    for (const fileName of ['Screenshot.mp4', 'photo.jpg']) assert.ok(!isScreenshot({ fileName }), fileName);
  });
});
