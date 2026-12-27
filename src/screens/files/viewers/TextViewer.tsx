import { memo, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, KeyboardAvoidingView, Text, TextInput, View } from 'react-native';

import { ds, DsButton, DsButtonRow, DsText } from '@/design';
import { createLocalFile, isLocalFileId, rewriteLocalFile } from '@/files/local/local-files';
import { fileOnPhone, readingFile } from '@/files/ops/bytes';
import { logOperation } from '@/files/ops/history';
import { listFolder } from '@/files/api';
import { fileLabel } from '@/files/ui/file-fields';
import type { FileEntry } from '@/files/ui/files-index';
import { filesExtras } from '@/files/ui/files-extras';
import { colourLine, type CodePiece } from '@/files/ui/viewers';
import { useTheme } from '@/hooks/use-theme';
import { useTranslation } from '@/localization';
import { decodeSubtitleBytes } from '@/player/subtitles/subtitle-encoding';

import { announce } from '../announce';

const SHOWN_BYTES = 1024 * 1024;
const EDIT_BYTES = 256 * 1024;

/** #868 Text editor and #869 Code viewer: the text by lines; Edit changes it, and Save keeps the old one as a version. */
export const TextViewer = memo(function TextViewer({ file, code, startEditing }: { file: FileEntry; code: boolean; startEditing: boolean }) {
  const theme = useTheme();
  const { t, rtl } = useTranslation();
  const [text, setText] = useState<string | null>(null);
  const [cut, setCut] = useState(false);
  const [failed, setFailed] = useState(false);
  const [draft, setDraft] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    void fileOnPhone(file)
      .then((found) => readingFile(found, (source) => ({ bytes: source.read(0, Math.min(source.size, SHOWN_BYTES)), size: source.size })))
      .then(({ bytes, size }) => {
        if (!live) return;
        const read = decodeSubtitleBytes(bytes).text;
        setText(read);
        setCut(size > SHOWN_BYTES);
        if (startEditing && size <= EDIT_BYTES && !filesExtras().readOnly) setDraft(read);
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [file, startEditing]);

  const lines = useMemo(() => (text ?? '').split(/\r\n|\r|\n/), [text]);
  const mono = { fontFamily: 'monospace', fontSize: 13, lineHeight: 19, color: theme.colors.textPrimary } as const;
  const tint: Record<CodePiece['kind'], string> = {
    plain: theme.colors.textPrimary,
    comment: theme.colors.textSecondary,
    string: theme.colors.success,
    number: theme.colors.warning,
    word: theme.colors.primary,
  };

  const save = async () => {
    if (draft == null) return;
    setBusy(true);
    try {
      if (isLocalFileId(file.id)) {
        await rewriteLocalFile(file.id, (contents) => contents.write(draft));
        announce(t('filesGuide.textSaved'));
      } else {
        // A downloaded file stays as it was downloaded; the changed text is a new file beside it.
        const taken = (await listFolder(file.folderId, { includeHidden: true })).files.map(fileLabel);
        const made = await createLocalFile({ name: fileLabel(file), folderId: file.folderId, taken, write: (contents) => contents.write(draft) });
        announce(t('filesGuide.textSavedAs', { name: made.name }));
      }
      logOperation('edit', fileLabel(file));
      setText(draft);
      setDraft(null);
    } catch {
      announce(t('filesGuide.saveFailed'));
    } finally {
      setBusy(false);
    }
  };

  if (failed) {
    return (
      <DsText variant="body" align="center" style={{ padding: 24 }}>
        {t('files.openFailed')}
      </DsText>
    );
  }
  if (text == null) return <ActivityIndicator style={{ marginTop: 40 }} color={theme.colors.primary} accessibilityLabel={t('common.loading')} />;

  if (draft != null) {
    return (
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1, padding: ds.space.screenX, gap: 10 }}>
        <TextInput
          value={draft}
          onChangeText={setDraft}
          multiline
          autoFocus
          autoCapitalize={code ? 'none' : 'sentences'}
          autoCorrect={!code}
          textAlignVertical="top"
          accessibilityLabel={fileLabel(file)}
          style={[code ? mono : { fontSize: 16, lineHeight: 24, color: theme.colors.textPrimary }, { flex: 1, borderWidth: 1, borderColor: theme.colors.cardBorder, borderRadius: ds.radius.tile, padding: 12, backgroundColor: theme.colors.card }]}
          testID="files-text-input"
        />
        <DsButtonRow>
          <DsButton flex variant="secondary" label={t('common.cancel')} onPress={() => setDraft(null)} disabled={busy} testID="files-text-cancel" />
          <DsButton flex label={t('common.save')} onPress={() => void save()} disabled={busy || draft === text} testID="files-text-save" />
        </DsButtonRow>
      </KeyboardAvoidingView>
    );
  }

  const canEdit = !cut && text.length <= EDIT_BYTES && !filesExtras().readOnly;
  return (
    <View style={{ flex: 1 }}>
      <FlatList
        data={lines}
        keyExtractor={(_, index) => String(index)}
        initialNumToRender={40}
        contentContainerStyle={{ padding: ds.space.screenX }}
        renderItem={({ item, index }) =>
          code ? (
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <Text style={[mono, { color: theme.colors.textDisabled, minWidth: 30, textAlign: 'right' }]}>{index + 1}</Text>
              <Text selectable style={[mono, { flex: 1 }]}>
                {colourLine(item).map((piece, at) => (
                  <Text key={at} style={{ color: tint[piece.kind] }}>
                    {piece.text}
                  </Text>
                ))}
              </Text>
            </View>
          ) : (
            <DsText variant="body" color="textPrimary" selectable style={{ textAlign: rtl.textAlign }}>
              {item || ' '}
            </DsText>
          )
        }
        ListFooterComponent={
          cut ? (
            <DsText variant="rowSub" style={{ paddingTop: 12 }}>
              {t('filesGuide.textCut')}
            </DsText>
          ) : null
        }
        testID="files-text-lines"
      />
      {canEdit ? (
        <View style={{ padding: ds.space.screenX }}>
          <DsButton label={t('filesGuide.edit')} icon="pencil" fullWidth onPress={() => setDraft(text)} testID="files-text-edit" />
        </View>
      ) : null}
    </View>
  );
});
