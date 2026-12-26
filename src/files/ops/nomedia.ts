/** #972 .nomedia: an empty file that keeps the pictures and videos of a folder out of the phone's gallery. */
import { Directory } from 'expo-file-system';

const NAME = '.nomedia';

const marks = (folder: Directory) => folder.list().filter((entry) => !(entry instanceof Directory) && entry.name === NAME);

export const hasNoMedia = (treeUri: string): boolean => marks(new Directory(treeUri)).length > 0;

/** Adds the file, or takes it away. False when the phone gave it another name: the gallery would not see it. */
export function setNoMedia(treeUri: string, on: boolean): boolean {
  const folder = new Directory(treeUri);
  if (!on) {
    for (const mark of marks(folder)) mark.delete();
    return true;
  }
  if (marks(folder).length > 0) return true;
  const made = folder.createFile(NAME, 'application/octet-stream');
  if (made.name === NAME) return true;
  made.delete();
  return false;
}
