import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { ENABLE_FEATURES, enableParam, enableTarget } from './feature-enable';

describe('a feature that is off opens the screen where it is turned on', () => {
  test('each feature goes to its own switch, named in the banner', () => {
    assert.deepEqual(enableTarget('liveRecording'), { pathname: '/downloads/live-convert', params: { enable: 'liveRecording' } });
    assert.deepEqual(enableTarget('remoteControl'), { pathname: '/remote-control', params: { enable: 'remoteControl' } });
    assert.deepEqual(enableTarget('subtitles'), { pathname: '/downloads/settings', params: { enable: 'subtitles' } });
    for (const spec of Object.values(ENABLE_FEATURES)) {
      assert.match(spec.title, /^featureEnable\./);
    }
  });

  test('only our own features show a banner', () => {
    assert.equal(enableParam('liveRecording'), 'liveRecording');
    assert.equal(enableParam(['subtitles', 'x']), 'subtitles');
    assert.equal(enableParam('toString'), null);
    assert.equal(enableParam('anything'), null);
    assert.equal(enableParam(undefined), null);
  });
});
