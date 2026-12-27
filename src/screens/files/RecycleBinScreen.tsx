import { memo, useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, View, type ListRenderItem } from 'react-native';

import { ConfirmModal } from '@/components/modals/ConfirmModal';
import { ds, DsButton, DsButtonRow, DsCard, DsHeader, DsIcon, DsRow, DsRowGroup, DsScreen, DsText } from '@/design';
import { binRowLabels, binSubtitleLabels, KEEP_DAYS_CHOICES, keepLabel, type KeepDays, type Label } from '@/files/ui/bin-labels';
import { setFilesViewSettings, useFilesViewSettings } from '@/files/ui/files-view-settings';
import { requestDelete } from '@/files/trash/useDeleteWithUndo';
import { fileLabel } from '@/files/ui/file-fields';
import { emptyBin, restoreFromBin, setBinSettings } from '@/files/ui/trash-port';
import { GuideGroups, type GuideBindings } from '@/guide';
import { useTheme } from '@/hooks/use-theme';
import { useTranslation, type TranslateFn } from '@/localization';
import { navigation } from '@/navigation';
import { ChoiceSheet, type ChoiceOption } from '@/screens/settings/browser-settings/ChoiceSheet';

import { announce, stoppedByReadOnly } from './announce';
import { pickFiles } from './ask';
import { ListCardCell } from './components/ListCardCell';
import { useFilesSettingsAction } from './hooks/use-files-settings-action';
import { useRecycleBin, type BinItem } from './hooks/use-recycle-bin';
import { fileTypeIcon } from './utils/file-rows';

function say(label: Label, t: TranslateFn): string {
  return t(label.key, label.params);
}

/** Keep deleted files' choices as sheet values ("forever" stands for "Until I empty it"). */
type KeepValue = '7' | '14' | '30' | '60' | 'forever';
const toValue = (days: KeepDays): KeepValue => (days === null ? 'forever' : (String(days) as KeepValue));
const toDays = (value: KeepValue): KeepDays => (value === 'forever' ? null : (Number(value) as KeepDays));

/**
 * Files F8 · design 58 Recycle bin (`/files/recycle-bin`): what was deleted, "Deleted 2 days ago · Deletes in 28 days",
 * a tap selects a row, Restore brings back the selected rows (all when none is), Empty bin asks first. Below: Keep
 * deleted files (7, 14, 30, 60 days or Until I empty it) and F2's Confirm before delete. Read through the F13
 * stand-in (`trash-port`) until it merges; the entries to this page show only while `filesCapabilities.recycleBin`.
 */
export const RecycleBinScreen = memo(function RecycleBinScreen() {
  const theme = useTheme();
  const { t } = useTranslation();
  const settingsAction = useFilesSettingsAction();
  const viewSettings = useFilesViewSettings();
  const { items, settings, status, reload } = useRecycleBin();
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  /** What goes forever once confirmed: the checked files or the whole bin. */
  const [confirmDelete, setConfirmDelete] = useState<readonly string[] | null>(null);
  const [keepOpen, setKeepOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const now = Date.now();

  // A row that left the bin (restored, emptied or purged) drops out of the selection.
  const chosen = useMemo(() => items.filter((item) => selected.has(item.id)).map((item) => item.id), [items, selected]);
  const [itemsLabel, keepDaysLabel] = binSubtitleLabels(items.length, settings.keepDays);

  const toggle = useCallback((id: string) => {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const restore = useCallback(async (wanted?: readonly string[]) => {
    const ids = [...(wanted ?? (chosen.length > 0 ? chosen : items.map((item) => item.id)))];
    if (ids.length === 0 || stoppedByReadOnly()) return;
    setBusy(true);
    try {
      await restoreFromBin(ids);
      announce(ids.length === 1 ? t('fileManager.binRestoredOne') : t('fileManager.binRestoredOther', { count: ids.length }));
      setSelected(new Set());
    } catch {
      announce(t('fileManager.binFailed'));
    } finally {
      setBusy(false);
      void reload();
    }
  }, [chosen, items, reload, t]);

  const empty = useCallback(async (ids: readonly string[]) => {
    setBusy(true);
    try {
      await emptyBin(ids.length === items.length ? undefined : [...ids]);
      announce(t('fileManager.binEmptied'));
      setSelected(new Set());
    } catch {
      announce(t('fileManager.binFailed'));
    } finally {
      setBusy(false);
      setConfirmDelete(null);
      void reload();
    }
  }, [items.length, reload, t]);

  const keepOptions = useMemo<ChoiceOption<KeepValue>[]>(
    () => KEEP_DAYS_CHOICES.map((days) => ({ value: toValue(days), label: say(keepLabel(days), t) })),
    [t],
  );

  const renderItem = useCallback<ListRenderItem<BinItem>>(
    ({ item, index }) => {
      const on = selected.has(item.id);
      const when = binRowLabels(item, now)
        .map((label) => say(label, t))
        .join(' · ');
      return (
        <ListCardCell first={index === 0} last={index === items.length - 1}>
          <DsRow
            icon={fileTypeIcon(item.fileType)}
            title={item.title}
            subtitle={when}
            onPress={() => toggle(item.id)}
            trailing={<DsIcon name={on ? 'square-check' : 'square'} size={22} color={on ? 'primary' : 'textSecondary'} strokeWidth={1.8} />}
            accessibilityLabel={t('fileManager.binRowA11y', {
              name: item.title,
              when,
              state: on ? t('fileManager.selected') : t('fileManager.notSelected'),
            })}
            accessibilityHint={t('fileManager.binSelectHint')}
            testID={`files-bin-row-${item.id}`}
          />
        </ListCardCell>
      );
    },
    [items.length, now, selected, t, toggle],
  );

  const pickAndDelete = async () => {
    if (stoppedByReadOnly()) return;
    const files = await pickFiles({ title: t('guide.f784') });
    if (files && files.length > 0) requestDelete({ ids: files.map((file) => file.id), source: 'batch', name: files.length === 1 ? fileLabel(files[0]!) : undefined, onDone: () => void reload() });
  };
  /** #804: the last delete comes back. */
  const undoLast = async () => {
    const newest = Math.max(...items.map((item) => item.trashedAt));
    // One delete puts all its files in the bin within a few seconds.
    const last = items.filter((item) => newest - item.trashedAt < 5000).map((item) => item.id);
    if (last.length > 0) await restore(last);
  };
  const binOn = settings.enabled;
  const bindings: GuideBindings<58> = {
    f784: { onPress: () => void pickAndDelete(), note: t(binOn ? 'filesGuide.deleteToBin' : 'filesGuide.deleteForever') },
    f800: { value: viewSettings.confirmDelete, onChange: (on) => setFilesViewSettings({ confirmDelete: on }), hint: t('fileManager.confirmDeleteHint'), testID: 'files-bin-confirm-delete' },
    f802: {
      onPress: () => {
        if (!stoppedByReadOnly()) setConfirmDelete(chosen.length > 0 ? chosen : items.map((item) => item.id));
      },
      disabled: items.length === 0 || busy,
      note: t(chosen.length > 0 ? 'filesGuide.foreverPicked' : 'filesGuide.foreverAll'),
      testID: 'files-bin-delete-forever',
    },
    f801: { value: binOn, onChange: (enabled) => setBinSettings({ enabled }), note: t('filesGuide.binNote'), testID: 'files-bin-switch' },
    f804: { onPress: () => void undoLast(), disabled: items.length === 0 || busy, note: t('filesGuide.undoNote'), testID: 'files-bin-undo' },
  };

  const footer = (
    <View style={{ gap: ds.space.stack, paddingTop: ds.space.stack }}>
      {items.length > 0 && chosen.length === 0 ? (
        <DsButtonRow>
          <DsButton
            flex
            label={items.length === 1 ? t('fileManager.binRestore') : t('fileManager.binRestoreAll')}
            onPress={() => void restore()}
            disabled={busy}
            testID="files-bin-restore"
          />
          <DsButton flex label={t('fileManager.binEmptyBin')} variant="secondary" onPress={() => stoppedByReadOnly() || setConfirmDelete(items.map((item) => item.id))} disabled={busy} testID="files-bin-empty" />
        </DsButtonRow>
      ) : null}
      <GuideGroups screen={58} bindings={bindings} />
      <DsRowGroup>
        <DsRow
          icon="trash-2"
          title={t('fileManager.binKeepRow')}
          subtitle={keepDaysLabel ? say(keepDaysLabel, t) : undefined}
          onPress={() => setKeepOpen(true)}
          testID="files-bin-keep"
        />
      </DsRowGroup>
    </View>
  );

  return (
    <DsScreen scroll={false} edges={['top', 'bottom']} testID="files-bin-screen">
      <FlatList
        data={items}
        keyExtractor={(item) => item.id}
        renderItem={renderItem}
        extraData={selected}
        ListHeaderComponent={
          <View style={{ paddingBottom: ds.space.stack }}>
            <DsHeader
              title={t('fileManager.binTitle')}
              subtitle={chosen.length > 0 ? t('fileManager.selectedCount', { count: chosen.length }) : `${say(itemsLabel, t)} · ${say(keepDaysLabel, t)}`}
              onBack={() => navigation.back()}
              action={settingsAction}
            />
          </View>
        }
        ListEmptyComponent={
          status === 'loading' ? (
            <View style={{ paddingVertical: 24, alignItems: 'center' }}>
              <ActivityIndicator color={theme.colors.primary} accessibilityLabel={t('common.loading')} />
            </View>
          ) : (
            <DsCard testID="files-bin-empty-state">
              <View style={{ gap: 6, alignItems: 'center', paddingVertical: 8 }}>
                <DsText variant="bodyStrong" align="center">
                  {status === 'error' ? t('fileManager.binLoadFailed') : t('fileManager.binEmpty')}
                </DsText>
                {status === 'error' ? null : (
                  <DsText variant="body" align="center">
                    {t('fileManager.binEmptyHint')}
                  </DsText>
                )}
              </View>
            </DsCard>
          )
        }
        ListFooterComponent={footer}
        contentContainerStyle={{ paddingHorizontal: ds.space.screenX, paddingBottom: 24 }}
        showsVerticalScrollIndicator={false}
        testID="files-bin-list"
      />
      {chosen.length > 0 ? (
        <View
          style={{
            paddingHorizontal: ds.space.screenX,
            paddingVertical: 10,
            borderTopWidth: 1,
            borderTopColor: theme.colors.divider,
            backgroundColor: theme.colors.background,
          }}>
          <DsButtonRow>
            <DsButton flex label={t('fileManager.binRestore')} onPress={() => void restore()} disabled={busy} testID="files-bin-restore" />
            <DsButton flex label={t('common.delete')} variant="secondary" onPress={() => stoppedByReadOnly() || setConfirmDelete(chosen)} disabled={busy} testID="files-bin-delete-picked" />
          </DsButtonRow>
        </View>
      ) : null}
      <ConfirmModal
        visible={confirmDelete !== null}
        variant="delete"
        title={confirmDelete?.length === 1 ? t('fileManager.binEmptyConfirmOne') : t('fileManager.binEmptyConfirmOther', { count: confirmDelete?.length ?? items.length })}
        message={t('fileManager.binCantUndo')}
        confirmLabel={t('common.delete')}
        cancelLabel={t('common.cancel')}
        loading={busy}
        onConfirm={() => void empty(confirmDelete ?? [])}
        onCancel={() => {
          if (!busy) setConfirmDelete(null);
        }}
        testID="files-bin-empty-confirm"
      />
      <ChoiceSheet
        visible={keepOpen}
        title={t('fileManager.binKeepRow')}
        options={keepOptions}
        value={toValue(settings.keepDays)}
        onSelect={(value) => {
          setBinSettings({ keepDays: toDays(value) });
          setKeepOpen(false);
          void reload();
        }}
        onClose={() => setKeepOpen(false)}
        testID="files-bin-keep-sheet"
      />
    </DsScreen>
  );
});
