/** #461 for a file VidoraX itself reads (made in VidoraX, or in Android's Downloads): does its name fit what is in it? Pure. */
import type { ContentKind, FileSafetyCheck } from '@modules/vidorax-media/src/VidoraMedia.types';

const ARCHIVES: ReadonlySet<ContentKind> = new Set(['zip', 'rar', '7z']);
const PROGRAM_NAMES = new Set(['apk', 'apks', 'apkm', 'xapk', 'jar', 'dex', 'exe', 'msi', 'dll', 'com', 'scr', 'bat', 'cmd', 'ps1', 'vbs', 'sh', 'js', 'py', 'pl', 'bin', 'run', 'so']);
const MEDIA_NAMES = new Set(['mp4', 'mkv', 'webm', 'mov', 'avi', '3gp', 'mp3', 'm4a', 'aac', 'wav', 'ogg', 'flac', 'jpg', 'jpeg', 'png', 'gif', 'webp', 'pdf', 'txt']);

export function nameCheck(name: string, detected: ContentKind | null): FileSafetyCheck {
  const parts = name.toLowerCase().split('.');
  const extension = parts.length > 1 ? parts[parts.length - 1]! : '';
  const before = parts.length > 2 ? parts[parts.length - 2]! : '';
  if (PROGRAM_NAMES.has(extension) && MEDIA_NAMES.has(before)) return { risky: true, reason: 'double_extension', detected };
  if (!detected) return { risky: false, reason: null, detected };
  if (ARCHIVES.has(detected)) return MEDIA_NAMES.has(extension) ? { risky: true, reason: 'disguised', detected } : { risky: false, reason: null, detected };
  return { risky: true, reason: PROGRAM_NAMES.has(extension) ? 'program' : 'disguised', detected };
}
