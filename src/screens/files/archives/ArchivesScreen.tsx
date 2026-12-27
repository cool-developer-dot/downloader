import { useLocalSearchParams } from 'expo-router';
import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, View, type ListRenderItem } from 'react-native';

import { ds, DsButton, DsButtonRow, DsCard, DsHeader, DsScreen, DsText } from '@/design';
import { contentKindOf } from '@/downloads/safety/content-kind';
import { fileSafetyWarning } from '@/downloads/safety/file-safety';
import { nameCheck } from '@/downloads/safety/name-check';
import { addToZip, archiveKindOf, listArchive } from '@/files/archive/archive-runtime';
import type { ArchiveEntry } from '@/files/archive/zip-read';
import { ZIP_LEVELS, type ZipLevel } from '@/files/archive/zip-write';
import { reading } from '@/files/ops/bytes';
import { openAnyFileWith } from '@/files/ops/file-ops';
import { requestDelete } from '@/files/trash/useDeleteWithUndo';
import { fileLabel } from '@/files/ui/file-fields';
import { setFilesExtras, useFilesExtra } from '@/files/ui/files-extras';
import type { FileEntry } from '@/files/ui/files-index';
import { fileTypeOf } from '@/files/ui/files-source';
import { GuideGroups, GuideMenuButton, useGuideInfo, useGuideSwitches, type GuideBindings } from '@/guide';
import { useTheme } from '@/hooks/use-theme';
import { useTranslation, type TranslationKey } from '@/localization';
import { navigation, routePaths } from '@/navigation';

import { announce, announceOpen, stoppedByReadOnly } from '../announce';
import { askChoice, pickFile, pickFiles, pickFolder } from '../ask';
import { PlacesSheet, type Places } from '../browse/PlacesSheet';
import { SelectRow } from '../components/SelectRow';
import { appFacts, factPlaces } from '../details/file-facts';
import { listAllFiles } from '../hooks/use-files-data';
import { fileTypeIcon, formatFileBytes } from '../utils/file-rows';
import { createArchiveOf } from './create-archive';
import { archiveProblem, deletesAfterwards, takeOut } from './extract';
import { joinParts, splitInParts } from './split';

const LEVEL_LABELS: Record<ZipLevel, TranslationKey> = {
  none: 'filesGuide.levelNone',
  fast: 'filesGuide.levelFast',
  best: 'filesGuide.levelBest',
};
const opens = (file: FileEntry) => archiveKindOf(file.fileName) !== 'other' && file.fileType !== 'apk';
const isZip = (file: FileEntry) => /\.zip$/i.test(file.fileName);
const isOther = (file: FileEntry) => /\.(7z|tar|gz|tgz|cbt)$/i.test(file.fileName);
const isApk = (file: FileEntry) => file.fileType === 'apk';
const isArchive = (file: FileEntry) => file.fileType === 'archive';

/**
 * Guide screen 57 "Archives & APK" (`/files/archives`): the ways to open, make, split and join archives, and what an
 * APK is. With `?id=` (an archive tapped in Files) its files come first, each with a check box: Extract takes the
 * checked ones, or all of them, and nothing is unpacked before that.
 */
export const ArchivesScreen = memo(function ArchivesScreen() {
  const theme = useTheme();
  const { t } = useTranslation();
  const id = useLocalSearchParams<{ id?: string }>().id;
  const [archive, setArchive] = useState<FileEntry | null>(null);
  const [entries, setEntries] = useState<ArchiveEntry[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [checked, setChecked] = useState<ReadonlySet<string>>(new Set());
  const [sheet, setSheet] = useState<Places | null>(null);
  const [busy, setBusy] = useState(false);
  const level = useFilesExtra('zipLevel');
  const deleteAfter = useFilesExtra('deleteAfterExtract');
  const { info, sheet: infoSheet } = useGuideInfo();
  const switches = useGuideSwitches({
    f848: {
      value: deleteAfter,
      onChange: (next) => setFilesExtras({ deleteAfterExtract: next }),
      text: t('filesGuide.deleteAfterText'),
    },
  });

  useEffect(() => {
    if (!id) return undefined;
    let live = true;
    void (async () => {
      const file = (await listAllFiles()).find((entry) => entry.id === id);
      if (!file) throw new Error('missing');
      if (live) setArchive(file);
      const list = await listArchive(file);
      if (live) setEntries(list);
    })().catch((error: unknown) => live && setProblem(archiveProblem(error)));
    return () => {
      live = false;
    };
  }, [id]);

  const extract = useCallback(
    async (from: FileEntry, to: 'here' | 'ask', known?: readonly ArchiveEntry[], paths?: ReadonlySet<string>) => {
      const folder = to === 'ask' ? await pickFolder(t('guide.f847')) : { id: from.folderId, name: from.folderName ?? t('filesTab.title') };
      if (!folder) return;
      setBusy(true);
      const done = await takeOut(from, folder, paths, known);
      setBusy(false);
      if (!done) return;
      setChecked(new Set());
      if (!paths && deletesAfterwards()) requestDelete({ ids: [from.id], source: 'batch', name: fileLabel(from), onDone: () => id && navigation.back() });
    },
    [id, t],
  );
  const none = t('filesGuide.archivesNone');
  const browse = async (filter: (file: FileEntry) => boolean, title: string) => {
    const file = await pickFile({ title, filter, empty: none });
    if (!file) return;
    if (archiveKindOf(file.fileName) !== 'other') navigation.push(`${routePaths.filesArchives}?id=${encodeURIComponent(file.id)}`);
    else {
      announce(t('filesGuide.otherApp7z'));
      announceOpen(await openAnyFileWith(file), t);
    }
  };
  /** The archive on the screen, or one the user picks. */
  const target = async (filter: (file: FileEntry) => boolean, title: string) => (archive && filter(archive) ? archive : pickFile({ title, filter, empty: none }));
  const extractPicked = async (to: 'here' | 'ask', title: string) => {
    const file = await target(opens, title);
    if (file) await extract(file, to);
  };
  const create = async (password: boolean) => {
    if (stoppedByReadOnly()) return;
    const files = await pickFiles({ title: t(password ? 'guide.f840' : 'guide.f836') });
    if (files && files.length > 0) await createArchiveOf(files, password);
  };
  const add = async () => {
    if (stoppedByReadOnly()) return;
    const zip = await target(isZip, t('filesGuide.addToWhich'));
    if (!zip) return;
    const files = await pickFiles({ title: t('guide.f846'), filter: notThis(zip.id) });
    if (!files || files.length === 0) return;
    try {
      await addToZip(zip, files, level);
      announce(t('filesGuide.archiveMade', { name: fileLabel(zip) }));
      if (zip.id === archive?.id) setEntries(await listArchive(zip));
    } catch (error) {
      announce(archiveProblem(error));
    }
  };
  const pickLevel = async () => {
    const picked = await askChoice({ title: t('guide.f843'), options: ZIP_LEVELS.map((value) => ({ value, label: t(LEVEL_LABELS[value]) })), selected: level });
    if (picked) setFilesExtras({ zipLevel: picked });
  };
  const apkInfo = async () => {
    const file = await pickFile({ title: t('guide.f830'), filter: isApk, empty: t('filesGuide.apkNone') });
    if (!file) return;
    try {
      setSheet({ title: fileLabel(file), places: factPlaces(await appFacts(file)) });
    } catch {
      announce(t('files.openFailed'));
    }
  };
  const checkFile = async () => {
    const file = await pickFile({ title: t('filesGuide.checkWhich') });
    if (!file) return;
    try {
      const kind = await reading(file, (source) => contentKindOf(source.read(0, Math.min(4096, source.size))));
      const warning = fileSafetyWarning(nameCheck(file.fileName, kind), 'open');
      setSheet({
        title: fileLabel(file),
        places: [],
        empty: warning
          ? t(warning.messageKey, { fileName: fileLabel(file), kind: warning.kindKey ? t(warning.kindKey) : '' })
          : t('filesGuide.checkFine'),
      });
    } catch {
      announce(t('files.openFailed'));
    }
  };

  const bindings: GuideBindings<57> = {
    f841: { onPress: () => void browse(isArchive, t('guide.f841')), note: t('filesGuide.browseNote') },
    f842: { onPress: () => void browse(opens, t('guide.f842')), note: t('filesGuide.partialNote') },
    f837: { onPress: () => void extractPicked('here', t('guide.f837')), note: t('filesGuide.extractHere') },
    f839: { onPress: () => void browse(isOther, t('guide.f839')) },
    f847: { onPress: () => void extractPicked('ask', t('guide.f847')), note: t('filesGuide.extractAsk') },
    f836: { onPress: () => void create(false) },
    f846: { onPress: () => void add() },
    f843: { onPress: () => void pickLevel(), value: t(LEVEL_LABELS[level]) },
    f844: { onPress: () => void splitInParts(t('guide.f844'), isArchive), note: t('filesGuide.splitArchiveNote') },
    f840: { onPress: () => void create(true) },
    f848: switches.row('f848'),
    f965: { onPress: () => void splitInParts(t('guide.f965'), any), note: t('filesGuide.splitNote') },
    f966: { onPress: () => void joinParts(), note: t('filesGuide.joinNote') },
    f830: { onPress: () => void apkInfo(), note: t('filesGuide.apkNote') },
    xInstallApk: { onPress: info('xInstallApk', 'filesGuide.installText') },
    xMalwareWarning: { onPress: () => void checkFile(), note: t('filesGuide.malwareNote') },
    f157: { value: true, onChange: () => undefined, disabled: true, note: t('filesGuide.dangerNote') },
  };

  const toggle = useCallback((path: string) => {
    setChecked((current) => {
      const next = new Set(current);
      if (!next.delete(path)) next.add(path);
      return next;
    });
  }, []);
  const list = useMemo(() => entries ?? [], [entries]);
  const total = useMemo(() => list.reduce((sum, entry) => sum + entry.size, 0), [list]);
  const renderEntry = useCallback<ListRenderItem<ArchiveEntry>>(
    ({ item, index }) => {
      const name = item.path.split('/').pop() ?? item.path;
      const folder = item.path.slice(0, -name.length - 1);
      return (
        <SelectRow
          title={name}
          meta={[formatFileBytes(item.size) ?? '0 B', folder, item.encrypted ? t('filesGuide.password') : ''].filter(Boolean).join(' · ')}
          icon={item.encrypted ? 'lock' : fileTypeIcon(fileTypeOf(null, name))}
          selected={checked.has(item.path)}
          onToggle={() => toggle(item.path)}
          first={index === 0}
          last={index === list.length - 1}
          testID={`files-archive-entry-${index}`}
        />
      );
    },
    [checked, list.length, t, toggle],
  );
  const paths = checked.size > 0 ? checked : undefined;

  return (
    <DsScreen scroll={false} edges={['top', 'bottom']} testID="files-archives-screen">
      <FlatList
        data={list}
        keyExtractor={(entry) => entry.path}
        renderItem={renderEntry}
        extraData={checked}
        initialNumToRender={20}
        ListHeaderComponent={
          <View style={{ gap: ds.space.stack, paddingBottom: ds.space.stack }}>
            <DsHeader
              title={archive ? fileLabel(archive) : t('guide.s57')}
              subtitle={entries ? t('filesGuide.archiveSummary', { count: list.length, size: formatFileBytes(total) ?? '0 B' }) : undefined}
              onBack={() => navigation.back()}
              action={<GuideMenuButton screen={57} />}
            />
            {id && !entries && !problem ? <ActivityIndicator color={theme.colors.primary} accessibilityLabel={t('common.loading')} /> : null}
            {problem ? (
              <DsCard testID="files-archive-problem">
                <View style={{ gap: 10 }}>
                  <DsText variant="bodyStrong" align="center">
                    {problem}
                  </DsText>
                  {archive ? <DsButton label={t('library.openWith')} variant="secondary" onPress={() => void openAnyFileWith(archive).then((result) => announceOpen(result, t))} /> : null}
                </View>
              </DsCard>
            ) : null}
            {archive && entries ? (
              <DsButtonRow>
                <DsButton
                  flex
                  label={paths ? t('filesGuide.extractSome', { count: checked.size }) : t('filesGuide.extractAll')}
                  icon="package"
                  onPress={() => void extract(archive, 'here', entries, paths)}
                  loading={busy}
                  disabled={busy || list.length === 0}
                  testID="files-archive-extract"
                />
                <DsButton flex label={t('guide.f847')} variant="secondary" onPress={() => void extract(archive, 'ask', entries, paths)} disabled={busy || list.length === 0} testID="files-archive-extract-to" />
              </DsButtonRow>
            ) : null}
          </View>
        }
        ListFooterComponent={
          <View style={{ gap: 18, paddingTop: list.length > 0 ? ds.space.stack + 6 : 0 }}>
            <GuideGroups screen={57} bindings={bindings} />
          </View>
        }
        contentContainerStyle={{ paddingHorizontal: ds.space.screenX, paddingBottom: 24 }}
        testID="files-archive-list"
      />
      <PlacesSheet sheet={sheet} onClose={() => setSheet(null)} />
      {infoSheet}
      {switches.sheet}
    </DsScreen>
  );
});

const any = () => true;
const notThis = (id: string) => (file: FileEntry) => file.id !== id;
