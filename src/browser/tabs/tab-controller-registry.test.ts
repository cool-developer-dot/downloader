import assert from 'node:assert/strict';
import { afterEach, describe, test } from 'node:test';

import { createNoopTabController, tabControllerRegistry, type TabWebViewController } from './tab-controller-registry';

const TAB = 'tab-registry-test';

function controller(loads: string[] = []): TabWebViewController {
  return { ...createNoopTabController(TAB), loadUrl: (url: string) => loads.push(url) };
}

describe('tabControllerRegistry: two mounts of one tab overlap', () => {
  const registered: TabWebViewController[] = [];
  function register(c: TabWebViewController): TabWebViewController {
    registered.push(c);
    tabControllerRegistry.register(TAB, c);
    return c;
  }

  afterEach(() => {
    for (const c of registered.splice(0)) tabControllerRegistry.unregister(TAB, c);
  });

  test('the newest mount serves the tab while both are mounted', () => {
    const older = register(controller());
    const newer = register(controller());
    assert.equal(tabControllerRegistry.get(TAB), newer);
    assert.notEqual(tabControllerRegistry.get(TAB), older);
  });

  test('the newer mount unmounting first leaves the older one serving the tab', () => {
    const older = register(controller());
    const newer = register(controller());
    tabControllerRegistry.unregister(TAB, newer);
    assert.equal(tabControllerRegistry.get(TAB), older);
  });

  test('the older mount unmounting first keeps the newer one serving the tab', () => {
    const older = register(controller());
    const newer = register(controller());
    tabControllerRegistry.unregister(TAB, older);
    assert.equal(tabControllerRegistry.get(TAB), newer);
  });

  test('re-registering the same mount does not duplicate it', () => {
    const only = register(controller());
    tabControllerRegistry.register(TAB, only);
    tabControllerRegistry.unregister(TAB, only);
    assert.equal(tabControllerRegistry.get(TAB), undefined);
  });

  test('the lower mount registering again (its page changed) does not take over from the one on top', () => {
    const older = register(controller());
    const newer = register(controller());
    const olderAfterLoad = { ...older, sourceUri: 'https://example.org/' };
    tabControllerRegistry.register(TAB, olderAfterLoad);
    assert.equal(tabControllerRegistry.get(TAB), newer);
    tabControllerRegistry.unregister(TAB, newer);
    assert.equal(tabControllerRegistry.get(TAB), olderAfterLoad);
  });

  test('a quick-access tile or suggestion still opens after the second Browser screen closes', () => {
    // Tester videos 2026-12-11: a second Browser screen pushed over the first, then popped, wiped the tab's entry;
    // every tile and suggestion then did nothing (or said "not a valid address") until the app was restarted.
    const loads: string[] = [];
    register(controller(loads));
    const second = register(controller());
    tabControllerRegistry.unregister(TAB, second);

    // What loadUrlForTab (active-tab-navigation.service) does for a tile or a suggestion.
    const live = tabControllerRegistry.get(TAB);
    assert.ok(live, 'the tab still has a controller');
    live.loadUrl('https://vimeo.com/watch');
    assert.deepEqual(loads, ['https://vimeo.com/watch']);
  });
});
