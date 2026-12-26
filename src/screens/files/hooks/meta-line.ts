import { filesExtras } from '@/files/ui/files-extras';

import { fileMetaLine } from '../utils/file-rows';

/** "size · date" in the date format the user chose (#775), for the lists that have no columns of their own. */
export const metaLineOf = (file: Parameters<typeof fileMetaLine>[0], locale: string): string => fileMetaLine(file, locale, { dateFormat: filesExtras().dateFormat });
