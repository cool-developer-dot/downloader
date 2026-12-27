import assert from 'node:assert/strict';
import { test } from 'node:test';

import { parseCueSheet } from './cue-sheet.ts';
import { headphoneProfileOf, HEADPHONE_SOUNDS } from './headphone-profiles.ts';
import { filterChannels, parseIptvPlaylist } from './iptv.ts';
import { currentLyric, parseLrc, plainLyrics } from './lyrics.ts';
import { formatAlarmTime, normalizeMusicAlarm } from './music-alarm.ts';
import { groupMusic, type MusicTags } from './music-groups.ts';
import { requestPlayerOption, takePlayerOption } from './pending-option.ts';
import { bufferOptionsFor, DEFAULT_PLAYBACK_EXTRAS, fadeGain, normalizePlaybackExtras, pictureFilter } from './playback-extras.ts';
import { groupSeries } from './series.ts';
import { markQueueMove, movingBack, nextAfterBroken } from './skip-broken.ts';

test('#732: episodes of a show stand together in order, a single one stays in the list', () => {
  const names = ['Dark S02E01.mkv', 'Holiday.mp4', 'Dark S01E10.mkv', 'Dark S01E02.mkv', 'Lost S01E01.mkv'];
  const { series, rest } = groupSeries(names, (name) => name);
  assert.deepEqual(series.map((group) => group.show), ['Dark']);
  assert.deepEqual(series[0]!.items, ['Dark S01E02.mkv', 'Dark S01E10.mkv', 'Dark S02E01.mkv']);
  assert.deepEqual(rest, ['Holiday.mp4', 'Lost S01E01.mkv']);
});

test('#649: a CUE sheet gives each track its start', () => {
  const tracks = parseCueSheet(
    '\uFEFFPERFORMER "Band"\r\nTITLE "Album"\r\nFILE "a.flac" WAVE\r\n  TRACK 01 AUDIO\r\n    TITLE "One"\r\n    INDEX 01 00:00:00\r\n  TRACK 02 AUDIO\r\n    PERFORMER "Guest"\r\n    INDEX 00 03:58:00\r\n    INDEX 01 04:00:15\r\n  TRACK 03 AUDIO\r\n    TITLE "No start"\r\n',
  );
  assert.deepEqual(tracks, [
    { title: 'One', performer: null, startSeconds: 0 },
    { title: 'Track 2', performer: 'Guest', startSeconds: 240.2 },
  ]);
});

test('#640: synced lyrics follow the song, also with several times on a line and an offset', () => {
  const lines = parseLrc('[ar:X]\n[offset:+500]\n[00:10.50][00:20.50]Again\n[00:15.5]Mid<00:16.00>dle\n')!;
  assert.deepEqual(lines, [
    { seconds: 10, text: 'Again' },
    { seconds: 15, text: 'Middle' },
    { seconds: 20, text: 'Again' },
  ]);
  assert.equal(currentLyric(lines, 3), -1);
  assert.equal(currentLyric(lines, 15), 1);
  assert.equal(currentLyric(lines, 99), 2);
  assert.equal(parseLrc('just words'), null);
  assert.equal(plainLyrics('[ar:X]\n[00:10.50]Hello\n\n[Chorus]\nLa'), 'Hello\n\n[Chorus]\nLa');
});

test('#674: an IPTV list gives its web channels, by group', () => {
  const channels = parseIptvPlaylist(
    '#EXTM3U\n#EXTINF:-1 tvg-id="a" group-title="News",Channel, One\nhttps://x.example/1.m3u8\n#EXTINF:-1,Two\n#EXTGRP:Sport\nhttp://x.example/2\nfile:///sdcard/3.mp4\nhttps://x.example/bare\n',
  );
  assert.deepEqual(channels.map((c) => [c.group, c.url]), [
    ['News', 'https://x.example/1.m3u8'],
    ['Sport', 'http://x.example/2'],
    [null, 'https://x.example/bare'],
  ]);
  assert.match(channels[0]!.name, /One$/);
  assert.deepEqual(filterChannels(channels, ' sport ').map((c) => c.name), ['Two']);
  assert.equal(filterChannels(channels, '').length, 3);
});

test('#623: songs are grouped whatever the case, the ones without a tag last', () => {
  const tags: Record<string, MusicTags> = {
    a: { artist: 'Zed', album: null, genre: null },
    b: { artist: 'abba', album: null, genre: null },
    c: { artist: 'ABBA ', album: null, genre: null },
  };
  const groups = groupMusic(['a', 'b', 'c', 'd'], (id) => tags[id], 'artist');
  assert.deepEqual(groups, [
    { name: 'abba', items: ['b', 'c'] },
    { name: 'Zed', items: ['a'] },
    { name: null, items: ['d'] },
  ]);
});

test('#717: a profile is recognised from its sound, a changed sound is none of them', () => {
  assert.equal(headphoneProfileOf(HEADPHONE_SOUNDS.earbuds), 'earbuds');
  assert.equal(headphoneProfileOf({ ...HEADPHONE_SOUNDS.off, gains: [5, 0, 0, 0, 0] }), 'off');
  assert.equal(headphoneProfileOf({ ...HEADPHONE_SOUNDS.earbuds, bassBoost: 31 }), null);
});

test('settings of the Player are read one by one, a broken one falls back alone', () => {
  assert.deepEqual(normalizePlaybackExtras(null), DEFAULT_PLAYBACK_EXTRAS);
  const read = normalizePlaybackExtras({ blueLight: 400, contrast: 'x', filter: 'warm', introSeconds: 61, fadeSeconds: 3, oneHand: 1 });
  assert.deepEqual([read.blueLight, read.contrast, read.filter, read.introSeconds, read.fadeSeconds, read.oneHand], [100, 100, 'warm', 85, 3, false]);
});

test('#559 / #571 / #669: fade, picture and buffer', () => {
  assert.equal(fadeGain(5, 100, 0), 1);
  assert.equal(fadeGain(0, 100, 5), 0.05);
  assert.equal(fadeGain(2.5, 100, 5), 0.5);
  assert.equal(fadeGain(50, 100, 5), 1);
  assert.equal(fadeGain(99, 100, 5), 0.2);
  assert.equal(fadeGain(7, 8, 5), 1, 'a clip shorter than both fades only rises');
  assert.equal(fadeGain(9, null, 5), 1);
  assert.equal(pictureFilter({ filter: 'none', contrast: 100, saturation: 100 }), undefined);
  assert.deepEqual(pictureFilter({ filter: 'mono', contrast: 120, saturation: 100 }), [{ grayscale: 1 }, { contrast: 1.2 }]);
  assert.equal(bufferOptionsFor('auto'), null);
});

test('#662: only a file the queue moved to is passed over, and only when it is broken', () => {
  const input = { error: 'CORRUPT_MEDIA', mediaId: 'b', ids: ['a', 'b', 'c'], skipCorrupt: true } as const;
  assert.equal(nextAfterBroken(input), null);
  markQueueMove('b');
  assert.equal(nextAfterBroken(input), 'c');
  assert.equal(nextAfterBroken({ ...input, skipCorrupt: false }), null);
  assert.equal(nextAfterBroken({ ...input, error: null }), null);
  markQueueMove('c');
  assert.equal(nextAfterBroken({ ...input, mediaId: 'c' }), null, 'the last one shows its error');
  // Previous goes on back, or it would bounce off the broken file for ever.
  markQueueMove('b', true);
  assert.equal(nextAfterBroken(input), 'a');
  markQueueMove('a', movingBack());
  assert.equal(nextAfterBroken({ ...input, mediaId: 'a' }), null, 'the first one shows its error');
});

test('a tool asked for outside the Player runs once, on its own video', () => {
  requestPlayerOption('a', 'sleep');
  assert.equal(takePlayerOption('b'), null);
  assert.equal(takePlayerOption(null), null);
  assert.equal(takePlayerOption('a'), 'sleep');
  assert.equal(takePlayerOption('a'), null);
});

test('the music alarm keeps only a real time and song', () => {
  assert.equal(formatAlarmTime({ hour: 6, minute: 5 }), '06:05');
  assert.deepEqual(normalizeMusicAlarm({ hour: 6, minute: 5, mediaId: 'a' }), { hour: 6, minute: 5, mediaId: 'a', title: '' });
  for (const wrong of [null, {}, { hour: 24, minute: 0, mediaId: 'a' }, { hour: 1.5, minute: 0, mediaId: 'a' }, { hour: 1, minute: 0, mediaId: '' }]) assert.equal(normalizeMusicAlarm(wrong), null);
});
