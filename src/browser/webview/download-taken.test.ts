import assert from 'node:assert/strict';
import { test } from 'node:test';

import { notifyDownloadTaken, onDownloadTaken, settledTab } from './download-taken';

const waiting = { takenAs: 'file' as const, loading: true, onHome: false, addressIsShown: false, shown: 'https://a.example/page' };

test('a file link leaves the tab on the page it shows', () => {
  assert.deepEqual(settledTab(waiting), { backTo: 'https://a.example/page' });
});

test('a tab opened only for the file goes Home', () => {
  assert.equal(settledTab({ ...waiting, shown: null }), 'home');
  assert.equal(settledTab({ ...waiting, onHome: true }), 'nothing');
});

test('a video keeps its address, and only the waiting ends', () => {
  assert.equal(settledTab({ ...waiting, takenAs: 'video' }), 'stop');
  assert.equal(settledTab({ ...waiting, takenAs: 'video', loading: false }), 'nothing');
});

test('a file started by the page itself changes no address', () => {
  assert.equal(settledTab({ ...waiting, addressIsShown: true, loading: false }), 'nothing');
  assert.equal(settledTab({ ...waiting, addressIsShown: true }), 'stop');
});

test('listeners hear a taken download until they leave', () => {
  const heard: string[] = [];
  const leave = onDownloadTaken((viewTag, takenAs) => heard.push(`${viewTag} ${takenAs}`));
  notifyDownloadTaken(7, 'file');
  leave();
  notifyDownloadTaken(7, 'video');
  assert.deepEqual(heard, ['7 file']);
});
