import { memo, useEffect, useMemo, useState } from 'react';
import { FlatList } from 'react-native';

import { Box } from '@/components/base/Box';
import { Text } from '@/components/base/Text';
import { EmptyState } from '@/components/common/EmptyState';
import { SafeAreaScreen } from '@/components/common/SafeAreaScreen';
import { ScreenHeader } from '@/components/headers/ScreenHeader';
import { SearchField } from '@/components/inputs/SearchField';
import { HighlightRow } from '@/browser/highlights/components/HighlightsHost';
import { matchesHighlightQuery } from '@/browser/highlights/highlights-core';
import { listAllHighlights, useHighlightsVersion } from '@/browser/highlights/highlights.service';
import { openInTab } from '@/browser/services/pasted-link.service';
import { useTheme } from '@/hooks/use-theme';
import { foldSearchText } from '@/utils/search-text';
import { useTranslation } from '@/localization';
import { navigation } from '@/navigation';
import type { Highlight } from '@/storage/repositories/annotate.repository';

/** B23 #261 — every highlight of this profile: search, share, delete, open the page. */
export const HighlightsScreen = memo(function HighlightsScreen() {
  const theme = useTheme();
  const { t, rtl } = useTranslation();
  const changes = useHighlightsVersion();
  const [query, setQuery] = useState('');
  const [all, setAll] = useState<Highlight[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    void listAllHighlights().then((list) => {
      if (!cancelled) setAll(list);
    });
    return () => {
      cancelled = true;
    };
  }, [changes]);

  const shown = useMemo(() => (all ?? []).filter((h) => matchesHighlightQuery(h, query, foldSearchText)), [all, query]);

  return (
    <SafeAreaScreen
      testID="highlights-screen"
      padded={false}
      edges={['top', 'left', 'right', 'bottom']}
      style={{ backgroundColor: theme.colors.background }}>
      <ScreenHeader title={t('browserAnnotate.allTitle')} showBack onBackPress={() => navigation.back()} />
      <Box px={16} py={8}>
        <SearchField value={query} onChangeText={setQuery} onSearch={() => undefined} placeholder={t('browserAnnotate.search')} testID="highlights-search" />
      </Box>
      <FlatList
        data={shown}
        keyExtractor={(h) => h.id}
        contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 24, gap: 8 }}
        ListEmptyComponent={
          !all ? null : query.trim() ? (
            <Text variant="bodySmall" color="textSecondary" style={{ textAlign: rtl.textAlign, paddingVertical: 24 }}>
              {t('browserAnnotate.noMatches')}
            </Text>
          ) : (
            <EmptyState icon="marker" title={t('browserAnnotate.allEmpty')} description={t('browserAnnotate.allEmptyHint')} />
          )
        }
        renderItem={({ item }) => (
          <HighlightRow
            highlight={item}
            onOpen={() => {
              navigation.returnToBrowser();
              openInTab(item.pageUrl);
            }}
          />
        )}
      />
    </SafeAreaScreen>
  );
});
