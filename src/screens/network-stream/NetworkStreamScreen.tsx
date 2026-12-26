import * as Clipboard from 'expo-clipboard';
import { memo, useCallback, useMemo, useState } from 'react';
import { AccessibilityInfo, View } from 'react-native';

import { DsButton, DsButtonRow, DsSearchField, DsText } from '@/design';
import { GuideScreen, guideKey, useGuideInfo, type GuideBindings } from '@/guide';
import { useTranslation, type TranslationKey } from '@/localization';
import { navigation, routePaths } from '@/navigation';
import { parseNetworkStreamLink, type NetworkStreamLink, type NetworkStreamRefusal } from '@/player/engine/network-stream';
import { openNetworkStream } from '@/player/engine/network-stream.runtime';
import { requestStreamDownload } from '@/player/engine/stream-download-handoff';
import { STREAM_QUALITIES, setStreamQuality, useStreamQuality, type StreamQuality } from '@/player/engine/stream-quality';
import { streamCapLabel } from '@/player/engine/use-player-engine';
import { BUFFER_SIZES, setPlaybackExtras, usePlaybackExtras, type BufferSize } from '@/player/extras/playback-extras';
import { EngineChoiceSheet, type EngineChoice } from '@/screens/player/engine/EngineChoiceSheet';

import { IptvPanel } from './IptvPanel';

type LinkError = Exclude<NetworkStreamLink, { ok: true }>['reason'] | NetworkStreamRefusal;

const ERROR_KEYS: Record<LinkError, TranslationKey> = {
  empty: 'playerEngine.streamErrorEmpty',
  invalid: 'playerEngine.streamErrorInvalid',
  not_http: 'playerEngine.streamErrorNotHttp',
  youtube: 'playerEngine.streamErrorYoutube',
  drm: 'playerEngine.streamErrorDrm',
  blocked: 'playerEngine.streamErrorBlocked',
  not_media: 'playerEngine.streamErrorNotMedia',
  not_found: 'playerEngine.streamErrorNotFound',
  http: 'playerEngine.streamErrorHttp',
  network: 'playerEngine.streamErrorNetwork',
  unsupported: 'playerEngine.streamErrorUnsupported',
};

const BUFFER_LABELS: Record<BufferSize, TranslationKey> = {
  auto: 'playerGuide.bufferAuto',
  small: 'playerGuide.bufferSmall',
  large: 'playerGuide.bufferLarge',
};

/**
 * Guide screen 52 "Network stream" (P14): play a video link from the web without downloading it (#663), or a channel of
 * the user's own IPTV list (#674); then the stream quality cap (#670), the buffer (#669), and handing the link to the
 * downloader instead (#672). The link is never saved: it lives in this screen and, once playing, in memory for the
 * Player (no history, no library row).
 */
export const NetworkStreamScreen = memo(function NetworkStreamScreen() {
  const { t } = useTranslation();
  const quality = useStreamQuality();
  const [link, setLink] = useState('');
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<LinkError | null>(null);
  const [open, setOpen] = useState<'quality' | 'buffer' | null>(null);
  const [source, setSource] = useState<'link' | 'iptv'>('link');
  const { buffer } = usePlaybackExtras();
  const { info, sheet: infoSheet } = useGuideInfo();

  const fail = useCallback(
    (reason: LinkError) => {
      setError(reason);
      AccessibilityInfo.announceForAccessibility(t(ERROR_KEYS[reason]));
    },
    [t],
  );

  const changeLink = useCallback((text: string) => {
    setLink(text);
    setError(null);
  }, []);

  const play = useCallback(async (url: string) => {
    if (checking) {
      return;
    }
    const parsed = parseNetworkStreamLink(url);
    if (!parsed.ok) {
      fail(parsed.reason);
      return;
    }
    setChecking(true);
    setError(null);
    AccessibilityInfo.announceForAccessibility(t('playerEngine.streamChecking'));
    try {
      const plan = await openNetworkStream(parsed.url);
      if (!plan.ok) {
        fail(plan.reason);
      }
    } finally {
      setChecking(false);
    }
  }, [checking, fail, t]);

  const paste = useCallback(async () => {
    try {
      const text = (await Clipboard.getStringAsync()).trim();
      if (text) {
        changeLink(text);
        return;
      }
    } catch {
      // Falls through to the message.
    }
    AccessibilityInfo.announceForAccessibility(t('playerEngine.streamClipboardEmpty'));
    setError(null);
  }, [changeLink, t]);

  const downloadInstead = useCallback(() => {
    const parsed = parseNetworkStreamLink(link);
    if (!parsed.ok) {
      fail(parsed.reason);
      return;
    }
    requestStreamDownload({ url: parsed.url, referer: null });
    navigation.navigate(routePaths.downloads);
  }, [fail, link]);

  const qualityChoices = useMemo<EngineChoice<StreamQuality>[]>(
    () =>
      STREAM_QUALITIES.map((value) => ({
        value,
        label: streamCapLabel(t, value),
        subtitle:
          value === 'auto'
            ? t('playerEngine.streamQualityAutoSub')
            : value === 'saver'
              ? t('playerEngine.streamQualitySaverSub')
              : undefined,
      })),
    [t],
  );

  const selectQuality = useCallback((value: StreamQuality) => {
    setStreamQuality(value);
    setOpen(null);
  }, []);

  const bindings: GuideBindings<52> = {
    f663: { onPress: () => setSource('link'), selected: source === 'link' },
    f674: { onPress: () => setSource('iptv'), selected: source === 'iptv' },
    f666: { onPress: info('f666', 'playerGuide.networkAccess', { label: 'playerGuide.openAdd', run: () => navigation.navigate(routePaths.downloadsAdd) }) },
    f670: { onPress: () => setOpen('quality'), value: streamCapLabel(t, quality), testID: 'network-stream-quality' },
    f669: { onPress: () => setOpen('buffer'), value: t(BUFFER_LABELS[buffer]) },
    f672: { onPress: downloadInstead, note: t('playerEngine.streamDownloadInsteadSub'), testID: 'network-stream-download' },
  };

  const errorLine = error ? (
    <View accessibilityLiveRegion="polite">
      <DsText variant="rowSub" color="error" testID="network-stream-error">
        {t(ERROR_KEYS[error])}
      </DsText>
    </View>
  ) : null;

  const linkPanel = (
    <View style={{ gap: 10 }}>
      <DsSearchField
        icon="link"
        value={link}
        onChangeText={changeLink}
        placeholder={t('playerEngine.streamPlaceholder')}
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="url"
        returnKeyType="go"
        onSubmitEditing={() => void play(link)}
        accessibilityLabel={t('playerEngine.streamLinkA11y')}
        actions={link ? [{ icon: 'x', accessibilityLabel: t('common.clearInput'), onPress: () => changeLink('') }] : undefined}
        testID="network-stream-link"
      />
      {errorLine}
      <DsButtonRow>
        <DsButton
          label={t('playerEngine.streamPaste')}
          variant="secondary"
          icon="clipboard"
          flex
          onPress={() => void paste()}
          testID="network-stream-paste"
        />
        <DsButton
          label={checking ? t('playerEngine.streamChecking') : t('playerEngine.streamPlay')}
          icon="play"
          flex
          disabled={checking}
          onPress={() => void play(link)}
          testID="network-stream-play"
        />
      </DsButtonRow>
      <DsText variant="rowSub" testID="network-stream-formats">
        {t('playerEngine.streamFormats')}
      </DsText>
    </View>
  );

  return (
    <GuideScreen
      screen={52}
      bindings={bindings}
      subtitle={t('playerEngine.streamSubtitle')}
      under={{
        hOpen:
          source === 'link' ? (
            linkPanel
          ) : (
            <View style={{ gap: 10 }}>
              {errorLine}
              <IptvPanel onPlay={(url) => void play(url)} />
            </View>
          ),
      }}
      testID="network-stream-screen">
      {infoSheet}
      <EngineChoiceSheet
        visible={open === 'quality'}
        title={t(guideKey('f670'))}
        subtitle={t('playerEngine.streamQualitySubtitle')}
        choices={qualityChoices}
        selected={quality}
        onSelect={selectQuality}
        onClose={() => setOpen(null)}
        testID="network-stream-quality-sheet"
      />
      <EngineChoiceSheet
        visible={open === 'buffer'}
        title={t(guideKey('f669'))}
        subtitle={t('playerGuide.bufferSize')}
        choices={BUFFER_SIZES.map((value) => ({ value, label: t(BUFFER_LABELS[value]) }))}
        selected={buffer}
        onSelect={(value) => {
          setPlaybackExtras({ buffer: value });
          setOpen(null);
        }}
        onClose={() => setOpen(null)}
        testID="network-stream-buffer-sheet"
      />
    </GuideScreen>
  );
});
