/** #963 Keyboard shortcuts of the File Manager, for a keyboard joined to the phone: taken only while a Files list is in front. Pure. */

export type FilesKeyAction = 'search' | 'newFolder' | 'newFile' | 'selectAll' | 'paste' | 'home' | 'storage' | 'bin';

export const FILES_SHORTCUTS: readonly { action: FilesKeyAction; combo: string; keys: string }[] = [
  { action: 'search', combo: 'ctrl+f', keys: 'Ctrl+F' },
  { action: 'newFolder', combo: 'ctrl+shift+n', keys: 'Ctrl+Shift+N' },
  { action: 'newFile', combo: 'ctrl+n', keys: 'Ctrl+N' },
  { action: 'selectAll', combo: 'ctrl+a', keys: 'Ctrl+A' },
  { action: 'paste', combo: 'ctrl+v', keys: 'Ctrl+V' },
  { action: 'home', combo: 'ctrl+h', keys: 'Ctrl+H' },
  { action: 'storage', combo: 'ctrl+s', keys: 'Ctrl+S' },
  { action: 'bin', combo: 'ctrl+b', keys: 'Ctrl+B' },
];
export const FILES_COMBOS: readonly string[] = FILES_SHORTCUTS.map((shortcut) => shortcut.combo);

export const filesKeyAction = (key: string): FilesKeyAction | null => FILES_SHORTCUTS.find((shortcut) => shortcut.combo === key.toLowerCase())?.action ?? null;
