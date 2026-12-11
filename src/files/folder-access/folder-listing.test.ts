import assert from 'node:assert/strict';
import { afterEach, describe, test } from 'node:test';

import {
  cachedListing,
  clearListings,
  documentsFromColumns,
  rememberListing,
  shareRequest,
  type FolderColumns,
} from './folder-listing';

const TREE = 'content://com.android.externalstorage.documents/tree/primary%3ADCIM';

function columns(partial: Partial<FolderColumns> & Pick<FolderColumns, 'ids' | 'names'>): FolderColumns {
  const n = partial.ids.length;
  return {
    uris: partial.ids.map((id) => `${TREE}/document/${encodeURIComponent(id)}`),
    mimeTypes: new Array(n).fill(null),
    sizes: new Array(n).fill(null),
    modified: new Array(n).fill(null),
    directories: new Array(n).fill(false),
    total: n,
    ...partial,
  };
}

afterEach(() => clearListings());

describe('F15 big folders: listing columns', () => {
  test('rows come from the column arrays, with file types and folders', () => {
    const docs = documentsFromColumns(
      columns({
        ids: ['primary:DCIM/Camera', 'primary:DCIM/a.jpg', 'primary:DCIM/b.mp4'],
        names: ['Camera', 'a.jpg', 'b.mp4'],
        mimeTypes: [null, 'image/jpeg', 'video/mp4'],
        sizes: [null, 1024, 2048],
        modified: [10, 20, 30],
        directories: [true, false, false],
      }),
    );
    assert.deepEqual(
      docs.map((d) => [d.name, d.isDirectory, d.fileType, d.sizeBytes]),
      [
        ['Camera', true, null, null],
        ['a.jpg', false, 'image', 1024],
        ['b.mp4', false, 'video', 2048],
      ],
    );
    assert.equal(docs[2]!.uri, `${TREE}/document/primary%3ADCIM%2Fb.mp4`);
    assert.equal(docs[1]!.modifiedAt, 20);
  });

  test('a names-only listing has no sizes or dates and still knows each type by name', () => {
    const docs = documentsFromColumns(columns({ ids: ['x'], names: ['clip.mkv'] }));
    assert.equal(docs[0]!.sizeBytes, null);
    assert.equal(docs[0]!.modifiedAt, null);
    assert.equal(docs[0]!.fileType, 'video');
  });

  test('short or missing columns never throw', () => {
    const docs = documentsFromColumns({ ids: ['a', 'b'], names: ['a.pdf'], uris: ['u1', 'u2'] } as unknown as FolderColumns);
    assert.equal(docs.length, 1);
    assert.equal(docs[0]!.mimeType, null);
    assert.equal(docs[0]!.fileType, 'doc');
  });

  test('thousands of rows are built quickly', () => {
    const n = 20_000;
    const ids = Array.from({ length: n }, (_, i) => `primary:DCIM/Camera/IMG_${i}.jpg`);
    const started = Date.now();
    const docs = documentsFromColumns(columns({ ids, names: ids.map((id) => id.split('/').pop()!) }));
    assert.equal(docs.length, n);
    assert.ok(Date.now() - started < 1000, `took ${Date.now() - started} ms`);
  });
});

describe('F15 big folders: listing cache', () => {
  test('the last listing of a folder is kept; a names-only one never replaces a detailed one', () => {
    rememberListing(TREE, 'd', { documents: [], details: true, at: 1 });
    rememberListing(TREE, 'd', { documents: [], details: false, at: 2 });
    assert.equal(cachedListing(TREE, 'd')?.details, true);
    assert.equal(cachedListing(TREE, null), null);
  });

  test('only the newest folders are kept', () => {
    for (let i = 0; i < 20; i += 1) rememberListing(TREE, `d${i}`, { documents: [], details: true, at: i });
    assert.equal(cachedListing(TREE, 'd0'), null);
    assert.notEqual(cachedListing(TREE, 'd19'), null);
  });

  test('the same request while one runs shares it (no second heavy read)', async () => {
    let calls = 0;
    let release!: () => void;
    const run = () => {
      calls += 1;
      return new Promise<string>((resolve) => {
        release = () => resolve('done');
      });
    };
    const first = shareRequest('k', run);
    const second = shareRequest('k', run);
    assert.equal(calls, 1);
    release();
    assert.equal(await first, 'done');
    assert.equal(await second, 'done');
    await shareRequest('k', async () => {
      calls += 1;
      return 'again';
    });
    assert.equal(calls, 2);
  });
});
