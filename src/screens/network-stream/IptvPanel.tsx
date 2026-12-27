import { memo, useMemo, useState } from 'react';
import { View } from 'react-native';

import { DsButton, DsButtonRow, DsRow, DsRowGroup, DsSearchField, DsText } from '@/design';
import { useTranslation } from '@/localization';
import { filterChannels, parseIptvPlaylist, type IptvChannel } from '@/player/extras/iptv';
import { parseNetworkStreamLink } from '@/player/engine/network-stream';
import { createStore } from '@/store/shared/create-store';
import { importTextFile } from '@/utils/text-file-export';

/** A channel list bigger than this is refused: it would not fit a phone's memory twice. */
const MAX_LIST_BYTES = 20 * 1024 * 1024;
const LOAD_TIMEOUT_MS = 20_000;
/** Rows drawn at once; the search finds the others. */
const SHOWN = 60;

/** The list last loaded, for as long as the app runs: like a typed stream link, it is never saved. */
const useChannels = createStore<{ channels: IptvChannel[] }>()(() => ({ channels: [] }));

async function fetchList(url: string): Promise<string> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), LOAD_TIMEOUT_MS);
  try {
    const response = await fetch(url, { signal: abort.signal });
    if (!response.ok || Number(response.headers.get('content-length') ?? 0) > MAX_LIST_BYTES) throw new Error('list');
    return await response.text();
  } finally {
    clearTimeout(timer);
  }
}

/** #674 IPTV M3U: the channels of the user's own list, from a link or a file; a tap plays one as a network stream. */
export const IptvPanel = memo(function IptvPanel({
  checking,
  problem,
  onPlay,
}: {
  /** The link of the channel being opened. */
  checking: string | null;
  /** Why the last one didn't open: said on its own row. */
  problem: { url: string; text: string } | null;
  onPlay: (channel: IptvChannel) => void;
}) {
  const { t } = useTranslation();
  const channels = useChannels((state) => state.channels);
  const [link, setLink] = useState('');
  const [query, setQuery] = useState('');
  const [state, setState] = useState<'idle' | 'loading' | 'empty' | 'failed'>('idle');
  const found = useMemo(() => filterChannels(channels, query), [channels, query]);

  const load = async (read: () => Promise<string | null>) => {
    setState('loading');
    try {
      const text = await read();
      if (text == null) {
        setState('idle');
        return;
      }
      const parsed = parseIptvPlaylist(text);
      setState(parsed.length > 0 ? 'idle' : 'empty');
      if (parsed.length > 0) {
        useChannels.setState({ channels: parsed });
        setQuery('');
      }
    } catch {
      setState('failed');
    }
  };
  const fromLink = () =>
    load(async () => {
      const parsed = parseNetworkStreamLink(link);
      if (!parsed.ok) throw new Error(parsed.reason);
      return fetchList(parsed.url);
    });
  const fromFile = () =>
    load(async () => {
      const picked = await importTextFile(['*/*'], MAX_LIST_BYTES);
      if (picked.status === 'cancelled') return null;
      if (picked.status !== 'picked') throw new Error(picked.status);
      return picked.text;
    });

  return (
    <View style={{ gap: 10 }}>
      <DsSearchField
        icon="link"
        value={link}
        onChangeText={setLink}
        placeholder={t('playerGuide.iptvHint')}
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="url"
        returnKeyType="go"
        onSubmitEditing={() => void fromLink()}
        accessibilityLabel={t('playerGuide.iptvHint')}
        actions={link ? [{ icon: 'x', accessibilityLabel: t('common.clearInput'), onPress: () => setLink('') }] : undefined}
        testID="iptv-link"
      />
      <DsButtonRow>
        <DsButton label={t(state === 'loading' ? 'common.loading' : 'playerGuide.iptvLoad')} flex disabled={state === 'loading' || !link.trim()} onPress={() => void fromLink()} testID="iptv-load" />
        <DsButton label={t('playerGuide.iptvFile')} variant="secondary" flex disabled={state === 'loading'} onPress={() => void fromFile()} testID="iptv-file" />
      </DsButtonRow>
      {state === 'empty' || state === 'failed' ? (
        <View accessibilityLiveRegion="polite">
          <DsText variant="rowSub" color="error" testID="iptv-error">
            {t(state === 'empty' ? 'playerGuide.iptvEmpty' : 'playerEngine.streamErrorNetwork')}
          </DsText>
        </View>
      ) : null}
      {channels.length === 0 ? (
        <DsText variant="rowSub">{t('playerGuide.iptvNone')}</DsText>
      ) : (
        <>
          <DsSearchField value={query} onChangeText={setQuery} placeholder={t('playerGuide.iptvFind')} accessibilityLabel={t('playerGuide.iptvFind')} testID="iptv-search" />
          <DsText variant="rowSub">{t('playerGuide.iptvCount', { count: found.length })}</DsText>
          <DsRowGroup testID="iptv-channels">
            {found.slice(0, SHOWN).map((channel, i) => (
              <DsRow
                key={`${i}-${channel.url}`}
                icon="tv"
                title={channel.name}
                subtitle={
                  checking === channel.url
                    ? t('playerEngine.streamChecking')
                    : problem?.url === channel.url
                      ? problem.text
                      : (channel.group ?? undefined)
                }
                disabled={checking != null && checking !== channel.url}
                onPress={() => onPlay(channel)}
                testID={`iptv-channel-${i}`}
              />
            ))}
          </DsRowGroup>
        </>
      )}
    </View>
  );
});
