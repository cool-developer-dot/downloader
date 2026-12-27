import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { arrangeRtlChildren, arrangeRtlText } from './bidi';

const RLI = '\u2067';
const LRI = '\u2066';
const PDI = '\u2069';
const RLM = '\u200F';

describe('arrangeRtlText', () => {
  test('a line without Urdu is left alone', () => {
    assert.equal(arrangeRtlText('MP4 · 1023.1 KB · 360p'), 'MP4 · 1023.1 KB · 360p');
    assert.equal(arrangeRtlText(''), '');
  });

  test('each piece of a mixed line keeps its own order', () => {
    assert.equal(
      arrangeRtlText('103.5 KB · 26 دسمبر، 2026'),
      `${RLM}${LRI}103.5 KB${PDI} · ${RLI}26 دسمبر، 2026${PDI} `,
    );
    assert.equal(arrangeRtlText('MP4 · مکمل'), `${RLM}${LRI}MP4${PDI} · ${RLI}مکمل${PDI} `);
  });

  test('a size stays in one piece inside a sentence', () => {
    assert.equal(arrangeRtlText('181.77 GB خالی'), `${RLM}${LRI}181.77 GB${PDI} خالی `);
    assert.equal(arrangeRtlText('رفتار 1.2 MB/s'), `${RLM}رفتار ${LRI}1.2 MB/s${PDI} `);
    assert.equal(arrangeRtlText('26 Bookmarks ہیں'), `${RLM}26 Bookmarks ہیں `);
  });

  test('done once only', () => {
    const once = arrangeRtlText('103.5 KB · 26 دسمبر');
    assert.equal(arrangeRtlText(once), once);
  });
});

describe('arrangeRtlChildren', () => {
  test('strings and numbers side by side are one line', () => {
    assert.equal(arrangeRtlChildren(['فائلیں ', 5, null, false]), `${RLM}فائلیں 5 `);
  });

  test('elements are kept', () => {
    const children = ['متن', { type: 'b' }];
    assert.equal(arrangeRtlChildren(children), children);
    assert.equal(arrangeRtlChildren(null), null);
  });
});
