import { useCallback, useEffect, useRef, useState } from 'react';

import { registrableDomain } from '@/browser/address-bar/domain';
import {
  completionOnSelection,
  inlineCompletion,
  rankAutocompleteHosts,
  type RankedHost,
} from '@/browser/address-bar/inline-autocomplete';
import { suggestionService } from '@/browser/suggestions';
import { useSettingsStore } from '@/store/settings';

/**
 * B4 #24 — the address is finished while it is typed, in every field that takes one: the address bar and the Search
 * screen (the start page opens that one, and it had none). `text` is what the user typed; the field shows
 * `inputValue` with `inputSelection` (the added part selected, so typing on replaces it and Backspace removes it).
 */
export function useInlineAutocomplete({
  active,
  text,
  setText,
}: {
  active: boolean;
  text: string;
  setText: (text: string) => void;
}) {
  const [completion, setCompletion] = useState<string | null>(null);
  const hostsRef = useRef<readonly RankedHost[]>([]);
  /** With the caret moved into the text nothing is completed (never in the middle). */
  const caretAtEndRef = useRef(true);
  const enabled = useSettingsStore((state) => state.searchSuggestions !== false && state.urlAutocomplete !== false);

  // The user's own sites: loaded once per editing session from the local index.
  useEffect(() => {
    if (!active || !enabled) {
      hostsRef.current = [];
      return undefined;
    }
    let cancelled = false;
    void suggestionService
      .getAutocompleteSources()
      .then((sources) => {
        if (!cancelled) hostsRef.current = rankAutocompleteHosts(sources, registrableDomain);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [active, enabled]);

  const onChangeText = useCallback(
    (next: string) => {
      // Deleting (Backspace removes the selected completion first) never completes; typing forward does.
      const shownBefore = completion ?? text;
      const deleting = next.length < shownBefore.length && (completion == null || next.length <= text.length);
      setText(next);
      setCompletion(
        deleting || !enabled ? null : inlineCompletion(next, hostsRef.current, { caretAtEnd: caretAtEndRef.current }),
      );
    },
    [completion, enabled, setText, text],
  );

  /** The caret moved: the end of a completion or Select all accepts it; into what was typed stops it. */
  const onSelectionChange = useCallback(
    (selection: { start: number; end: number }) => {
      if (completion == null) {
        caretAtEndRef.current = selection.end >= text.length;
        return;
      }
      const move = completionOnSelection(text, completion, selection);
      if (move === 'accept') {
        setText(completion);
        setCompletion(null);
      } else if (move === 'drop') {
        setCompletion(null);
        caretAtEndRef.current = false;
      }
    },
    [completion, setText, text],
  );

  /** Another text was put in the field, or editing ended. */
  const reset = useCallback(() => {
    setCompletion(null);
    caretAtEndRef.current = true;
  }, []);

  return {
    /** Typed + the completed part; null when nothing is completed. Enter opens it. */
    completion,
    inputValue: completion ?? text,
    inputSelection: completion != null ? { start: text.length, end: completion.length } : undefined,
    onChangeText,
    onSelectionChange,
    reset,
  };
}
