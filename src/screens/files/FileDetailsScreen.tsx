import * as Clipboard from 'expo-clipboard';
import { Image } from 'expo-image';
import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';

import { Pressable } from '@/components/base/Pressable';
import { TextField } from '@/components/inputs/TextField';
import { AppModal } from '@/components/modals/AppModal';
import { ds, DsButton, DsButtonRow, DsCard, DsHeader, DsIcon, DsScreen, DsText, DsThumb } from '@/design';
import { fileIntegrity, storedChecksum } from '@/downloads/v2/file-integrity';
import { getV2Engine } from '@/downloads/v2/engine-port';
import { isLocalFileId, localFile, restoreLocalVersion, useLocalFilesStore } from '@/files/local/local-files';
import { holdFiles, pasteInto, shareAnyFile, useFilesClipboard } from '@/files/ops/file-ops';
import { useFilesHistory } from '@/files/ops/history';
import { isActive, useFileJobs } from '@/files/ops/jobs';
import { rowSizeExactForms } from '@/files/ui/count-wordings';
import { CONFLICT_CHOICES, filesExtras, setFilesExtras, useFilesExtra, type ConflictChoice } from '@/files/ui/files-extras';
import { isLibraryFileId, isSystemDownloadId } from '@/files/ui/library-files';
import { GuideGroups, useGuideInfo, type GuideBindings } from '@/guide';
import { fileBytes, fileLabel } from '@/files/ui/file-fields';
import { fileTypeOf, folderPath, fullPathOf, type FileEntry } from '@/files/ui/files-source';
import { useItemNotesStore, useItemTagsStore } from '@/library/item-organize-store';
import { formatDuration } from '@/media-detection/utils/format';
import { intlLocaleForLanguage, translatePlural, useTranslation, type TranslationKey } from '@/localization';
import { fileChecksumPath, navigation, routePaths } from '@/navigation';
import { DownloadSafetySection } from '@/screens/downloads/components/DownloadSafetySection';
import { useDownloadDetailsScreen } from '@/screens/downloads/hooks/useDownloadDetailsScreen';
import { formatDownloadDate, formatDurableBitrate, formatSourceHost } from '@/screens/downloads/utils/download-format';

import { announce, announceOpen, announceShare, stoppedByReadOnly } from './announce';
import { askChoice, pickFiles } from './ask';
import { PlacesSheet, type Places } from './browse/PlacesSheet';
import { openJobsSheet } from './components/JobsHost';
import { RenameFileDialog } from './components/RenameFileDialog';
import { TagsDialog } from './components/TagsDialog';
import { appFacts, factPlaces, photoFacts, type Fact } from './details/file-facts';
import { listAllFiles } from './hooks/use-files-data';
import { useFilesSettingsAction } from './hooks/use-files-settings-action';
import { exactBytes, formatLine, pathLine, tagsOf, wholeBytes } from './utils/details-rows';
import { openFileEntry } from './open-file';
import { fileTypeIcon, formatFileBytes, formatFileDate } from './utils/file-rows';

/** What the native library knows about the file (codecs, picture size, length, its page). */
type MediaInfo = {
  videoCodec: string | null;
  audioCodec: string | null;
  width: number | null;
  height: number | null;
  durationMs: number | null;
  hasAudio: boolean;
  pageUrl: string | null;
  fileUri: string | null;
  thumbnailUri: string | null;
};

/**
 * Guide screen 56 "File details" on design 56 (`/files/details/[id]`): the preview card (#866 — a video's poster with ▶
 * that opens the Player, a picture, a music icon with the length, or the type's icon), Play / Share, then the guide's
 * Info, Actions, Copy progress and Notes & history. An APK keeps P8's malware warning and never gets an install
 * button. What a download knows comes from Download details' own hook (`useDownloadDetailsScreen`); a file made in
 * VidoraX, or one of Android's Downloads, shows what the Files list and the file itself say.
 */
export const FileDetailsScreen = memo(function FileDetailsScreen() {
  const { t, language } = useTranslation();
  const model = useDownloadDetailsScreen();
  const { item, downloadId: id } = model;
  const settingsAction = useFilesSettingsAction();
  const locale = intlLocaleForLanguage(language);
  const [media, setMedia] = useState<MediaInfo | null>(null);
  // undefined: not looked up yet; null: not in Files.
  const [entry, setEntry] = useState<FileEntry | null | undefined>(undefined);
  const [sheet, setSheet] = useState<Places | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [tagging, setTagging] = useState(false);
  const { info, sheet: infoSheet } = useGuideInfo();
  const numbering = useFilesExtra('numbering');
  const keepDates = useFilesExtra('keepDates');
  const conflict = useFilesExtra('conflict');
  const clipboard = useFilesClipboard((state) => state.clipboard);
  const jobs = useFileJobs((state) => state.jobs.filter(isActive).length);
  const opened = useFilesHistory((state) => (id ? state.opened[id] : undefined));
  const versions = useLocalFilesStore((state) => (id ? state.files[id]?.versions : undefined));
  const [folderNames, setFolderNames] = useState<string[]>([]);
  const [sha256, setSha256] = useState<string | null>(null);
  const [loads, setLoads] = useState(0);
  const [noteOpen, setNoteOpen] = useState(false);
  const [noteDraft, setNoteDraft] = useState('');
  const note = useItemNotesStore((s) => (id ? (s.notesById[id] ?? '') : ''));
  // One shared empty list for an untagged file (a new `[]` here would re-render without end).
  const tags = useItemTagsStore((s) => tagsOf(s.tagsById, id));

  // The native library's view of the file, its place in Files, and a stored checksum.
  useEffect(() => {
    if (!id) {
      return undefined;
    }
    let live = true;
    // Files made in VidoraX and Android's own downloads are not in the native library.
    void (isLibraryFileId(id) ? getV2Engine() : null)
      ?.getLibraryItem(id)
      .then((libraryItem) => {
        if (live && libraryItem) {
          setMedia({
            videoCodec: libraryItem.videoCodec,
            audioCodec: libraryItem.audioCodec,
            width: libraryItem.width,
            height: libraryItem.height,
            durationMs: libraryItem.durationMs,
            hasAudio: libraryItem.hasAudio,
            pageUrl: libraryItem.pageUrl,
            fileUri: libraryItem.fileUri,
            thumbnailUri: libraryItem.thumbnailUri,
          });
        }
      })
      .catch(() => undefined);
    void listAllFiles()
      .then(async (files) => {
        const found = files.find((file) => file.id === id) ?? null;
        const path = found?.folderId ? await folderPath(found.folderId) : [];
        if (live) {
          setEntry(found);
          setFolderNames(path.map((folder) => folder.name));
        }
      })
      .catch(() => live && setEntry(null));
    void storedChecksum(fileIntegrity(), id).then((state) => {
      if (live) setSha256(state?.sha256 ?? null);
    });
    return () => {
      live = false;
    };
  }, [id, loads]);
  const reload = useCallback(() => setLoads((count) => count + 1), []);

  const name = (entry ? fileLabel(entry) : '') || item?.fileName?.trim() || item?.title?.trim() || '';
  const type = fileTypeOf(item?.mimeType ?? entry?.mimeType ?? null, name);
  const audioOnly = type === 'audio';
  const sizeBytes = Number(item?.fileSize ?? 0) || (entry ? fileBytes(entry) : 0);
  const resolution =
    media?.width && media.height ? `${media.width}x${media.height}` : (item?.resolution ?? null);
  const format = formatLine({ mimeType: item?.mimeType ?? null, fileName: name, resolution, audioOnly });
  const durationSeconds = media?.durationMs != null ? media.durationMs / 1000 : null;
  const formatDetails = [
    media?.videoCodec && !audioOnly ? t('fileManager.formatVideoCodec', { codec: media.videoCodec }) : null,
    media?.audioCodec ? t('fileManager.formatAudioCodec', { codec: media.audioCodec }) : null,
    formatDurableBitrate(item?.bitrate) ? t('fileManager.formatBitrate', { bitrate: formatDurableBitrate(item?.bitrate) ?? '' }) : null,
    durationSeconds ? t('fileManager.formatDuration', { duration: formatDuration(durationSeconds) ?? '' }) : null,
  ].filter((line): line is string => Boolean(line));
  const downloaded = formatDownloadDate(item?.downloadedAt ?? entry?.downloadedAt ?? null);
  const created = formatDownloadDate(item?.createdAt ?? null);
  const source = item?.sourceUrl || media?.pageUrl || '';
  const playable = type === 'video' || type === 'audio';

  const play = useCallback(() => {
    if (!entry) return;
    void openFileEntry(entry, [entry.id]).then((result) => result !== 'opened' && result !== 'cancelled' && announceOpen(result, t));
  }, [entry, t]);
  const share = useCallback(async () => {
    if (entry) announceShare(await shareAnyFile(entry), t);
  }, [entry, t]);

  const preview = useMemo(() => {
    if (type === 'video') {
      return (
        <Pressable onPress={play} accessibilityRole="button" accessibilityLabel={t('fileManager.previewPlayA11y', { name })} testID="files-details-preview">
          <DsThumb uri={media?.thumbnailUri ?? entry?.thumbnailUri ?? null} kind="video" width={PREVIEW_WIDTH} height={PREVIEW_HEIGHT} radius={ds.radius.tile} />
        </Pressable>
      );
    }
    const picture = media?.fileUri ?? entry?.thumbnailUri;
    if (type === 'image' && picture) {
      return <Image source={{ uri: picture }} style={{ width: PREVIEW_WIDTH, height: PREVIEW_HEIGHT, borderRadius: ds.radius.tile }} contentFit="contain" accessibilityLabel={name} />;
    }
    return (
      <View style={{ alignItems: 'center', gap: 6, paddingVertical: 12 }}>
        <DsIcon name={fileTypeIcon(type)} size={40} color="primary" strokeWidth={1.6} accessibilityLabel={name} />
        {type === 'audio' && durationSeconds ? <DsText variant="body">{formatDuration(durationSeconds)}</DsText> : null}
      </View>
    );
  }, [durationSeconds, entry?.thumbnailUri, media?.fileUri, media?.thumbnailUri, name, play, t, type]);

  if (!id || (entry === null && (model.status === 'missing' || model.status === 'error'))) {
    return (
      <DsScreen edges={['top', 'bottom']} testID="files-details-missing">
        <DsHeader title={t('fileManager.details')} onBack={model.goBack} action={settingsAction} />
        <DsCard>
          <DsText variant="body">{t('fileManager.detailsMissing')}</DsText>
        </DsCard>
      </DsScreen>
    );
  }

  if (!entry) {
    return (
      <DsScreen edges={['top', 'bottom']}>
        <DsHeader title={t('fileManager.details')} onBack={model.goBack} action={settingsAction} />
        <ActivityIndicator accessibilityLabel={t('common.loading')} />
      </DsScreen>
    );
  }

  const mimeType = item?.mimeType ?? entry.mimeType;
  const system = isSystemDownloadId(id);
  const place = pathLine(t('filesTab.title'), folderNames);
  const lines = (title: string, facts: readonly Fact[], extra: Partial<Places> = {}) =>
    setSheet({ title, empty: t('filesGuide.factsNone'), ...extra, places: factPlaces(facts) });
  const read = (title: string, load: () => Promise<Fact[]>) => () => {
    void load().then(
      (facts) => lines(title, facts),
      () => announce(t('files.openFailed')),
    );
  };
  const exactSize = translatePlural(wholeBytes(sizeBytes), rowSizeExactForms, { bytes: exactBytes(sizeBytes, locale) }, language);
  const showProperties = async () => {
    // #830: an app says its package, version and permissions here too.
    const app = type === 'apk' ? await appFacts(entry).catch(() => []) : [];
    lines(t('guide.f826'), [
      { label: t('fileManager.sortName'), value: name },
      { label: t('fileManager.rowFormat'), value: format ?? '—' },
      { label: t('fileManager.rowSize'), value: `${formatFileBytes(sizeBytes) ?? '—'} · ${exactSize}` },
      { label: t('fileManager.rowPath'), value: place },
      { label: t('fileManager.rowSource'), value: source ? (formatSourceHost(source) ?? source) : t('fileManager.sourceNone') },
      ...app,
    ]);
  };
  const showPath = async () => {
    const full = isLocalFileId(id) ? decodeURIComponent((localFile(id)?.uri ?? '').replace(/^file:\/\//, '')) : ((await fullPathOf(id).catch(() => null))?.appPath ?? '');
    lines(t('guide.f834'), [{ label: place, value: full || t('fileManager.fullPathUnknown') }], full ? { action: { label: t('fileManager.copy'), run: () => void Clipboard.setStringAsync(full).then(() => announce(t('fileManager.copied'))) } } : {});
  };
  const yesNo = (yes: boolean) => t(yes ? 'filesGuide.yes' : 'filesGuide.no');
  const showPermissions = () =>
    lines(t('guide.f831'), [
      { label: t('filesGuide.mayRead'), value: yesNo(entry.localAvailability !== 'missing') },
      { label: t('filesGuide.mayChange'), value: yesNo(!system && !filesExtras().readOnly) },
      { label: t('filesGuide.mayDelete'), value: yesNo(!filesExtras().readOnly) },
      { label: t('filesGuide.othersRead'), value: system ? yesNo(true) : t('filesGuide.othersShare') },
    ]);
  const hold = (mode: 'copy' | 'cut') => () => {
    if (mode === 'cut' && stoppedByReadOnly()) return;
    holdFiles(mode, [entry]);
    announce(t('filesGuide.held'));
  };
  const paste = async () => {
    if (stoppedByReadOnly()) return;
    const count = await pasteInto(entry.folderId, folderNames[folderNames.length - 1] ?? t('filesTab.title')).catch(() => 0);
    announce(count > 0 ? t('filesGuide.pasted', { count }) : t('filesGuide.pastedNone'));
  };
  const batchRename = async () => {
    if (stoppedByReadOnly()) return;
    const picked = await pickFiles({ title: t('guide.f793'), filter: canRename });
    if (picked && picked.length > 0) navigation.push(`${routePaths.filesBatchRename}?ids=${encodeURIComponent(picked.map((file) => file.id).join(','))}`);
  };
  const when = (at: number) => formatFileDate(new Date(at).toISOString(), locale, 'long') ?? '';
  const showHistory = () =>
    setSheet({
      title: t('guide.f958'),
      empty: t('filesGuide.openedNone'),
      places: [
        ...(downloaded ? [{ id: 'added', icon: 'download' as const, label: t('fileManager.modifiedDownloaded', { date: downloaded }) }] : []),
        ...(opened ?? []).map((at, index) => ({ id: `${at}-${index}`, icon: 'eye' as const, label: t('filesGuide.openedAt'), sub: when(at) })),
      ],
    });
  const showVersions = () =>
    setSheet({
      title: t('guide.f959'),
      empty: t('filesGuide.versionsNone'),
      places: (versions ?? []).map((version) => ({
        id: String(version.at),
        icon: 'history',
        label: when(version.at),
        sub: `${formatFileBytes(version.sizeBytes) ?? '0 B'} · ${t('filesGuide.versionBack')}`,
        open: () => {
          if (stoppedByReadOnly()) return;
          void restoreLocalVersion(id, version.at).then(
            () => announce(t('filesGuide.versionRestored')),
            () => announce(t('errors.unexpected')),
          );
        },
      })),
    });
  const askConflict = async () => {
    const picked = await askChoice({ title: t('guide.f797'), options: CONFLICT_CHOICES.map((choice) => ({ value: choice, label: t(CONFLICT_LABELS[choice]) })), selected: conflict });
    if (picked) setFilesExtras({ conflict: picked });
  };
  const tagNote = tags.length > 0 ? tags.join(', ') : t('fileManager.tagsNone');

  const bindings: GuideBindings<56> = {
    f826: { onPress: () => void showProperties(), note: [format, formatFileBytes(sizeBytes)].filter(Boolean).join(' · ') },
    f833: { onPress: () => lines(t('guide.f833'), [...(created ? [{ label: t('filesGuide.dateCreated'), value: created }] : []), ...(downloaded ? [{ label: t('fileManager.rowModified'), value: downloaded }] : [])]), note: downloaded ?? created ?? '—' },
    f834: { onPress: () => void showPath(), note: place },
    f835: { onPress: () => lines(t('guide.f835'), [{ label: name, value: mimeType ?? t('filesGuide.mimeUnknown') }]), note: mimeType ?? undefined },
    f827: { onPress: () => navigation.push(fileChecksumPath(id)), note: sha256 ? `${t('lightFileActions.sha256')} · ${sha256.slice(0, 16)}…` : t('lightFileActions.sha256') },
    f828: { onPress: read(t('guide.f828'), () => photoFacts(entry)), disabled: type !== 'image', note: type === 'image' ? undefined : t('filesGuide.exifOnly') },
    f829: { onPress: () => lines(t('guide.f829'), formatDetails.map((line) => ({ label: line.split(': ')[0]!, value: line.split(': ').slice(1).join(': ') || line }))), disabled: !playable, note: playable ? (durationSeconds ? (formatDuration(durationSeconds) ?? undefined) : undefined) : t('filesGuide.mediaOnly') },
    f831: { onPress: showPermissions },
    f785: { onPress: () => stoppedByReadOnly() || setRenaming(true), disabled: system },
    f781: { onPress: hold('copy') },
    f782: { onPress: hold('cut'), disabled: system },
    f783: { onPress: () => void paste(), disabled: !clipboard, value: clipboard ? String(clipboard.files.length) : undefined },
    f793: { onPress: () => void batchRename() },
    f794: { value: numbering, onChange: (next) => setFilesExtras({ numbering: next }), hint: t('filesGuide.numberingHint') },
    f795: { onPress: openJobsSheet, value: jobs > 0 ? String(jobs) : undefined },
    f796: { onPress: openJobsSheet },
    f797: { onPress: () => void askConflict(), value: t(CONFLICT_LABELS[conflict]) },
    f798: { onPress: openJobsSheet },
    f799: { onPress: info('f799', 'filesGuide.backgroundText') },
    f939: { onPress: () => setTagging(true), note: tagNote },
    f941: {
      onPress: () => {
        setNoteDraft(note);
        setNoteOpen(true);
      },
      note: note || t('fileManager.notesAdd'),
    },
    f977: { onPress: () => setTagging(true), note: t('filesGuide.colorTagsNote') },
    f958: { onPress: showHistory, value: opened?.length ? String(opened.length) : undefined },
    f959: { onPress: showVersions, value: versions?.length ? String(versions.length) : undefined },
    f957: { onPress: () => navigation.push(routePaths.filesLog) },
    f968: { value: keepDates, onChange: (next) => setFilesExtras({ keepDates: next }), note: t('filesGuide.keepDatesNote') },
  };

  return (
    <DsScreen edges={['top', 'bottom']} testID="files-details-screen">
      <DsHeader title={t('fileManager.details')} subtitle={name} onBack={model.goBack} action={settingsAction} testID="files-details-header" />
      <DsCard testID="files-details-preview-card">
        <View style={{ alignItems: 'center' }}>{preview}</View>
      </DsCard>
      {/* P8 #461: an APK (or a file that isn't what its name says) keeps the malware warning. Never an install button. */}
      <DownloadSafetySection id={id} fileName={name} />
      <DsButtonRow>
        {playable ? <DsButton label={t('common.play')} icon="play" onPress={play} flex testID="files-details-play" /> : null}
        <DsButton label={t('common.share')} icon="share-2" variant="secondary" onPress={() => void share()} flex testID="files-details-share" />
      </DsButtonRow>
      <View style={{ gap: 18, marginTop: 6 }}>
        <GuideGroups screen={56} bindings={bindings} />
      </View>
      <PlacesSheet sheet={sheet} onClose={() => setSheet(null)} />
      {infoSheet}
      <RenameFileDialog file={renaming ? entry : null} onClose={() => setRenaming(false)} onRenamed={reload} />
      <TagsDialog file={tagging ? entry : null} onClose={() => setTagging(false)} />

      <AppModal visible={noteOpen} onClose={() => setNoteOpen(false)} title={t('fileManager.notesTitle')} showCloseButton testID="files-details-note-modal">
        <View style={{ gap: 12 }}>
          <TextField value={noteDraft} onChangeText={setNoteDraft} multiline autoFocus label={t('fileManager.notesTitle')} testID="files-details-note-input" />
          <DsButtonRow>
            <DsButton
              label={t('common.save')}
              onPress={() => {
                useItemNotesStore.getState().setNote(id, noteDraft);
                announce(t('organize.noteSaved'));
                setNoteOpen(false);
              }}
              flex
              testID="files-details-note-save"
            />
            {note ? (
              <DsButton
                label={t('fileManager.notesDelete')}
                variant="secondary"
                onPress={() => {
                  useItemNotesStore.getState().setNote(id, '');
                  setNoteOpen(false);
                }}
                flex
                testID="files-details-note-delete"
              />
            ) : null}
          </DsButtonRow>
        </View>
      </AppModal>
    </DsScreen>
  );
});

const CONFLICT_LABELS: Record<ConflictChoice, TranslationKey> = {
  ask: 'filesGuide.conflictAsk',
  'keep-both': 'filesGuide.conflictBoth',
  replace: 'filesGuide.conflictReplace',
  skip: 'filesGuide.conflictSkip',
};
const canRename = (file: FileEntry) => !isSystemDownloadId(file.id);
const PREVIEW_WIDTH = 300;
const PREVIEW_HEIGHT = 170;
