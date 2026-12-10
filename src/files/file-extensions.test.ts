import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { fileTypeOf as engineFileTypeOf } from '@/files/engine/file-types';
import { fileTypeOf as uiFileTypeOf } from '@/files/ui/file-types';
import { openTargetOf } from '@/screens/files/utils/open-target';

import { kindOfExtension, knownExtensions, playsInApp } from './file-extensions';

/** One name per row of the client's formats guide, by the tile it belongs on (parts 1–5). */
const GUIDE: Record<string, readonly string[]> = {
  video: [
    'mp4', 'webm', 'mkv', 'mov', 'qt', 'm4v', 'avi', 'wmv', 'asf', 'flv', 'f4v', '3gp', '3g2', 'mpg', 'mpeg', 'm2v', 'ts',
    'mts', 'm2ts', 'vob', 'ogv', 'ogm', 'mxf', 'rm', 'rmvb', 'dv', 'dif', 'divx', 'mod', 'tod', 'swf', 'm3u8', 'mpd',
    'ism', 'isml', 'r3d', 'braw', 'ari', 'h264', 'h265', 'hevc', 'ivf', 'y4m',
  ],
  image: [
    'jpg', 'jpeg', 'jfif', 'png', 'webp', 'avif', 'heic', 'heif', 'jxl', 'jp2', 'j2k', 'jpx', 'jxr', 'wdp', 'bmp', 'tif',
    'tiff', 'tga', 'pcx', 'pbm', 'pgm', 'ppm', 'pnm', 'dds', 'exr', 'hdr', 'gif', 'apng', 'mng', 'ico', 'cur', 'icns',
    'svg', 'svgz', 'eps', 'ai', 'emf', 'wmf', 'psd', 'psb', 'xcf', 'kra', 'ora', 'cr2', 'cr3', 'nef', 'arw', 'dng',
    'raf', 'orf', 'rw2',
  ],
  audio: [
    'mp3', 'aac', 'm4a', 'ogg', 'oga', 'opus', 'weba', 'm4b', 'wav', 'wave', 'flac', 'alac', 'aiff', 'aif', 'aifc', 'ape',
    'wv', 'tta', 'dsf', 'dff', 'wma', 'amr', 'awb', 'ac3', 'eac3', 'dts', 'mid', 'midi', 'kar', 'mka', 'mpc', 'spx',
    'caf', 'au', 'snd', 'ra', 'ram', 'xm', 'it', 's3m', 'm3u', 'pls', 'xspf',
  ],
  doc: [
    'pdf', 'xps', 'oxps', 'ps', 'djvu', 'djv', 'docx', 'dotx', 'doc', 'dot', 'docm', 'dotm', 'rtf', 'odt', 'ott', 'pages',
    'wps', 'txt', 'log', 'md', 'markdown', 'tex', 'latex', 'bib', 'xlsx', 'xltx', 'xls', 'xlt', 'xlsm', 'xlsb', 'xltm',
    'ods', 'ots', 'numbers', 'csv', 'tsv', 'tab', 'pptx', 'ppsx', 'potx', 'ppt', 'pps', 'pot', 'pptm', 'ppsm', 'potm',
    'odp', 'otp', 'key', 'html', 'htm', 'xhtml', 'mht', 'mhtml', 'vsd', 'vsdx', 'mpp', 'pub', 'one', 'onetoc2', 'odg',
    'epub', 'mobi', 'prc', 'fb2', 'cbz', 'cbr', 'cb7', 'cbt', 'lit', 'pdb', 'ibooks', 'lrc',
    'json', 'jsonl', 'ndjson', 'xml', 'xsd', 'xsl', 'yaml', 'yml', 'toml', 'ini', 'cfg', 'conf', 'env', 'sql', 'rss',
    'atom', 'opml', 'js', 'mjs', 'jsx', 'tsx', 'css', 'scss', 'sass', 'less', 'c', 'cpp', 'h', 'java', 'cs', 'go', 'rs',
    'php', 'swift', 'kt', 'ipynb', 'srt', 'vtt', 'ass', 'ssa', 'sub', 'smi', 'ttml', 'dfxp', 'sbv', 'idx', 'sup', 'scc',
    'eml', 'msg', 'mbox', 'emlx', 'ics', 'ical', 'vcf', 'vcard', 'geojson', 'kml', 'gpx',
  ],
  archive: [
    'zip', 'zipx', 'rar', '7z', 'tar', 'gz', 'tgz', 'bz2', 'tbz2', 'xz', 'lzma', 'txz', 'zst', 'zstd', 'br', 'cab', 'lzh',
    'lha', 'arj', 'z', 'sit', 'sitx', '001', 'z01', 'iso', 'dmg', 'img', 'cue', 'vhd', 'vhdx', 'vmdk', 'qcow2', 'ova',
    'ovf',
  ],
  apk: ['apk', 'xapk', 'aab'],
  // Part 5.3–5.6 and 5.9: listed under "Other files".
  other: [
    'exe', 'msi', 'msix', 'appx', 'dll', 'sys', 'ocx', 'cpl', 'bat', 'cmd', 'ps1', 'vbs', 'wsf', 'lnk', 'scr', 'pif',
    'com', 'ipa', 'pkg', 'mpkg', 'deb', 'rpm', 'appimage', 'flatpakref', 'snap', 'sh', 'bash', 'run', 'crx', 'xpi',
    'vsix', 'py', 'pl', 'rb', 'jar', 'war', 'class', 'wasm', 'fw', 'rom', 'hex', 'uf2', 'ttf', 'ttc', 'otf', 'otc',
    'woff', 'woff2', 'eot', 'pfb', 'pfm', 'pfa', 'afm', 'bdf', 'pcf', 'fon', 'fnt', 'sqlite', 'sqlite3', 'db', 'mdb',
    'accdb', 'parquet', 'avro', 'orc', 'h5', 'hdf5', 'nc', 'npy', 'npz', 'pkl', 'rdata', 'rds', 'webmanifest', 'map',
    'stl', 'obj', 'mtl', 'gltf', 'glb', 'fbx', 'dae', '3mf', 'ply', 'usd', 'usda', 'usdz', 'blend', 'ma', 'mb', 'max',
    'c4d', 'step', 'stp', 'iges', 'igs', 'dwg', 'dxf', 'skp', 'fig', 'sketch', 'xd', 'indd', 'cdr', 'afdesign',
    'afphoto', 'lottie', 'riv', 'pst', 'ost', 'crt', 'cer', 'pem', 'der', 'pfx', 'p12', 'asc', 'gpg', 'pgp',
    'sig', 'reg', 'inf', 'theme', 'kmz', 'shp', 'shx', 'dbf', 'mbtiles', 'pmtiles', 'dcm', 'nii', 'mol', 'sdf', 'cif',
    'torrent', 'metalink', 'meta4', 'url', 'webloc', 'desktop', 'pak', 'wad', 'sav', 'bin',
  ],
};

describe('formats guide: every format is filed under its tile', () => {
  for (const [kind, extensions] of Object.entries(GUIDE)) {
    test(kind, () => {
      for (const extension of extensions) {
        const name = `sample.${extension}`;
        // A generic server type: the name decides, the same way in both classifiers.
        assert.equal(uiFileTypeOf({ mimeType: 'application/octet-stream', fileName: name }), kind, name);
        assert.equal(engineFileTypeOf('application/octet-stream', name), kind, name);
      }
    });
  }

  test('the table has no extension in two tiles and nothing the guide does not file', () => {
    const extensions = knownExtensions();
    assert.equal(new Set(extensions).size, extensions.length);
    for (const extension of GUIDE.other!) {
      assert.equal(kindOfExtension(extension), null, extension);
    }
  });

  test('split archive parts are archives', () => {
    for (const part of ['001', '002', 'z01', 'z12', 'r00']) {
      assert.equal(kindOfExtension(part), 'archive', part);
    }
  });
});

describe('formats guide: what opens in the Player and what opens with another app', () => {
  test('the everyday formats play in VidoraX', () => {
    for (const name of ['a.mp4', 'a.mkv', 'a.webm', 'a.mov', 'a.avi', 'a.3gp', 'a.ts', 'a.mp3', 'a.m4a', 'a.flac', 'a.ogg', 'a.opus', 'a.wav', 'a.amr', 'a.ac3']) {
      const type = uiFileTypeOf({ mimeType: null, fileName: name });
      assert.equal(openTargetOf({ fileType: type, mimeType: null, fileName: name }), 'player', name);
    }
  });

  test('formats no phone can play in VidoraX open with another app', () => {
    for (const name of ['a.wmv', 'a.asf', 'a.wma', 'a.rm', 'a.rmvb', 'a.ra', 'a.mxf', 'a.dv', 'a.ape', 'a.wv', 'a.dsf', 'a.mid', 'a.aiff', 'a.m3u', 'a.pls', 'a.swf', 'a.h264']) {
      const type = uiFileTypeOf({ mimeType: null, fileName: name });
      assert.ok(type === 'video' || type === 'audio', name);
      assert.equal(openTargetOf({ fileType: type, mimeType: null, fileName: name }), 'open-with', name);
      assert.equal(playsInApp(name.slice(2)), false, name);
    }
  });
});
