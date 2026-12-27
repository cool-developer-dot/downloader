import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { AnalyzedMediaSelection } from '@/downloads/quality/types';

import { pastedLinkOffer } from './pasted-link';

const link = (over: Partial<AnalyzedMediaSelection>): AnalyzedMediaSelection =>
  ({ title: null, sourceUrl: 'https://a.example/x', finalUrl: 'https://a.example/x', options: [], ...over }) as AnalyzedMediaSelection;

test('a pasted link without a title is named by its file, never left nameless', () => {
  const offer = pastedLinkOffer(link({ finalUrl: 'https://cdn.example/v/Big_Buck_Bunny_1080_10s_30MB.mp4?sig=1' }));
  assert.equal(offer.selection.title, 'Big_Buck_Bunny_1080_10s_30MB.mp4');
  assert.equal(offer.pageUrl, 'https://cdn.example/v/Big_Buck_Bunny_1080_10s_30MB.mp4?sig=1');
  assert.equal(pastedLinkOffer(link({ finalUrl: 'https://cdn.example/x36xhzz.m3u8' })).selection.title, 'x36xhzz');
});

test('a title the page gave is kept, and the link asked is the page when there was no redirect', () => {
  const offer = pastedLinkOffer(link({ title: 'Forest walk', finalUrl: '' }));
  assert.equal(offer.selection.title, 'Forest walk');
  assert.equal(offer.pageUrl, 'https://a.example/x');
});
