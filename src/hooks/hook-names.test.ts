import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sources(path);
    return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [path] : [];
  });
}

describe('hook names', () => {
  // React Compiler knows a hook by its name (useSomething). It caches a call such as `notes.use(id)`, the hook is then
  // skipped on the next render, and React stops the screen: this crashed the Player for every video.
  it('no object offers a hook under a name the compiler does not recognise', () => {
    const found = sources('src').filter((path) => {
      const text = readFileSync(path, 'utf8');
      return /(?<!React)\.use\(/.test(text) || /^\s*use: /m.test(text) || /^\s*(?!use[A-Z])\w+: \([^)]*\) => use[A-Z]\w*\(/m.test(text);
    });
    assert.deepEqual(found, []);
  });
});
