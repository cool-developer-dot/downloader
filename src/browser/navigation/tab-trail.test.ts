import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  earlierTrailPages,
  MAX_TRAIL_PAGES,
  recordTrailPage,
  trailsFromSave,
  trailsToSave,
  trimTrailTo,
  type TrailPage,
} from './tab-trail.ts';

const page = (path: string, title = path): TrailPage => ({ url: `https://a.example${path}`, title });
const walk = (...paths: string[]) => paths.reduce<readonly TrailPage[]>((trail, path) => recordTrailPage(trail, page(path)), []);
const urls = (pages: readonly TrailPage[]) => pages.map((p) => p.url.replace('https://a.example', ''));

test('pages are kept in order; the earlier ones come newest first', () => {
  const trail = walk('/1', '/2', '/3');
  assert.deepEqual(urls(earlierTrailPages(trail, 'https://a.example/3')), ['/2', '/1']);
  // From the start page all of them are earlier.
  assert.deepEqual(urls(earlierTrailPages(trail, 'vidorax://home')), ['/3', '/2', '/1']);
});

test('going back shortens the trail; a jump of several pages does too', () => {
  assert.deepEqual(urls(walk('/1', '/2', '/3', '/2')), ['/1', '/2']);
  assert.deepEqual(urls(trimTrailTo(walk('/1', '/2', '/3', '/4'), 'https://a.example/2')), ['/1', '/2']);
  const trail = walk('/1');
  assert.equal(trimTrailTo(trail, 'https://b.example/'), trail);
});

test('a title that arrives later and a #place on the page add no entry', () => {
  let trail = recordTrailPage([], { url: 'https://a.example/1', title: '' });
  trail = recordTrailPage(trail, { url: 'https://a.example/1', title: 'One' });
  assert.deepEqual(trail, [{ url: 'https://a.example/1', title: 'One' }]);
  assert.equal(recordTrailPage(trail, { url: 'https://a.example/1', title: 'One' }), trail, 'unchanged: same list');
  assert.equal(recordTrailPage(trail, { url: 'https://a.example/1#top', title: '' }).length, 1);
});

test('an address whose capitals the site corrects after loading is one page', () => {
  const typed = { url: 'https://en.wikipedia.org/wiki/Badshahi_mosque', title: 'Badshahi Mosque' };
  const corrected = { url: 'https://en.wikipedia.org/wiki/Badshahi_Mosque', title: 'Badshahi Mosque' };
  assert.deepEqual(recordTrailPage(recordTrailPage([], typed), corrected), [corrected]);
  // Short links differ only in capitals and are different pages.
  const a = { url: 'https://sho.rt/aB', title: 'One' };
  const b = { url: 'https://sho.rt/Ab', title: 'Two' };
  assert.deepEqual(recordTrailPage(recordTrailPage([], a), b), [a, b]);
});

test('only web pages, and never more than the limit', () => {
  assert.deepEqual(recordTrailPage([], { url: 'vidorax://home', title: 'Home' }), []);
  const long = walk(...Array.from({ length: MAX_TRAIL_PAGES + 10 }, (_, i) => `/${i}`));
  assert.equal(long.length, MAX_TRAIL_PAGES);
  assert.equal(urls(long).at(-1), `/${MAX_TRAIL_PAGES + 9}`);
});

test('what is saved comes back after a restart; refused tabs and tabs with nothing behind them are not written', () => {
  const trails = new Map([
    ['open', walk('/1', '/2')],
    ['single', walk('/1')],
    ['incog-1', walk('/secret', '/secret2')],
  ]);
  const saved = trailsToSave(trails, (id) => !id.startsWith('incog-'));
  assert.deepEqual(Object.keys(saved!.tabs), ['open']);
  const back = trailsFromSave(JSON.parse(JSON.stringify(saved)));
  assert.deepEqual(back.get('open'), trails.get('open'));
  assert.equal(trailsToSave(trails, () => false), null, 'nothing allowed: nothing to write');
});

test('very long addresses are left out of the saved list and titles are cut', () => {
  const trail = [page('/1', 'T'.repeat(500)), page(`/${'x'.repeat(3000)}`), page('/3')];
  const saved = trailsToSave(new Map([['t', trail]]), () => true)!;
  assert.deepEqual(urls(saved.tabs.t!), ['/1', '/3']);
  assert.equal(saved.tabs.t![0]!.title.length, 160);
});

test('a damaged saved list is ignored', () => {
  assert.equal(trailsFromSave(null).size, 0);
  assert.equal(trailsFromSave({ version: 1, tabs: 'x' }).size, 0);
  const some = trailsFromSave({ version: 1, tabs: { a: [null, { url: 5 }, { url: 'javascript:alert(1)' }, { url: 'https://a.example/1' }], b: 'x' } });
  assert.deepEqual([...some], [['a', [{ url: 'https://a.example/1', title: '' }]]]);
});
