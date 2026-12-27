import assert from 'node:assert/strict';
import { afterEach, describe, test } from 'node:test';

import { bindLanguageReader, getFlattenedCatalog } from '@/localization/translate';

import { failureText } from './failure-text';

const english = 'The downloaded file failed integrity checks.';

describe('failureText', () => {
  afterEach(() => bindLanguageReader(() => 'en'));

  test('English keeps the words the download failed with', () => {
    bindLanguageReader(() => 'en');
    assert.equal(failureText({ errorCode: 'FINAL_FILE_INVALID', errorMessage: ` ${english} ` }), english);
    assert.equal(failureText({ errorCode: 'FINAL_FILE_INVALID', errorMessage: '' }), null);
  });

  test('another language gives the reason from its code', () => {
    bindLanguageReader(() => 'ur');
    const urdu = getFlattenedCatalog('ur')['errors.codes.FINAL_FILE_INVALID'];
    assert.ok(urdu && urdu !== english);
    assert.equal(failureText({ errorCode: 'FINAL_FILE_INVALID', errorMessage: english }), urdu);
  });

  test('a code nobody translated, or none, keeps the stored words', () => {
    bindLanguageReader(() => 'ur');
    assert.equal(failureText({ errorCode: 'SOMETHING_NEW', errorMessage: english }), english);
    assert.equal(failureText({ errorCode: null, errorMessage: english }), english);
  });
});
