import { Image } from 'expo-image';
import { memo, useMemo } from 'react';
import { StyleSheet, View, type AccessibilityActionEvent } from 'react-native';

import { useTabSound } from '@/browser/tab-sound/components/TabSoundButton';
import { tabAudio } from '@/browser/tab-sound/tab-audio.service';
import type { BrowserTab } from '@/browser/tabs/types';
import { isBrowserHomeUrl } from '@/browser/utils';
import { Pressable } from '@/components/base/Pressable';
import { DsIcon, DsText, ds } from '@/design';
import { useTheme } from '@/hooks/use-theme';
import { useTranslation } from '@/localization';
import { useSettingsStore } from '@/store/settings';

import { useTabSnapshot } from './TabCard';
import { tabDisplaySite, tabDisplayTitle } from './tab-display';

const CLOSE_WIDTH = 38;
const GROUP_STRIP = 4;

/** Two lines of text (title, site) above a preview about as tall as the card is wide. */
export function tabPreviewCardHeight(width: number, fontScale: number): number {
  return Math.round(30 * Math.max(1, fontScale) + 14 + width * 0.98);
}

export type TabPreviewCardProps = {
  tab: BrowserTab;
  active: boolean;
  /** Its page is unloaded; it loads again when the tab is opened. */
  sleeping: boolean;
  groupName: string | null;
  groupColor: string | null;
  /** The grid moves the card on hold and drag, and opens the options on a hold without a move. */
  dragEnabled: boolean;
  canMoveUp: boolean;
  canMoveDown: boolean;
  onSelect: (tabId: string) => void;
  onClose: (tabId: string) => void;
  onOptions: (tabId: string) => void;
  onMoveBy: (tabId: string, delta: -1 | 1) => void;
};

/**
 * One tab on the Tabs screen, as other browsers draw it: the title and site with an ✕, over a picture of the page big
 * enough to know it by. The marks on the picture say it is pinned, asleep, in a group or playing sound (tap to mute).
 */
export const TabPreviewCard = memo(function TabPreviewCard({
  tab,
  active,
  sleeping,
  groupName,
  groupColor,
  dragEnabled,
  canMoveUp,
  canMoveDown,
  onSelect,
  onClose,
  onOptions,
  onMoveBy,
}: TabPreviewCardProps) {
  const theme = useTheme();
  const { t, rtl } = useTranslation();
  const snapshot = useTabSnapshot(tab.id);
  const previews = useSettingsStore((s) => s.tabPreviews !== false);
  const showSound = useSettingsStore((s) => s.tabAudioIndicator !== false);
  const sound = useTabSound(tab.id);
  const title = tabDisplayTitle(tab, t);
  const site = tabDisplaySite(tab, t);
  const home = isBrowserHomeUrl(tab.url);

  const label = [
    t('lightTabs.tileA11y', { title, site }),
    tab.pinned ? t('browserTabs.pinned') : null,
    groupName,
    sound.muted ? t('browserTabSound.muted') : sound.playing ? t('browserTabSound.playing') : null,
    sleeping ? t('lightTabs.sleeping') : null,
    active ? t('browser.tabActiveA11y') : null,
  ]
    .filter(Boolean)
    .join('. ');

  // A drag can't be done with a screen reader: the same moves (and the options) as actions.
  const actions = useMemo(
    () => [
      { name: 'longpress', label: t('browserTabs.menuA11y') },
      ...(canMoveUp ? [{ name: 'moveUp', label: t('browserTabs.moveUp') }] : []),
      ...(canMoveDown ? [{ name: 'moveDown', label: t('browserTabs.moveDown') }] : []),
      { name: 'close', label: t('browserTabs.closeTab') },
    ],
    [canMoveDown, canMoveUp, t],
  );
  const handleAction = (event: AccessibilityActionEvent) => {
    const { actionName } = event.nativeEvent;
    if (actionName === 'moveUp') onMoveBy(tab.id, -1);
    else if (actionName === 'moveDown') onMoveBy(tab.id, 1);
    else if (actionName === 'longpress') onOptions(tab.id);
    else if (actionName === 'close') onClose(tab.id);
  };

  const select = () => onSelect(tab.id);
  const hold = dragEnabled ? undefined : () => onOptions(tab.id);
  const mark = {
    flexDirection: rtl.rowDirection,
    alignItems: 'center',
    gap: 4,
    height: 24,
    maxWidth: '100%',
    paddingHorizontal: 7,
    borderRadius: 12,
    backgroundColor: theme.colors.card,
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
  } as const;

  return (
    <View
      testID={`browser-tab-tile-${tab.id.slice(0, 8)}`}
      style={{
        flex: 1,
        borderRadius: ds.radius.tile,
        borderWidth: active ? 2 : 1,
        borderColor: active ? theme.colors.primary : theme.colors.cardBorder,
        backgroundColor: theme.colors.card,
        overflow: 'hidden',
      }}>
      <View style={{ flexDirection: rtl.rowDirection, alignItems: 'center' }}>
        {/* The picture below is the card's one button for a screen reader; the title is only a bigger target. */}
        <Pressable
          onPress={select}
          onLongPress={hold}
          accessible={false}
          importantForAccessibility="no-hide-descendants"
          style={{ flex: 1, minWidth: 0, paddingVertical: 7, paddingLeft: rtl.isRtl ? 0 : 10, paddingRight: rtl.isRtl ? 10 : 0 }}>
          <DsText variant="tile" color={active ? 'primary' : 'textPrimary'} numberOfLines={1}>
            {title}
          </DsText>
          <DsText variant="tabLabel" color="textSecondary" numberOfLines={1}>
            {site}
          </DsText>
        </Pressable>
        <Pressable
          testID={`browser-tab-close-${tab.id.slice(0, 8)}`}
          accessibilityRole="button"
          accessibilityLabel={t('browserTabs.closeTabA11y', { title })}
          onPress={() => onClose(tab.id)}
          hitSlop={{ top: 4, bottom: 4 }}
          style={{ width: CLOSE_WIDTH, minHeight: 42, alignItems: 'center', justifyContent: 'center' }}>
          <DsIcon name="x" size={17} color="textSecondary" strokeWidth={2} />
        </Pressable>
      </View>

      <Pressable
        accessibilityRole="button"
        accessibilityState={{ selected: active }}
        accessibilityLabel={label}
        accessibilityHint={dragEnabled ? t('browserTabs.tileHint') : t('browserTabs.cardHintNoDrag')}
        accessibilityActions={actions}
        onAccessibilityAction={handleAction}
        onPress={select}
        onLongPress={hold}
        style={{ flex: 1, backgroundColor: theme.colors.background, alignItems: 'center', justifyContent: 'center' }}>
        {previews && snapshot && !home ? (
          <Image
            source={{ uri: snapshot.uri, cacheKey: `${tab.id}-${snapshot.takenAt}` }}
            cachePolicy="memory"
            contentFit="cover"
            contentPosition="top"
            style={StyleSheet.absoluteFill}
            accessible={false}
          />
        ) : (
          <View style={{ alignItems: 'center', gap: 8, paddingHorizontal: 10 }}>
            <DsIcon name={home ? 'house' : 'globe'} size={26} color="primary" strokeWidth={ds.stroke.row} />
            {home || !previews ? null : (
              <DsText variant="tabLabel" color="textSecondary" align="center" numberOfLines={2}>
                {t('browserTabs.noPreview')}
              </DsText>
            )}
          </View>
        )}
        {groupColor ? <View style={[styles.strip, { backgroundColor: groupColor }]} /> : null}
      </Pressable>

      <View pointerEvents="box-none" style={[styles.marks, { flexDirection: rtl.rowDirection }]}>
        <View pointerEvents="none" style={{ flex: 1, flexDirection: rtl.rowDirection, flexWrap: 'wrap', gap: 4 }}>
          {tab.pinned ? (
            <View style={mark}>
              <DsIcon name="pin" size={12} color="primary" strokeWidth={2} />
            </View>
          ) : null}
          {groupName && groupColor ? (
            <View style={mark}>
              <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: groupColor }} />
              <DsText variant="tabLabel" color="textPrimary" numberOfLines={1} style={{ flexShrink: 1 }}>
                {groupName}
              </DsText>
            </View>
          ) : null}
          {sleeping ? (
            <View style={mark}>
              <DsIcon name="moon" size={12} color="textPrimary" strokeWidth={2} />
              <DsText variant="tabLabel" color="textPrimary" numberOfLines={1} style={{ flexShrink: 1 }}>
                {t('lightTabs.sleeping')}
              </DsText>
            </View>
          ) : null}
        </View>
        {showSound && (sound.playing || sound.muted) ? (
          <Pressable
            testID={`tab-sound-${tab.id.slice(0, 8)}`}
            accessibilityRole="button"
            accessibilityLabel={t(sound.muted ? 'browserTabSound.unmuteA11y' : 'browserTabSound.muteA11y', { title })}
            accessibilityState={{ checked: sound.muted }}
            onPress={() => tabAudio.setMuted(tab.id, !sound.muted)}
            hitSlop={8}
            style={[mark, { width: 32, height: 32, borderRadius: 16, paddingHorizontal: 0, justifyContent: 'center' }]}>
            <DsIcon name={sound.muted ? 'volume-x' : 'volume-2'} size={16} color={sound.muted ? 'textSecondary' : 'primary'} strokeWidth={2} />
          </Pressable>
        ) : null}
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  strip: { position: 'absolute', top: 0, left: 0, right: 0, height: GROUP_STRIP },
  marks: { position: 'absolute', left: 6, right: 6, bottom: 6, alignItems: 'flex-end', gap: 4 },
});
