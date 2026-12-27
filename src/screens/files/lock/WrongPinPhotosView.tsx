import { Image } from 'expo-image';
import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import { Linking, View } from 'react-native';

import { Pressable } from '@/components/base/Pressable';
import { Switch } from '@/components/inputs/Switch';
import { showAppDialog } from '@/components/modals/app-dialog';
import { DsButton, DsText } from '@/design';
import { intlLocaleForLanguage, useTranslation } from '@/localization';
import {
  deleteWrongPinPhotos,
  listWrongPinPhotos,
  turnOffWrongPinPhotos,
  turnOnWrongPinPhotos,
  useWrongPinPhotoPrefs,
  type WrongPinPhoto,
} from '@/security/app-lock/wrong-pin-photos';

/** #913 Intruder Selfie: its switch and the photos, newest first; a tapped photo fills the width, with Delete under it. */
export const WrongPinPhotosView = memo(function WrongPinPhotosView() {
  const { t, language } = useTranslation();
  const on = useWrongPinPhotoPrefs((state) => state.enabled);
  const [photos, setPhotos] = useState<WrongPinPhoto[]>([]);
  const [open, setOpen] = useState<number | null>(null);
  const when = useMemo(() => new Intl.DateTimeFormat(intlLocaleForLanguage(language), { dateStyle: 'medium', timeStyle: 'short' }), [language]);

  const load = useCallback(() => listWrongPinPhotos().then(setPhotos), []);
  useEffect(() => void load(), [load]);

  const change = async (value: boolean) => {
    if (!value) return turnOffWrongPinPhotos();
    const yes = await showAppDialog({
      title: t('guide.f913'),
      message: t('filesGuide.selfieAsk'),
      confirmLabel: t('common.continue'),
      cancelLabel: t('common.cancel'),
    });
    if (!yes || (await turnOnWrongPinPhotos())) return;
    const settings = await showAppDialog({
      title: t('guide.f913'),
      message: t('filesGuide.selfieRefused'),
      confirmLabel: t('filesGuide.openAndroidSettings'),
      cancelLabel: t('common.cancel'),
    });
    if (settings) void Linking.openSettings();
  };
  const remove = (takenAt: number | null) => {
    setOpen(null);
    void deleteWrongPinPhotos(takenAt).then(load);
  };
  const removeAll = async () => {
    const yes = await showAppDialog({
      title: t('filesGuide.selfieDeleteAll'),
      message: t('filesGuide.selfieDeleteAllText', { count: photos.length }),
      confirmLabel: t('common.delete'),
      cancelLabel: t('common.cancel'),
      variant: 'warning',
    });
    if (yes) remove(null);
  };

  return (
    <View style={{ gap: 16 }} testID="wrong-pin-photos">
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <DsText variant="body" style={{ flex: 1 }}>
          {t('filesGuide.selfieText')}
        </DsText>
        <Switch value={on} onValueChange={(value) => void change(value)} accessibilityLabel={t('guide.f913')} testID="wrong-pin-switch" />
      </View>
      {photos.length === 0 ? <DsText variant="rowSub">{t('filesGuide.selfieNone')}</DsText> : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
        {photos.map((photo) => {
          const large = open === photo.takenAt;
          const time = when.format(new Date(photo.takenAt));
          return (
            <View key={photo.takenAt} style={{ width: large ? '100%' : '47%', gap: 4 }}>
              <Pressable
                onPress={() => setOpen(large ? null : photo.takenAt)}
                accessibilityRole="button"
                accessibilityLabel={t('filesGuide.selfieA11y', { time })}
                testID={`wrong-pin-photo-${photo.takenAt}`}>
                <Image source={{ uri: photo.uri }} style={{ width: '100%', aspectRatio: 3 / 4, borderRadius: 12 }} contentFit={large ? 'contain' : 'cover'} />
              </Pressable>
              <DsText variant="rowSub">{time}</DsText>
              {large ? <DsButton label={t('common.delete')} variant="secondary" onPress={() => remove(photo.takenAt)} testID="wrong-pin-delete" /> : null}
            </View>
          );
        })}
      </View>
      {photos.length > 1 ? <DsButton label={t('filesGuide.selfieDeleteAll')} variant="secondary" onPress={() => void removeAll()} testID="wrong-pin-delete-all" /> : null}
    </View>
  );
});
