import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { parseHlsManifest } from './hls.parser';

const playlist = (keyLine: string) =>
  `#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:4\n${keyLine}\n#EXTINF:4.0,\ns0.ts\n#EXT-X-ENDLIST\n`;

describe('hls.parser: which key tags make a stream protected', () => {
  const flagged = (line: string) => parseHlsManifest(playlist(line), 'https://cdn.example/v/index.m3u8')?.isEncrypted;

  test('a clear AES-128 key (the playlist says where it is) is not protection', () => {
    assert.equal(flagged('#EXT-X-KEY:METHOD=AES-128,URI="key.bin"'), false);
    assert.equal(flagged('#EXT-X-KEY:METHOD=AES-128,URI="key.bin",IV=0x0102,KEYFORMAT="identity"'), false);
    assert.equal(flagged('#EXT-X-KEY:METHOD=NONE'), false);
  });

  test('SAMPLE-AES, other key formats and unknown methods stay protected', () => {
    assert.equal(flagged('#EXT-X-KEY:METHOD=SAMPLE-AES,URI="skd://k",KEYFORMAT="com.apple.streamingkeydelivery"'), true);
    assert.equal(flagged('#EXT-X-KEY:METHOD=SAMPLE-AES-CTR,URI="data:text/plain;base64,AA=="'), true);
    assert.equal(flagged('#EXT-X-KEY:METHOD=AES-128,URI="k",KEYFORMAT="urn:uuid:edef8ba9-79d6-4ace-a3c8-27dcd51d21ed"'), true);
    assert.equal(flagged('#EXT-X-SESSION-KEY:METHOD=SAMPLE-AES,URI="skd://k"'), true);
  });
});
