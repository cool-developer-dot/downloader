import assert from 'node:assert/strict';
import { test } from 'node:test';

import { imageTextEn } from '../../localization/catalogs/imageText.en.ts';
import { pictureText } from './image-text-core.ts';

test('the words of a picture are shown without the blank ends', () => {
  assert.deepEqual(pictureText({ status: 'ok', text: '\n Total 1,250 \nThank you \n' }), { text: 'Total 1,250 \nThank you' });
});

test('no words: says so, and which letters can be read', () => {
  const none = { problem: 'imageText.none', languages: true };
  assert.deepEqual(pictureText({ status: 'empty', text: null }), none);
  assert.deepEqual(pictureText({ status: 'ok', text: '  \n' }), none);
  assert.deepEqual(pictureText({ status: 'ok', text: null }), none);
});

test('every other answer has its own sentence, and no answer is a failure', () => {
  assert.deepEqual(pictureText({ status: 'unreadable', text: null }), { problem: 'imageText.unreadable', languages: false });
  assert.deepEqual(pictureText({ status: 'tooLarge', text: null }), { problem: 'imageText.tooLarge', languages: false });
  assert.deepEqual(pictureText({ status: 'failed', text: null }), { problem: 'imageText.failed', languages: false });
  assert.deepEqual(pictureText(null), { problem: 'imageText.failed', languages: false });
  for (const key of ['none', 'unreadable', 'tooLarge', 'failed'] as const) assert.ok(imageTextEn[key]);
});
