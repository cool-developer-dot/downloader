import { memo, useMemo } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { DsIcon, DsText, isDsIconName, type DsIconName } from '@/design';
import { useTheme } from '@/hooks/use-theme';
import { useRtl, useTranslation, type TranslationKey } from '@/localization';
import { END_OF_PLAYBACK_ACTIONS, type EndOfPlaybackAction } from '@/player/end-of-playback';
import { playerOptions, type PlayerOptionContext } from '@/player/options';
import { endOfPlaybackLabel } from '@/player/repeat-labels';
import { useTourBlocker } from '@/tour/tour-store';

/** One icon in the panel: a registered option (src/player/options) by id, or one of the panel's own actions. */
type PanelItem =
  | { kind: 'option'; optionId: string; icon: DsIconName; label?: TranslationKey }
  | { kind: 'subtitles'; icon: DsIconName; label: TranslationKey };

type PanelGroup = { title: TranslationKey | null; items: readonly PanelItem[] };

/**
 * What the panel shows, in this order. Everything here is one tap; the other options (subtitle files and style, seek
 * interval, gestures, headset keys, limits, tools…) stay one tap further, under "All settings". An option the video
 * can't use (a stream-only row on a file, say) is left out.
 */
const PANEL_GROUPS: readonly PanelGroup[] = [
  {
    title: null,
    items: [
      { kind: 'option', optionId: 'p17.audioTrack', icon: 'music' },
      { kind: 'subtitles', icon: 'captions', label: 'videoPlayer.sectionSubtitles' },
      { kind: 'option', optionId: 'p17.audioOnly', icon: 'headphones' },
      { kind: 'option', optionId: 'p6.queue', icon: 'list' },
      { kind: 'option', optionId: 'p10.screenshot', icon: 'camera' },
      { kind: 'option', optionId: 'p9.addBookmark', icon: 'bookmark' },
      { kind: 'option', optionId: 'p7.addToPlaylist', icon: 'list-checks' },
      { kind: 'option', optionId: 'design.videoTools', icon: 'scissors' },
    ],
  },
  {
    title: 'videoPlayer.panelPlayOptions',
    items: [
      { kind: 'option', optionId: 'p16.speed', icon: 'gauge' },
      { kind: 'option', optionId: 'p5.abRepeat', icon: 'repeat' },
      { kind: 'option', optionId: 'p18.sleepTimer', icon: 'timer' },
      { kind: 'option', optionId: 'p19.equalizer', icon: 'sliders-horizontal' },
      { kind: 'option', optionId: 'p1.jumpToTime', icon: 'clock' },
      { kind: 'option', optionId: 'p1.frameByFrame', icon: 'film' },
      { kind: 'option', optionId: 'p19.nightMode', icon: 'moon' },
      { kind: 'option', optionId: 'p6.shuffle', icon: 'shuffle' },
    ],
  },
  {
    title: 'videoPlayer.sectionVideo',
    items: [
      { kind: 'option', optionId: 'p2.aspectRatio', icon: 'sliders-vertical' },
      { kind: 'option', optionId: 'p2.mirrorFlip', icon: 'flip-horizontal-2' },
      { kind: 'option', optionId: 'p1.orientation', icon: 'rotate-cw' },
      { kind: 'option', optionId: 'p14.streamQuality', icon: 'tv' },
      { kind: 'option', optionId: 'p2.infoOverlay', icon: 'info' },
    ],
  },
];

/** The ids the panel shows (for tests and the "All settings" list). */
export const PLAYER_PANEL_OPTION_IDS: readonly string[] = PANEL_GROUPS.flatMap((group) =>
  group.items.flatMap((item) => (item.kind === 'option' ? [item.optionId] : [])),
);

export type PlayerSettingsPanelProps = {
  visible: boolean;
  /** What the options read and act on (the same context as the full options list). */
  context: PlayerOptionContext;
  /** Landscape: a panel along the end edge; portrait: a sheet from the bottom. */
  landscape: boolean;
  endAction: EndOfPlaybackAction;
  /** Auto Play Next is on: the video that ends is followed by the next one, so "Stop" would be wrong. */
  autoPlayNext: boolean;
  onSelectEndAction: (action: EndOfPlaybackAction) => void;
  /** Subtitles: the Subtitles page (tracks, file, style). */
  onOpenSubtitles: () => void;
  /** Every option, as the full list. */
  onOpenAllSettings: () => void;
  onClose: () => void;
};

type ShownItem = {
  key: string;
  icon: DsIconName;
  label: string;
  value: string | null;
  active: boolean;
  enabled: boolean;
  /** A switch: flips with the panel left open. Otherwise the panel closes first. */
  toggle: boolean;
  run: () => void;
};

/**
 * ⋮ on the video: the player's settings inside the player, dark over the picture. Common options are icons in three
 * groups (an on / off option shows filled while on), then "When the video ends", then "All settings" for the rest.
 * The rows come from the options registry, so each acts exactly as it does in the full list.
 */
export const PlayerSettingsPanel = memo(function PlayerSettingsPanel({
  visible,
  context,
  landscape,
  endAction,
  autoPlayNext,
  onSelectEndAction,
  onOpenSubtitles,
  onOpenAllSettings,
  onClose,
}: PlayerSettingsPanelProps) {
  const theme = useTheme();
  const rtl = useRtl();
  const insets = useSafeAreaInsets();
  const window = useWindowDimensions();
  const { t } = useTranslation();

  useTourBlocker(visible);

  const groups = useMemo(() => {
    if (!visible) {
      return [];
    }
    const views = new Map(
      playerOptions
        .sections(context)
        .flatMap((section) => section.rows)
        .map((view) => [view.row.id, view] as const),
    );
    const closeThen = (action: () => void) => () => {
      onClose();
      requestAnimationFrame(action);
    };
    return PANEL_GROUPS.map((group) => ({
      title: group.title,
      items: group.items.flatMap((item): ShownItem[] => {
        if (item.kind === 'subtitles') {
          const on = context.subtitles.label != null;
          return [
            {
              key: 'subtitles',
              icon: item.icon,
              label: t(item.label),
              value: null,
              active: on,
              enabled: true,
              toggle: false,
              run: closeThen(onOpenSubtitles),
            },
          ];
        }
        const view = views.get(item.optionId);
        if (!view) {
          return [];
        }
        const icon = isDsIconName(item.icon) ? item.icon : (view.row.icon as DsIconName);
        const isToggle = view.toggle != null;
        return [
          {
            key: item.optionId,
            icon,
            label: t((item.label ?? view.row.label) as TranslationKey),
            value: isToggle ? null : view.value,
            active: view.toggle === true,
            enabled: view.enabled,
            toggle: isToggle,
            run: isToggle ? () => view.row.onPress(context) : closeThen(() => view.row.onPress(context)),
          },
        ];
      }),
    })).filter((group) => group.items.length > 0);
  }, [context, onClose, onOpenSubtitles, t, visible]);

  if (!visible) {
    return null;
  }

  const panelWidth = landscape ? Math.min(460, Math.round(window.width * 0.5)) : window.width;
  const columns = 4;
  const sidePad = 16;
  const cellWidth = Math.floor((panelWidth - sidePad * 2 - (landscape ? insets.right : 0)) / columns);

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <View style={[styles.root, landscape ? styles.rootLandscape : styles.rootPortrait]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('videoPlayer.panelClose')}
          onPress={onClose}
          style={[StyleSheet.absoluteFill, styles.scrim]}
          testID="player-panel-scrim"
        />
        <View
          testID="player-settings-panel"
          style={[
            styles.panel,
            landscape
              ? { width: panelWidth, height: '100%', paddingTop: insets.top + 12, paddingRight: insets.right }
              : {
                  width: panelWidth,
                  maxHeight: Math.round(window.height * 0.72),
                  paddingBottom: insets.bottom + 8,
                  borderTopLeftRadius: 20,
                  borderTopRightRadius: 20,
                },
          ]}>
          <View style={[styles.titleRow, { flexDirection: rtl.rowDirection }]}>
            <DsText variant="cardTitle" color="#FFFFFF" accessibilityRole="header">
              {t('videoPlayer.panelTitle')}
            </DsText>
            <Pressable
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel={t('videoPlayer.panelClose')}
              hitSlop={10}
              style={styles.closeButton}
              testID="player-panel-close">
              <DsIcon name="x" size={22} color="#FFFFFF" />
            </Pressable>
          </View>
          <ScrollView
            contentContainerStyle={{ paddingHorizontal: sidePad, paddingBottom: 12 }}
            showsVerticalScrollIndicator={false}>
            {groups.map((group, groupIndex) => (
              <View key={group.title ?? `group-${groupIndex}`} style={groupIndex > 0 ? styles.groupGap : null}>
                {group.title ? (
                  <DsText variant="section" color="rgba(255,255,255,0.7)" style={styles.groupTitle}>
                    {t(group.title)}
                  </DsText>
                ) : null}
                <View style={[styles.grid, { flexDirection: rtl.rowDirection }]}>
                  {group.items.map((item) => (
                    <Pressable
                      key={item.key}
                      onPress={item.run}
                      disabled={!item.enabled}
                      accessibilityRole={item.toggle ? 'switch' : 'button'}
                      accessibilityState={item.toggle ? { checked: item.active, disabled: !item.enabled } : { disabled: !item.enabled }}
                      accessibilityLabel={item.value ? `${item.label}, ${item.value}` : item.label}
                      style={({ pressed }) => [
                        styles.cell,
                        { width: cellWidth, opacity: item.enabled ? (pressed ? 0.6 : 1) : 0.4 },
                      ]}
                      testID={`player-panel-${item.key}`}>
                      <View
                        style={[
                          styles.iconCircle,
                          item.active ? { backgroundColor: theme.colors.primary, borderColor: theme.colors.primary } : null,
                        ]}>
                        <DsIcon name={item.icon} size={22} color="#FFFFFF" />
                      </View>
                      <DsText variant="rowSub" color="#FFFFFF" align="center" numberOfLines={2}>
                        {item.label}
                      </DsText>
                      {item.value ? (
                        <DsText variant="rowSub" color="rgba(255,255,255,0.65)" align="center" numberOfLines={1}>
                          {item.value}
                        </DsText>
                      ) : null}
                    </Pressable>
                  ))}
                </View>
              </View>
            ))}

            <View style={styles.groupGap}>
              <DsText variant="section" color="rgba(255,255,255,0.7)" style={styles.groupTitle}>
                {t('videoPlayer.endOfPlayback')}
              </DsText>
              <View style={[styles.segment, { flexDirection: rtl.rowDirection }]} accessibilityRole="radiogroup" testID="player-panel-end-action">
                {END_OF_PLAYBACK_ACTIONS.map((action) => {
                  const selected = action === endAction;
                  return (
                    <Pressable
                      key={action}
                      onPress={() => onSelectEndAction(action)}
                      accessibilityRole="radio"
                      accessibilityState={{ selected }}
                      style={[styles.segmentItem, selected ? { backgroundColor: theme.colors.primary } : null]}
                      testID={`player-panel-end-${action}`}>
                      <DsText variant="chip" color="#FFFFFF" align="center" numberOfLines={1}>
                        {action === 'stop' && autoPlayNext ? t('videoPlayer.endPlayNext') : endOfPlaybackLabel(t, action)}
                      </DsText>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            <Pressable
              onPress={() => {
                onClose();
                requestAnimationFrame(onOpenAllSettings);
              }}
              accessibilityRole="button"
              accessibilityHint={t('videoPlayer.panelAllSettingsHint')}
              style={({ pressed }) => [styles.allSettings, { flexDirection: rtl.rowDirection }, pressed ? { opacity: 0.6 } : null]}
              testID="player-panel-all-settings">
              <DsIcon name="settings" size={20} color="#FFFFFF" />
              <DsText variant="body" color="#FFFFFF" style={styles.allSettingsLabel}>
                {t('videoPlayer.panelAllSettings')}
              </DsText>
              <DsIcon name="chevron-right" size={20} color="rgba(255,255,255,0.7)" />
            </Pressable>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
});

const styles = StyleSheet.create({
  root: { flex: 1 },
  rootLandscape: { flexDirection: 'row', justifyContent: 'flex-end' },
  rootPortrait: { justifyContent: 'flex-end' },
  scrim: { backgroundColor: 'rgba(0,0,0,0.35)' },
  panel: { backgroundColor: 'rgba(18,18,20,0.96)' },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 8,
  },
  closeButton: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  groupGap: { marginTop: 14 },
  groupTitle: { marginBottom: 8, marginHorizontal: 4 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 12 },
  cell: { alignItems: 'center', gap: 6, paddingHorizontal: 2 },
  iconCircle: {
    width: 50,
    height: 50,
    borderRadius: 25,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.45)',
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
  segment: {
    flexDirection: 'row',
    borderRadius: 24,
    backgroundColor: 'rgba(255,255,255,0.12)',
    padding: 4,
    gap: 4,
  },
  segmentItem: { flex: 1, minHeight: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  allSettings: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginTop: 18,
    minHeight: 52,
    paddingHorizontal: 14,
    borderRadius: 14,
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
  allSettingsLabel: { flex: 1 },
});
