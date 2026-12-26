import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef } from 'react';

import { keyCapture } from '@/browser/services/key-capture.service';
import { FILES_COMBOS, filesKeyAction, type FilesKeyAction } from '@/files/ui/files-keys';

const OWNER = 'files';

/** #963: the File Manager's keyboard shortcuts while this list is in front. */
export function useFilesKeys(actions: Record<FilesKeyAction, () => void>): void {
  const latest = useRef(actions);
  useEffect(() => {
    latest.current = actions;
  });
  useFocusEffect(
    useCallback(() => {
      keyCapture.setCombos(OWNER, FILES_COMBOS);
      const stop = keyCapture.subscribe((event) => {
        const action = filesKeyAction(event.key);
        if (action) latest.current[action]();
      }, OWNER);
      return () => {
        stop();
        keyCapture.setCombos(OWNER, []);
      };
    }, []),
  );
}
