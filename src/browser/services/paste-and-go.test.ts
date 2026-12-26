import assert from 'node:assert/strict';
import { test } from 'node:test';

import { decidePasteAndGo, MAX_PASTED_SEARCH } from './paste-and-go';

test('a copied link opens, also from inside a caption', () => {
  const plain = decidePasteAndGo('https://news.example/a?b=1');
  assert.deepEqual(plain, { kind: 'open', url: 'https://news.example/a?b=1' });
  const caption = decidePasteAndGo('Look at this https://news.example/a so nice');
  assert.equal(caption.kind === 'open' && caption.url, 'https://news.example/a');
});

test('an address without https:// opens', () => {
  const decision = decidePasteAndGo('example.com');
  assert.equal(decision.kind, 'open');
  assert.equal(decision.kind === 'open' && new URL(decision.url).hostname, 'example.com');
});

test('any other words are searched, line breaks and all', () => {
  const decision = decidePasteAndGo('  best biryani\nin Lahore ');
  assert.equal(decision.kind, 'search');
  assert.equal(decision.kind === 'search' && decision.query, 'best biryani in Lahore');
  const long = decidePasteAndGo('word '.repeat(400));
  assert.ok(long.kind === 'search' && long.query.length <= MAX_PASTED_SEARCH);
});

test('nothing copied, and what is never opened', () => {
  assert.equal(decidePasteAndGo('').kind, 'empty');
  assert.equal(decidePasteAndGo('  \n ').kind, 'empty');
  assert.equal(decidePasteAndGo(null).kind, 'empty');
  assert.equal(decidePasteAndGo('https://www.youtube.com/watch?v=dQw4w9WgXcQ').kind, 'youtube');
  assert.notEqual(decidePasteAndGo('javascript:alert(1)').kind, 'open');
});
