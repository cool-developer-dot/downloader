import { memo, useEffect, useMemo, useState } from 'react';
import { FlatList, Modal, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { DsButton, DsButtonRow, DsText, ds } from '@/design';
import { guideKey } from '@/guide';
import { useTheme } from '@/hooks/use-theme';
import { useKeyboardHeight } from '@/hooks/use-keyboard-height';
import { useTranslation } from '@/localization';
import { getV2Engine } from '@/downloads/v2/engine-port';
import { formatPlaybackTime } from '@/player/format-time';
import type { SubtitleCue } from '@/player/subtitles/cues';
import { parseSubtitles, writeSrt } from '@/player/subtitles/parse-subtitles';
import { listSidecarFiles, readSubtitleBytes, saveEditedSubtitle } from '@/player/subtitles/subtitle-files';
import { matchSidecarSubtitles } from '@/player/subtitles/sidecar';
import { decodeSubtitleBytes } from '@/player/subtitles/subtitle-encoding';
import { getVideoSubtitleRecord, updateVideoSubtitleRecord } from '@/player/subtitles/subtitle-preference';
import { addSubtitleFile, type SubtitleFileRef } from '@/player/subtitles/subtitle-record';
import { announcePlayer } from '@/screens/player/page/use-player-not-yet';

/** The subtitle file the video shows: the chosen one, else the first loaded, else one lying next to the video. */
async function subtitleFileOf(mediaId: string): Promise<SubtitleFileRef | null> {
  const record = getVideoSubtitleRecord(mediaId);
  const { primary } = record;
  const chosen = primary?.kind === 'file' ? record.files.find((file) => file.id === primary.fileId) : null;
  if (chosen ?? record.files[0]) return chosen ?? record.files[0]!;
  const item = await getV2Engine()?.getLibraryItem(mediaId);
  const listing = listSidecarFiles(item?.fileUri);
  if (!listing) return null;
  const match = matchSidecarSubtitles(listing.videoName, listing.files.map((file) => file.name))[0];
  const file = match && listing.files.find((entry) => entry.name === match.name);
  return file ? { id: `detected:${match.name}`, name: match.name, uri: file.uri, format: match.format, language: match.language, encoding: 'auto', origin: 'detected' } : null;
}

type State = { phase: 'loading' } | { phase: 'none' } | { phase: 'ready'; file: SubtitleFileRef };

/**
 * #604 Subtitle Editor: every line of the video's subtitle file with its time, to correct the words. Saving keeps a new
 * copy and shows that one with the video; the file it came from stays as it was. (Timing is "Subtitle Sync".)
 */
export const SubtitleEditorSheet = memo(function SubtitleEditorSheet({ mediaId, onClose }: { mediaId: string; onClose: () => void }) {
  const { t, rtl } = useTranslation();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboardHeight();
  const [state, setState] = useState<State>({ phase: 'loading' });
  const [cues, setCues] = useState<SubtitleCue[]>([]);
  const [edits, setEdits] = useState<Record<number, string>>({});

  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const file = await subtitleFileOf(mediaId);
        const read = file ? parseSubtitles(decodeSubtitleBytes(await readSubtitleBytes(file.uri), file.encoding).text, file.format).cues : [];
        if (!live) return;
        setCues(read);
        setState(file && read.length > 0 ? { phase: 'ready', file } : { phase: 'none' });
      } catch {
        if (live) setState({ phase: 'none' });
      }
    })();
    return () => {
      live = false;
    };
  }, [mediaId]);

  const changed = useMemo(() => Object.entries(edits).some(([i, text]) => cues[Number(i)]?.text !== text), [cues, edits]);
  const save = () => {
    if (state.phase !== 'ready') return;
    try {
      const file = saveEditedSubtitle(state.file, writeSrt(cues.map((cue, i) => ({ ...cue, text: edits[i] ?? cue.text }))));
      const added = addSubtitleFile(getVideoSubtitleRecord(mediaId), file);
      updateVideoSubtitleRecord(mediaId, () => ({ ...added.record, primary: { kind: 'file', fileId: file.id } }), added.dropped);
      announcePlayer(t('playerGuide.subtitleSaved'));
      onClose();
    } catch {
      announcePlayer(t('playerGuide.subtitleSaveFailed'));
    }
  };

  return (
    <Modal visible animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <View
        style={{ flex: 1, backgroundColor: colors.background, paddingTop: insets.top + 12, paddingBottom: keyboard > 0 ? keyboard : insets.bottom + 12 }}
        testID="subtitle-editor">
        <View style={{ paddingHorizontal: ds.space.screenX, gap: 4, paddingBottom: 10 }}>
          <DsText variant="title" accessibilityRole="header">
            {t(guideKey('f604'))}
          </DsText>
          <DsText variant="rowSub">
            {state.phase === 'ready' ? state.file.name : t(state.phase === 'loading' ? 'common.loading' : 'playerGuide.subtitleNone')}
          </DsText>
        </View>
        <FlatList
          data={cues}
          keyExtractor={(_, i) => String(i)}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingHorizontal: ds.space.screenX, gap: 8, paddingBottom: 12 }}
          renderItem={({ item, index }) => (
            <View style={[styles.cue, { flexDirection: rtl.rowDirection, backgroundColor: colors.card, borderColor: colors.border }]}>
              <DsText variant="rowSub" style={styles.time}>
                {formatPlaybackTime(item.startMs / 1000)}
              </DsText>
              <TextInput
                value={edits[index] ?? item.text}
                onChangeText={(text) => setEdits((all) => ({ ...all, [index]: text }))}
                multiline
                accessibilityLabel={formatPlaybackTime(item.startMs / 1000)}
                style={[styles.text, { color: colors.textPrimary }]}
                testID={`subtitle-editor-${index}`}
              />
            </View>
          )}
        />
        <View style={{ paddingHorizontal: ds.space.screenX, paddingTop: 8 }}>
          <DsButtonRow>
            <DsButton label={t('common.cancel')} variant="secondary" flex onPress={onClose} testID="subtitle-editor-cancel" />
            <DsButton label={t('common.save')} flex disabled={!changed} onPress={save} testID="subtitle-editor-save" />
          </DsButtonRow>
        </View>
      </View>
    </Modal>
  );
});

const styles = StyleSheet.create({
  cue: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 6, gap: 10, alignItems: 'flex-start' },
  time: { paddingTop: 10, minWidth: 44 },
  text: { flex: 1, fontSize: 15, lineHeight: 21, minHeight: 40, paddingVertical: 8 },
});
