import { useFocusEffect } from 'expo-router';
import { memo, useCallback, useState } from 'react';
import { FlatList, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Pressable } from '@/components/base/Pressable';
import { ds, DsButton, DsText, DsThumb } from '@/design';
import { fileLabel } from '@/files/ui/file-fields';
import type { FileEntry } from '@/files/ui/files-index';
import { useTheme } from '@/hooks/use-theme';
import { stopKidsMode, useKidsMode } from '@/kids/kids-mode';
import { useParentalPin } from '@/kids/use-parental-pin';
import { useTranslation } from '@/localization';
import { navigation, routePaths, useAndroidBackHandler } from '@/navigation';
import { listAllFilesAndFolders } from '@/screens/files/hooks/use-files-data';
import { useOpenFile } from '@/screens/files/hooks/use-open-file';

/** Guide #688 Kids Mode (`/kids`): big pictures of the allowed videos and songs, and the parent's way out. */
export const KidsScreen = memo(function KidsScreen() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const { t } = useTranslation();
  const folder = useKidsMode((state) => state.folder);
  const on = useKidsMode((state) => state.on);
  const pin = useParentalPin();
  const [files, setFiles] = useState<FileEntry[]>([]);
  const open = useOpenFile(files);
  const folderId = folder?.id ?? null;

  useFocusEffect(
    useCallback(() => {
      let live = true;
      void listAllFilesAndFolders()
        .then((all) => {
          if (!live) return;
          setFiles(all.files.filter((file) => (file.fileType === 'video' || file.fileType === 'audio') && (folderId === null || file.folderId === folderId)));
        })
        .catch(() => undefined);
      return () => {
        live = false;
      };
    }, [folderId]),
  );
  // Off (the parent left, or an old link opened this): the app's own first screen, with nothing of Kids mode under it.
  useFocusEffect(
    useCallback(() => {
      if (!on) navigation.resetNavigation(routePaths.browser);
    }, [on]),
  );
  // Back stays here: only the PIN leaves Kids mode.
  useAndroidBackHandler({ enabled: on, onBackPress: () => true });

  const leave = async () => {
    if (!(await pin.check())) return;
    stopKidsMode();
  };

  const columns = width > 700 ? 4 : 2;
  const tile = (width - ds.space.screenX * 2 - 12 * (columns - 1)) / columns;
  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.background, paddingTop: insets.top + 12 }} testID="kids-screen">
      <View style={{ paddingHorizontal: ds.space.screenX, gap: 10 }}>
        <DsText variant="title">{folder?.name ?? t('guide.f688')}</DsText>
      </View>
      <FlatList
        data={files}
        key={columns}
        numColumns={columns}
        keyExtractor={(file) => file.id}
        columnWrapperStyle={{ gap: 12 }}
        contentContainerStyle={{ padding: ds.space.screenX, gap: 14 }}
        renderItem={({ item }) => (
          <Pressable onPress={() => open(item)} accessibilityRole="button" accessibilityLabel={fileLabel(item)} style={{ width: tile, gap: 6 }} testID={`kids-file-${item.id}`}>
            <DsThumb uri={item.thumbnailUri} icon={item.fileType === 'audio' ? 'music' : 'play'} width={tile} height={Math.round((tile * 9) / 16)} radius={16} />
            <DsText variant="rowTitle" numberOfLines={2}>
              {fileLabel(item)}
            </DsText>
          </Pressable>
        )}
        ListEmptyComponent={
          <DsText variant="body" align="center">
            {t('settingsGuide.kidsEmpty')}
          </DsText>
        }
      />
      <View style={{ paddingHorizontal: ds.space.screenX, paddingTop: 8, paddingBottom: Math.max(insets.bottom, 12) }}>
        <DsButton label={t('settingsGuide.kidsLeave')} variant="secondary" fullWidth onPress={() => void leave()} testID="kids-leave" />
      </View>
      {pin.sheet}
    </View>
  );
});
