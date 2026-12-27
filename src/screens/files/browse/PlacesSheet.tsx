import { memo } from 'react';
import { View } from 'react-native';

import { SheetFrame } from '@/browser/startup/components/SheetFrame';
import { DsButton, DsIconButton, DsRow, DsRowGroup, DsText, type DsIconName } from '@/design';
import { useTranslation } from '@/localization';

export type Place = { id: string; label: string; sub?: string; value?: string; icon: DsIconName; open?: () => void; remove?: () => void; /** `remove` deletes the thing itself, not just its line here. */ deletes?: boolean };
export type Places = { title: string; places: readonly Place[]; empty?: string; action?: { label: string; run: () => void } };

/** A sheet of places (tabs, starred folders, history, the navigation drawer…): a tap goes there, ✕ takes one off the list (a bin deletes it). */
export const PlacesSheet = memo(function PlacesSheet({ sheet, onClose }: { sheet: Places | null; onClose: () => void }) {
  const { t } = useTranslation();
  const run = (then?: () => void) => () => {
    onClose();
    then?.();
  };
  return (
    <SheetFrame
      visible={sheet != null}
      title={sheet?.title ?? ''}
      onClose={onClose}
      testID="files-places"
      footer={sheet?.action ? <DsButton label={sheet.action.label} variant="secondary" fullWidth onPress={run(sheet.action.run)} testID="files-places-action" /> : undefined}>
      {sheet && sheet.places.length > 0 ? (
        <DsRowGroup>
          {sheet.places.map((place) => (
            <DsRow
              key={place.id}
              icon={place.icon}
              title={place.label}
              subtitle={place.sub}
              value={place.value}
              onPress={place.open ? run(place.open) : undefined}
              trailing={place.remove ? <DsIconButton variant="plain" icon={place.deletes ? 'trash-2' : 'x'} iconSize={18} accessibilityLabel={place.deletes ? `${t('common.delete')}: ${place.label}` : t('filesGuide.takeOff', { name: place.label })} onPress={place.deletes ? run(place.remove) : place.remove} /> : undefined}
              testID={`files-place-${place.id}`}
            />
          ))}
        </DsRowGroup>
      ) : (
        <View style={{ paddingVertical: 12 }}>
          <DsText variant="body" align="center">
            {sheet?.empty ?? ''}
          </DsText>
        </View>
      )}
    </SheetFrame>
  );
});
