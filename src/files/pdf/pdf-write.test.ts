import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { colourLine, hexRow, viewerOf } from '../ui/viewers.ts';
import { pagesOf, PdfWriter } from './pdf-write.ts';

const textOfBytes = (bytes: Uint8Array) => Buffer.from(bytes).toString('latin1');

describe('PDF from pictures', () => {
  test('every object is where the table says, and each page holds its picture', () => {
    const pieces: Uint8Array[] = [];
    const pdf = new PdfWriter({ write: (bytes) => void pieces.push(bytes) });
    const jpeg = Uint8Array.of(0xff, 0xd8, 1, 2, 3, 0xff, 0xd9);
    pdf.page({ jpeg, pixelWidth: 10, pixelHeight: 20, width: 595, height: 842 });
    pdf.page({ jpeg, pixelWidth: 30, pixelHeight: 20, width: 300.5, height: 200 });
    assert.equal(pdf.finish(), 2);
    const file = textOfBytes(Buffer.concat(pieces));
    const start = Number(/startxref\n(\d+)/.exec(file)![1]);
    assert.ok(file.slice(start).startsWith('xref\n0 9\n'));
    const rows = [...file.slice(start).matchAll(/^(\d{10}) 00000 n $/gm)].map((row) => Number(row[1]));
    assert.equal(rows.length, 8);
    rows.forEach((offset, index) => assert.ok(file.slice(offset).startsWith(`${index + 1} 0 obj\n`), `object ${index + 1}`));
    assert.equal(file.split(textOfBytes(jpeg)).length - 1, 2);
    assert.match(file, /MediaBox \[0 0 300\.5 200\]/);
    assert.throws(() => new PdfWriter({ write: () => undefined }).finish());
  });

  test('page lists', () => {
    assert.deepEqual(pagesOf('1-3, 5', 6), [0, 1, 2, 4]);
    assert.deepEqual(pagesOf('2,2', 6), [1]);
    for (const wrong of ['', '0', '3-1', '7', 'a', '1,,2']) assert.equal(pagesOf(wrong, 6), null, wrong);
  });
});

describe('viewers', () => {
  test('which viewer opens a file', () => {
    assert.equal(viewerOf('a.JPG'), 'image');
    assert.equal(viewerOf('book.epub'), 'epub');
    assert.equal(viewerOf('notes.txt'), 'text');
    assert.equal(viewerOf('main.py'), 'code');
    assert.equal(viewerOf('report.docx'), null);
    assert.equal(viewerOf('README', 'text/plain'), 'text');
  });

  test('a coloured line keeps every letter', () => {
    const line = 'const a = "x // y"; // note 12';
    const pieces = colourLine(line);
    assert.equal(pieces.map((piece) => piece.text).join(''), line);
    assert.deepEqual(pieces.filter((piece) => piece.kind !== 'plain').map((piece) => [piece.kind, piece.text]), [['word', 'const'], ['string', '"x // y"'], ['comment', '// note 12']]);
  });

  test('a row of bytes', () => {
    assert.deepEqual(hexRow(Uint8Array.of(0x50, 0x4b, 3), 31), { offset: '0000001F', hex: '50 4B 03               ', text: 'PK·' });
  });
});
