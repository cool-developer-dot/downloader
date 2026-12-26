/** #649 CUE Sheet: the tracks of a one-file album. Pure. */

export type CueTrack = { title: string; performer: string | null; startSeconds: number };

const unquote = (value: string) => value.trim().replace(/^"(.*)"$/, '$1').trim();

export function parseCueSheet(text: string): CueTrack[] {
  const tracks: { title: string | null; performer: string | null; startSeconds: number | null }[] = [];
  for (const raw of text.replace(/^\uFEFF/, '').split(/\r\n|\r|\n/)) {
    const line = raw.trim();
    const current = tracks[tracks.length - 1];
    if (/^TRACK\s+\d+/i.test(line)) {
      tracks.push({ title: null, performer: null, startSeconds: null });
    } else if (current && /^TITLE\s/i.test(line)) {
      current.title = unquote(line.slice(6));
    } else if (current && /^PERFORMER\s/i.test(line)) {
      current.performer = unquote(line.slice(10));
    } else if (current) {
      // Minutes, seconds and frames (75 a second). INDEX 01 is where the track starts; 00 is the gap before it.
      const index = /^INDEX\s+0*1\s+(\d+):(\d{1,2}):(\d{1,2})/i.exec(line);
      if (index) current.startSeconds = Number(index[1]) * 60 + Number(index[2]) + Number(index[3]) / 75;
    }
  }
  return tracks.flatMap((track, i) =>
    track.startSeconds == null ? [] : [{ title: track.title || `Track ${i + 1}`, performer: track.performer, startSeconds: track.startSeconds }],
  );
}
