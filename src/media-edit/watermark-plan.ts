/** #683 Watermark: the user's own words, or their logo, on a new copy of a library video (library/WatermarkPlan.kt draws them). Pure. */

import type { EditRequest, LibraryItem } from '@modules/vidorax-media/src/VidoraMedia.types';

import { isAudioOnlySource, trackPlan } from './edit-plan';

export const WATERMARK_PLACES = ['topLeft', 'topRight', 'center', 'bottomLeft', 'bottomRight'] as const;
export const WATERMARK_SIZES = ['small', 'medium', 'large'] as const;
/** Letters; the native side refuses more. */
export const WATERMARK_MAX_TEXT = 60;

/** `image` (a picture of the phone) stands in place of the words. */
export type WatermarkChoice = { text: string; image: string | null; place: (typeof WATERMARK_PLACES)[number]; size: (typeof WATERMARK_SIZES)[number] };

type Source = Pick<LibraryItem, 'id' | 'mimeType' | 'container' | 'videoCodec' | 'audioCodec' | 'hasAudio' | 'durationMs' | 'width' | 'height'>;

export type WatermarkAvailability = 'ok' | 'audio-source' | 'no-duration' | 'no-text';

export const cleanWatermark = (text: string): string => Array.from(text.replace(/\s+/g, ' ').trim()).slice(0, WATERMARK_MAX_TEXT).join('');

export function watermarkAvailability(source: Source, choice: WatermarkChoice): WatermarkAvailability {
  if (isAudioOnlySource(source)) return 'audio-source';
  if (!source.durationMs) return 'no-duration';
  return choice.image || cleanWatermark(choice.text) ? 'ok' : 'no-text';
}

/** The picture is encoded again (twice the file at most, as the native check has it). */
export const watermarkEstimateBytes = (source: Pick<LibraryItem, 'sizeBytes'>): number => Math.max(0, source.sizeBytes) * 2;

export function watermarkRequest(source: Source, choice: WatermarkChoice, title: string): EditRequest {
  return {
    sourceId: source.id,
    kind: 'watermark',
    startMs: null,
    endMs: null,
    keyframeStart: false,
    video: 'h264',
    audio: trackPlan('mp4', source).audio,
    title,
    watermarkText: choice.image ? null : cleanWatermark(choice.text),
    watermarkImage: choice.image,
    watermarkPlace: choice.place,
    watermarkSize: choice.size,
  };
}
