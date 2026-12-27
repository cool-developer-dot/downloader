import assert from 'node:assert/strict';
import { test } from 'node:test';

import { translate } from './translate';

test('a count of 1 takes the singular text, any other the plural', () => {
  assert.equal(translate('linkIntake.batchCount', { count: 1 }, 'en'), '1 link found');
  assert.equal(translate('linkIntake.batchCount', { count: 0 }, 'en'), '0 links found');
  assert.equal(translate('linkIntake.batchCount', { count: 24 }, 'en'), '24 links found');
  assert.equal(translate('archiveImport.someFailed', { count: '1' }, 'en'), '1 file could not be added.');
  assert.equal(translate('linkIntake.batchCount', { count: 1 }, 'ur'), '1 لنک ملا');
});
