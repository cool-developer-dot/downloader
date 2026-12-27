import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import vm from 'node:vm';

import { PAGE_DARK_BASE, needsPageDarkScript, pageDarkCss, pageDarkScript } from './page-dark-script.ts';

type Styles = { body?: string; html?: string; scheme?: string };

/** Just enough of a page: its backgrounds, its style elements and the timers. */
function fakePage(styles: Styles) {
  const nodes: Record<string, unknown>[] = [];
  const head = {
    appendChild(node: Record<string, unknown>) {
      nodes.push(node);
      node.parentNode = head;
    },
    removeChild(node: Record<string, unknown>) {
      nodes.splice(nodes.indexOf(node), 1);
      node.parentNode = null;
    },
  };
  const documentElement = { kind: 'html' };
  const body = { kind: 'body' };
  const timers: (() => void)[] = [];
  const context: Record<string, unknown> = {
    document: {
      documentElement,
      body,
      head,
      readyState: 'complete',
      getElementById: (id: string) => nodes.find((n) => n.id === id) ?? null,
      createElement: () => ({ id: '', textContent: '', parentNode: null, disabled: false }),
      addEventListener: () => undefined,
    },
    addEventListener: () => undefined,
    getComputedStyle: (node: { kind: string }) => ({
      backgroundColor: (node.kind === 'body' ? styles.body : styles.html) ?? 'rgba(0, 0, 0, 0)',
      colorScheme: styles.scheme ?? 'normal',
    }),
    setTimeout: (run: () => void) => timers.push(run),
  };
  context.window = context;
  vm.createContext(context);
  return {
    run: (script: string) => vm.runInContext(script, context),
    later: () => timers.splice(0).forEach((run) => run()),
    css: () => (nodes.length ? String(nodes[0].textContent) : null),
    styles,
  };
}

describe('force dark on Android 13+ with a light app', () => {
  test('only where WebView does not darken the page itself', () => {
    assert.equal(needsPageDarkScript({ forceDark: true, appDark: false, androidVersion: 37 }), true);
    assert.equal(needsPageDarkScript({ forceDark: true, appDark: false, androidVersion: 33 }), true);
    assert.equal(needsPageDarkScript({ forceDark: true, appDark: true, androidVersion: 37 }), false, 'WebView does it');
    assert.equal(needsPageDarkScript({ forceDark: true, appDark: false, androidVersion: 32 }), false, 'forceDarkOn does it');
    assert.equal(needsPageDarkScript({ forceDark: false, appDark: false, androidVersion: 37 }), false);
    assert.equal(needsPageDarkScript({ forceDark: true, appDark: false, androidVersion: null }), false);
  });

  test('a light page turns dark and keeps its own background colour as the base', () => {
    const page = fakePage({ body: 'rgb(238, 238, 238)' });
    page.run(pageDarkScript(true));
    assert.equal(page.css(), pageDarkCss('rgb(238, 238, 238)'));
    page.run(pageDarkScript(false));
    assert.equal(page.css(), null, 'switched off: the page is as it was');
  });

  test('a page without a background gets one, or its turned text would be white on white', () => {
    const page = fakePage({});
    page.run(pageDarkScript(true));
    assert.equal(page.css(), pageDarkCss(PAGE_DARK_BASE));
  });

  test('a page that is dark already is left alone, also when its theme arrives late', () => {
    for (const styles of [{ body: 'rgb(18, 18, 18)' }, { html: 'rgb(0, 0, 0)' }, { scheme: 'dark' }]) {
      const page = fakePage(styles);
      page.run(pageDarkScript(true));
      assert.equal(page.css(), null, JSON.stringify(styles));
    }
    const late = fakePage({ body: 'rgb(255, 255, 255)' });
    late.run(pageDarkScript(true));
    assert.ok(late.css());
    late.styles.body = 'rgb(20, 20, 24)';
    late.later();
    assert.equal(late.css(), null);
  });

  test('a check left over from before a change does nothing', () => {
    const page = fakePage({ body: 'rgb(255, 255, 255)' });
    page.run(pageDarkScript(true));
    page.run(pageDarkScript(false));
    page.later();
    assert.equal(page.css(), null);
  });

  test('pictures and videos keep their colours, printing stays light', () => {
    const css = pageDarkCss('#fff');
    assert.ok(css.startsWith('@media screen {'));
    for (const own of ['img:not(', 'video', 'iframe', 'canvas']) assert.ok(css.includes(own), own);
    assert.ok(css.includes(':fullscreen'));
  });

  test('a page that breaks the DOM never sees an error', () => {
    const context: Record<string, unknown> = { document: null };
    context.window = context;
    vm.createContext(context);
    assert.doesNotThrow(() => vm.runInContext(pageDarkScript(true), context));
  });
});
