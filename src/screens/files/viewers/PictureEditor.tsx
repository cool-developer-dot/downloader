import { Image } from 'expo-image';
import { memo, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, ScrollView, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';

import { ds, DsButton, DsButtonRow, DsText } from '@/design';
import { GuidePill } from '@/guide';
import { listFolder } from '@/files/api';
import { createLocalFile } from '@/files/local/local-files';
import { fileOnPhone } from '@/files/ops/bytes';
import { logOperation } from '@/files/ops/history';
import { fileLabel } from '@/files/ui/file-fields';
import type { FileEntry } from '@/files/ui/files-index';
import { useTheme } from '@/hooks/use-theme';
import { useTranslation } from '@/localization';

import { announce, stoppedByReadOnly } from '../announce';
import { askChoice, askText } from '../ask';
import { editPicture, type PictureEdit } from './canvas';

type Crop = PictureEdit['crop'];
const WHOLE: Crop = { x: 0, y: 0, width: 1, height: 1 };
const SMALLEST = 0.08;
const PREVIEW_PIXELS = 1200;
const mimeOf = (file: FileEntry) => file.mimeType ?? (/\.png$/i.test(file.fileName) ? 'image/png' : 'image/jpeg');

/** #874 Rotate / crop and #875 Resize image: the result is a new picture beside the original, which never changes. */
export const PictureEditor = memo(function PictureEditor({ file, onSaved }: { file: FileEntry; onSaved: (id: string) => void }) {
  const theme = useTheme();
  const { t } = useTranslation();
  const [base64, setBase64] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [preview, setPreview] = useState<{ turns: number; uri: string; width: number; height: number; full: number } | null>(null);
  const [turns, setTurns] = useState(0);
  const [crop, setCrop] = useState<Crop>(WHOLE);
  const [width, setWidth] = useState<number | null>(null);
  const [box, setBox] = useState({ width: 0, height: 0 });
  const [busy, setBusy] = useState(false);
  const mimeType = mimeOf(file);

  useEffect(() => {
    let live = true;
    void fileOnPhone(file)
      .then((found) => found.base64())
      .then(
        (read) => live && setBase64(read),
        () => live && setFailed(true),
      );
    return () => {
      live = false;
    };
  }, [file]);

  useEffect(() => {
    if (!base64) return undefined;
    let live = true;
    // Its real size first (nothing is scaled), then a small one to show.
    void editPicture(base64, mimeType, { turns, crop: WHOLE, width: null, format: 'image/jpeg' })
      .then(async (whole) => {
        const small = whole.width > PREVIEW_PIXELS ? await editPicture(whole.base64, 'image/jpeg', { turns: 0, crop: WHOLE, width: PREVIEW_PIXELS, format: 'image/jpeg' }) : whole;
        if (live) setPreview({ turns, uri: `data:image/jpeg;base64,${small.base64}`, width: whole.width, height: whole.height, full: whole.width });
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [base64, mimeType, turns]);

  if (failed) {
    return (
      <DsText variant="body" align="center" style={{ padding: 24 }}>
        {t('files.openFailed')}
      </DsText>
    );
  }

  const turn = (by: number) => {
    setTurns((turns + by + 4) % 4);
    setCrop(WHOLE);
    setWidth(null);
  };
  const outWidth = width ?? Math.round((preview?.full ?? 0) * crop.width);
  const outHeight = preview ? Math.max(1, Math.round((outWidth * crop.height * preview.height) / (crop.width * preview.width))) : 0;

  const resize = async () => {
    const now = Math.round((preview?.full ?? 0) * crop.width);
    const choice = await askChoice({
      title: t('guide.f875'),
      options: [
        ...[100, 75, 50, 25].map((percent) => ({ value: String(percent), label: `${percent}% · ${Math.max(1, Math.round((now * percent) / 100))} px` })),
        { value: 'own', label: t('filesGuide.sizeOwn') },
      ],
    });
    if (!choice) return;
    if (choice !== 'own') {
      setWidth(choice === '100' ? null : Math.max(1, Math.round((now * Number(choice)) / 100)));
      return;
    }
    const typed = await askText({ title: t('guide.f875'), label: t('filesGuide.sizeWidth'), keyboard: 'number-pad' });
    const wanted = Number(typed);
    if (typed && Number.isInteger(wanted) && wanted > 0 && wanted <= 8192) setWidth(wanted);
    else if (typed) announce(t('filesGuide.sizeWrong'));
  };

  const save = async () => {
    if (!base64 || stoppedByReadOnly()) return;
    setBusy(true);
    try {
      const format = mimeType === 'image/png' || mimeType === 'image/gif' || mimeType === 'image/webp' ? 'image/png' : 'image/jpeg';
      const made = await editPicture(base64, mimeType, { turns, crop, width, format });
      const taken = (await listFolder(file.folderId, { includeHidden: true })).files.map(fileLabel);
      const name = `${fileLabel(file).replace(/\.[^.]*$/, '')}.${format === 'image/png' ? 'png' : 'jpg'}`;
      const saved = await createLocalFile({ name, folderId: file.folderId, taken, write: (contents) => contents.write(made.base64, { encoding: 'base64' }) });
      logOperation('edit', saved.name);
      announce(t('filesGuide.textSavedAs', { name: saved.name }));
      onSaved(saved.id);
    } catch {
      announce(t('filesGuide.saveFailed'));
    } finally {
      setBusy(false);
    }
  };

  const shown = preview && box.width > 0 ? fitted(preview.width / preview.height, box) : null;
  const changed = turns !== 0 || width != null || crop !== WHOLE;
  return (
    <View style={{ flex: 1 }}>
      <View style={{ flex: 1, margin: ds.space.screenX, alignItems: 'center', justifyContent: 'center' }} onLayout={(event) => setBox(event.nativeEvent.layout)}>
        {shown && preview?.turns === turns ? (
          <View style={shown}>
            <Image source={{ uri: preview.uri }} style={shown} contentFit="fill" accessibilityLabel={fileLabel(file)} />
            <CropFrame size={shown} crop={crop} onCrop={(next) => { setCrop(next); setWidth(null); }} />
          </View>
        ) : (
          <ActivityIndicator color={theme.colors.primary} accessibilityLabel={t('common.loading')} />
        )}
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingHorizontal: ds.space.screenX }} style={{ flexGrow: 0 }}>
        <GuidePill label={t('filesGuide.turnLeft')} onPress={() => turn(-1)} testID="files-picture-left" />
        <GuidePill label={t('filesGuide.turnRight')} onPress={() => turn(1)} testID="files-picture-right" />
        <GuidePill label={t('guide.f875')} onPress={() => void resize()} selected={width != null} testID="files-picture-size" />
        <GuidePill label={t('filesGuide.cropWhole')} onPress={() => { setCrop(WHOLE); setWidth(null); }} disabled={crop === WHOLE} testID="files-picture-whole" />
      </ScrollView>
      <View style={{ padding: ds.space.screenX, gap: 8 }}>
        <DsText variant="rowSub" align="center">
          {preview ? t('filesGuide.pictureSize', { width: outWidth, height: outHeight }) : ' '}
        </DsText>
        <DsButtonRow>
          <DsButton flex label={t('filesGuide.saveCopy')} onPress={() => void save()} disabled={busy || !preview || !changed} testID="files-picture-save" />
        </DsButtonRow>
      </View>
    </View>
  );
});

function fitted(ratio: number, box: { width: number; height: number }): { width: number; height: number } {
  return ratio > box.width / box.height ? { width: box.width, height: box.width / ratio } : { width: box.height * ratio, height: box.height };
}

type ChangeCrop = (change: (crop: Crop) => Crop) => void;
type Corner = { left: boolean; top: boolean };
const CORNERS: readonly Corner[] = [
  { left: true, top: true },
  { left: false, top: true },
  { left: true, top: false },
  { left: false, top: false },
];

function CropFrame({ size, crop, onCrop }: { size: { width: number; height: number }; crop: Crop; onCrop: ChangeCrop }) {
  const theme = useTheme();
  const left = crop.x * size.width;
  const top = crop.y * size.height;
  const width = crop.width * size.width;
  const height = crop.height * size.height;
  const shade = { position: 'absolute', backgroundColor: 'rgba(0,0,0,0.5)' } as const;
  return (
    <>
      <View pointerEvents="none" style={[shade, { left: 0, right: 0, top: 0, height: top }]} />
      <View pointerEvents="none" style={[shade, { left: 0, right: 0, top: top + height, bottom: 0 }]} />
      <View pointerEvents="none" style={[shade, { left: 0, width: left, top, height }]} />
      <View pointerEvents="none" style={[shade, { left: left + width, right: 0, top, height }]} />
      <Handle size={size} onCrop={onCrop} corner={null} style={{ left, top, width, height, borderWidth: 2, borderColor: '#fff' }} />
      {CORNERS.map((corner) => (
        <Handle
          key={`${corner.left}${corner.top}`}
          size={size}
          onCrop={onCrop}
          corner={corner}
          style={{ left: (corner.left ? left : left + width) - 14, top: (corner.top ? top : top + height) - 14, width: 28, height: 28, borderRadius: 14, borderWidth: 3, borderColor: '#fff', backgroundColor: theme.colors.primary }}
        />
      ))}
    </>
  );
}

/** One part of the frame: a corner resizes it, the middle (`corner` null) moves it. */
function Handle({ size, onCrop, corner, style }: { size: { width: number; height: number }; onCrop: ChangeCrop; corner: Corner | null; style: object }) {
  const { width, height } = size;
  const gesture = useMemo(
    () =>
      Gesture.Pan()
        .runOnJS(true)
        .hitSlop(10)
        .onChange(({ changeX, changeY }) => onCrop((crop) => draggedCrop(crop, changeX / width, changeY / height, corner))),
    [corner, height, onCrop, width],
  );
  return (
    <GestureDetector gesture={gesture}>
      <View style={[{ position: 'absolute' }, style]} />
    </GestureDetector>
  );
}

const between = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));
function draggedCrop(from: Crop, dx: number, dy: number, corner: Corner | null): Crop {
  if (!corner) return { ...from, x: between(from.x + dx, 0, 1 - from.width), y: between(from.y + dy, 0, 1 - from.height) };
  const right = from.x + from.width;
  const bottom = from.y + from.height;
  const x = corner.left ? between(from.x + dx, 0, right - SMALLEST) : from.x;
  const y = corner.top ? between(from.y + dy, 0, bottom - SMALLEST) : from.y;
  return {
    x,
    y,
    width: (corner.left ? right : between(right + dx, x + SMALLEST, 1)) - x,
    height: (corner.top ? bottom : between(bottom + dy, y + SMALLEST, 1)) - y,
  };
}
