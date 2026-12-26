/** Which archives VidoraX opens itself. Pure. */
import { extensionOf } from '../local/local-files-model';

export type ArchiveKind = 'zip' | 'tar' | 'gz' | 'other';

/** What VidoraX opens itself: ZIP (and the files that are ZIPs inside), TAR, GZ and TGZ. RAR and 7z are `other`. */
export function archiveKindOf(name: string): ArchiveKind {
  const extension = extensionOf(name);
  if (['zip', 'zipx', 'cbz', 'epub', 'apk', 'apks', 'xapk', 'apkm', 'docx', 'xlsx', 'pptx', 'odt', 'ods', 'odp', 'jar'].includes(extension)) return 'zip';
  if (extension === 'tar' || extension === 'cbt') return 'tar';
  if (extension === 'gz' || extension === 'tgz') return 'gz';
  return 'other';
}
