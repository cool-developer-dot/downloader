import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { ScrollView, StyleSheet, TextInput, View } from 'react-native';

import { SheetFrame } from '@/browser/startup/components/SheetFrame';
import { DsButton, DsButtonRow, DsText } from '@/design';
import { guideKey } from '@/guide';
import { useTheme } from '@/hooks/use-theme';
import { useTranslation } from '@/localization';
import { currentLyric, parseLrc, plainLyrics } from '@/player/extras/lyrics';
import { useFileTags } from '@/player/extras/media-file-tags';
import { savedLyrics } from '@/player/extras/media-text-store';
import { usePlayerSessionHostStore } from '@/player/session-host/player-session-store';
import { announcePlayer } from '@/screens/player/page/use-player-not-yet';
import { importTextFile } from '@/utils/text-file-export';

const LINE_HEIGHT = 34;
const VIEW_HEIGHT = 300;
/** Android has no type of its own for .lrc, so every file may be picked; what isn't lyrics is just shown as text. */
const LRC_TYPES = ['*/*'];

/** Seconds into `mediaId` when that is what plays; null otherwise. */
function usePositionOf(mediaId: string): number | null {
  return usePlayerSessionHostStore(({ live }) => (live?.requestedMediaId === mediaId ? Math.floor(live.session.positionSeconds * 4) / 4 : null));
}

/**
 * #639 Lyrics Display and #640 Synced Lyrics: the user's own lyrics for the song, else those inside its file. Lyrics
 * with times (.lrc) follow the song while it plays. Nothing is looked up online. Rendered only while open.
 */
export const LyricsSheet = memo(function LyricsSheet({ mediaId, synced, onClose }: { mediaId: string; synced: boolean; onClose: () => void }) {
  const { t, rtl } = useTranslation();
  const { colors } = useTheme();
  const saved = savedLyrics.useText(mediaId);
  const tags = useFileTags(mediaId);
  const text = saved || tags?.lyrics || '';
  const [draft, setDraft] = useState<string | null>(null);
  const position = usePositionOf(mediaId);
  const lines = useMemo(() => parseLrc(text), [text]);
  const current = lines && position != null ? currentLyric(lines, position) : -1;
  const scroll = useRef<ScrollView>(null);
  useEffect(() => {
    if (current >= 0) scroll.current?.scrollTo({ y: Math.max(0, current * LINE_HEIGHT - VIEW_HEIGHT / 2), animated: true });
  }, [current]);

  const load = async () => {
    const picked = await importTextFile(LRC_TYPES);
    if (picked.status === 'picked') savedLyrics.set(mediaId, picked.text);
    else if (picked.status !== 'cancelled') announcePlayer(t('playerGuide.fileFailed'));
  };

  const editing = draft != null;
  return (
    <SheetFrame
      visible
      title={t(guideKey(synced ? 'f640' : 'f639'))}
      onClose={onClose}
      testID="lyrics-sheet"
      footer={
        editing ? (
          <DsButtonRow>
            <DsButton label={t('common.cancel')} variant="secondary" flex onPress={() => setDraft(null)} testID="lyrics-cancel" />
            <DsButton
              label={t('common.save')}
              flex
              onPress={() => {
                savedLyrics.set(mediaId, draft);
                setDraft(null);
              }}
              testID="lyrics-save"
            />
          </DsButtonRow>
        ) : (
          <DsButtonRow>
            <DsButton label={t(text ? 'playerGuide.lyricsEdit' : 'playerGuide.lyricsAdd')} flex onPress={() => setDraft(text)} testID="lyrics-edit" />
            <DsButton label={t('playerGuide.lyricsLoad')} variant="secondary" flex onPress={() => void load()} testID="lyrics-load" />
          </DsButtonRow>
        )
      }>
      {editing ? (
        <TextInput
          value={draft}
          onChangeText={setDraft}
          multiline
          maxLength={savedLyrics.maxLength}
          textAlignVertical="top"
          accessibilityLabel={t(guideKey('f639'))}
          placeholder={t('playerGuide.lyricsHint')}
          placeholderTextColor={colors.textSecondary}
          style={[styles.input, { color: colors.textPrimary, borderColor: colors.border, textAlign: rtl.textAlign }]}
          testID="lyrics-input"
        />
      ) : !text ? (
        <DsText variant="body">{t('playerGuide.lyricsNone')}</DsText>
      ) : lines ? (
        <ScrollView ref={scroll} style={{ maxHeight: VIEW_HEIGHT }} nestedScrollEnabled>
          {lines.map((line, i) => (
            <View key={`${line.seconds}-${i}`} style={styles.line}>
              <DsText variant="body" numberOfLines={1} style={{ color: i === current ? colors.primary : colors.textPrimary, fontWeight: i === current ? '700' : '400' }}>
                {line.text || '♪'}
              </DsText>
            </View>
          ))}
        </ScrollView>
      ) : (
        <View style={{ gap: 10 }}>
          {synced ? <DsText variant="rowSub">{t('playerGuide.lyricsNoTimes')}</DsText> : null}
          <DsText variant="body" style={{ lineHeight: 24 }}>
            {plainLyrics(text)}
          </DsText>
        </View>
      )}
    </SheetFrame>
  );
});

const styles = StyleSheet.create({
  input: { minHeight: 200, maxHeight: 320, borderWidth: 1, borderRadius: 10, padding: 12, fontSize: 15, lineHeight: 22 },
  line: { height: LINE_HEIGHT, justifyContent: 'center' },
});
