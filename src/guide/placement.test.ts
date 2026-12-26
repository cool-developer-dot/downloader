import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { guideEn } from '../localization/catalogs/guide.en.ts';
import { guideUr } from '../localization/catalogs/guide.ur.ts';
import { NOT_BUILT } from './not-built.ts';
import { GUIDE_SCREENS, type GuideControl } from './placement.ts';

type Item = { id: string; control: GuideControl };
type Screen = { tab: string; top: readonly Item[]; groups: readonly { head: string; items: readonly Item[] }[] };
const screens = Object.entries(GUIDE_SCREENS as unknown as Record<string, Screen>);
const itemsOf = (screen: Screen) => [...screen.top, ...screen.groups.flatMap((group) => [...group.items])];
const all = screens.flatMap(([, screen]) => itemsOf(screen));

test('the guide has its 65 screens and every feature the client placed', () => {
  assert.deepEqual(screens.map(([n]) => Number(n)), Array.from({ length: 65 }, (_, i) => i + 1));
  // 609 from the client's numbered list, and what the guide shows without a number.
  const ids = new Set(all.map((item) => item.id));
  assert.equal([...ids].filter((id) => /^f\d+$/.test(id)).length, 609);
  assert.equal([...ids].filter((id) => /^x[A-Z]/.test(id)).length, 79);
  assert.equal(ids.size, 609 + 79);
});

test('a screen never shows a feature twice, and its top bar stays small', () => {
  for (const [n, screen] of screens) {
    const ids = itemsOf(screen).map((item) => item.id);
    assert.equal(new Set(ids).size, ids.length, `screen ${n}`);
    // Three is the guide's own rule; its Downloads list breaks it with the speed and the three "all" buttons.
    assert.ok(screen.top.length <= (n === '10' ? 4 : 3), `screen ${n}`);
  }
});

test('every screen, heading and feature has its name in both languages', () => {
  const names = [...screens.flatMap(([n, screen]) => [`s${n}`, ...screen.groups.map((group) => group.head)]), ...all.map((item) => item.id)];
  for (const catalog of [guideEn, guideUr] as Record<string, string>[]) {
    assert.deepEqual(names.filter((name) => !catalog[name]), []);
  }
});

test('what is not built is on the screen it is left off', () => {
  for (const [n, ids] of Object.entries(NOT_BUILT as Record<string, readonly string[]>)) {
    const there = itemsOf((GUIDE_SCREENS as unknown as Record<string, Screen>)[n]!).map((item) => item.id);
    for (const id of ids) assert.ok(there.includes(id), `${id} on ${n}`);
  }
});

test('the app has a screen for every one of the 65', () => {
  const sources: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (entry.name.endsWith('.tsx')) sources.push(readFileSync(path, 'utf8'));
    }
  };
  for (const dir of ['src/screens', 'src/browser', 'src/files', 'src/player']) if (existsSync(dir)) walk(dir);
  const text = sources.join('\n');
  // 30 (App settings) is drawn heading by heading.
  const missing = screens.map(([n]) => n).filter((n) => !text.includes(n === '30' ? '<GuideSettingsSection' : `GuideBindings<${n}>`));
  assert.deepEqual(missing, []);
});
