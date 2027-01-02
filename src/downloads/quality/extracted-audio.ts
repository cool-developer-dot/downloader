import type { DownloadQualityOption } from './types';

/**
 * "Audio only" for a video whose sound is not offered as a file of its own: the engine downloads the sound (the
 * separate audio track where the video has one, else the video itself) and saves only the audio, as an M4A. Pure.
 */

/** Sites lower the sound with the picture: below this the sound can be a poorer one, above it only costs data. */
const ENOUGH_PICTURE = 480;

/** The quality the download is listed with; its file type is shown beside it there and on the sheet's row. */
export const EXTRACTED_AUDIO_LABEL = 'Audio';

/** "720p" is the short side, whichever way the video stands. */
function shortSide(option: DownloadQualityOption): number | null {
  const sides = [option.width, option.height].filter((side): side is number => typeof side === 'number' && side > 0);
  return sides.length > 0 ? Math.min(...sides) : null;
}

/** The quality whose sound is taken: one with its own audio file, else the smallest from 480p up, else the largest. */
export function audioSourceOption(options: readonly DownloadQualityOption[]): DownloadQualityOption | null {
  const withSound = options.filter(
    (option) =>
      option.downloadable && !option.isAudioOnly && !option.isLive && (option.hasAudio !== false || Boolean(option.audioSourceUrl)),
  );
  const split = withSound.find((option) => option.audioSourceUrl);
  if (split) {
    return split;
  }
  const sized = withSound
    .map((option) => ({ option, side: shortSide(option) }))
    .filter((entry): entry is { option: DownloadQualityOption; side: number } => entry.side != null)
    .sort((a, b) => a.side - b.side);
  return (sized.find((entry) => entry.side >= ENOUGH_PICTURE) ?? sized[sized.length - 1])?.option ?? withSound[0] ?? null;
}

/** The options with an "Audio only" one at the end, unless the offer already has audio of its own or has no sound. */
export function withExtractedAudio(options: DownloadQualityOption[]): DownloadQualityOption[] {
  if (options.some((option) => option.isAudioOnly)) {
    return options;
  }
  const source = audioSourceOption(options);
  if (!source) {
    return options;
  }
  return [
    ...options,
    {
      ...source,
      id: `audio-of-${source.id}`,
      label: EXTRACTED_AUDIO_LABEL,
      isAudioOnly: true,
      extractAudio: true,
      // The video's numbers say nothing about the audio file's.
      bitrate: null,
      averageBitrate: null,
      videoBitrate: null,
      fileSize: null,
      estimatedFileSize: null,
      notPlayableHere: false,
    },
  ];
}
