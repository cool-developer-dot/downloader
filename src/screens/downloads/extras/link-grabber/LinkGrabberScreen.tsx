import { useFocusEffect } from 'expo-router';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View } from 'react-native';

import { readActivePageFiles } from '@/browser/services/read-page-files';
import { selectCurrentUrl, useBrowserStore } from '@/browser/stores';
import { isValidBrowserPageUrl } from '@/browser/utils/url';
import { Pressable } from '@/components/base/Pressable';
import { ds, DsButton, DsButtonRow, DsCard, DsChip, DsChipRow, DsIcon, DsRow, DsRowGroup, DsText } from '@/design';
import { GuideScreen, type GuideBindings } from '@/guide';
import { useTheme } from '@/hooks/use-theme';
import { useTranslation } from '@/localization';
import type { TranslationKey } from '@/localization/types';
import { navigation, routePaths } from '@/navigation';
import { batchAddPrefill } from '@/screens/batch-add/batch-add-prefill';
import { siteGrabberPath } from '@/screens/site-grabber/route';
import { WATCHED_LINKS_ROUTE } from '@/screens/watched-links/route';

import { toast } from '../shared/toast';

import {
  applyRules,
  FILE_EXTENSIONS,
  LINK_FILTERS,
  linkFileName,
  linkHost,
  matchesFilter,
  mergeLinks,
  pageHostPath,
  type LinkFilter,
  type LinkRules,
} from './link-grabber-model';
import { PatternModal } from './PatternModal';
import { RulesModal } from './RulesModal';

type ScanStatus = 'scanning' | 'done' | 'failed' | 'no-page';

const FILTER_LABELS: Record<LinkFilter, TranslationKey> = {
  all: 'downloads.filterAll',
  video: 'lightLinkGrabber.video',
  audio: 'filesTab.audio',
  docs: 'filesTab.docs',
  images: 'filesTab.images',
};

/** The design's selected / unselected tile in a link row's icon place. */
const CheckTile = memo(function CheckTile({ checked }: { checked: boolean }) {
  const theme = useTheme();
  return (
    <View
      style={{
        width: ds.size.iconTile,
        height: ds.size.iconTile,
        borderRadius: ds.radius.iconTile,
        backgroundColor: theme.colors.accentSoft,
        alignItems: 'center',
        justifyContent: 'center',
      }}>
      <DsIcon name={checked ? 'check' : 'square'} size={ds.size.rowIcon} color="primary" strokeWidth={ds.stroke.row} />
    </View>
  );
});

/**
 * Guide screen 43 "Link grabber": Page Link Grabber (#484) reads the page in the browser's active tab; pattern
 * downloads (#485), the site grabber (#486), feeds and watched links (#363 / #362) and the include / exclude rules
 * (#505). The links it found follow, filtered by chips, and go to Batch Add (#292) as a prefill.
 */
export const LinkGrabberScreen = memo(function LinkGrabberScreen() {
  const { t } = useTranslation();
  const currentUrl = useBrowserStore(selectCurrentUrl);
  const [status, setStatus] = useState<ScanStatus>('scanning');
  const [links, setLinks] = useState<string[]>([]);
  const [selected, setSelected] = useState<Record<string, true>>({});
  const [filter, setFilter] = useState<LinkFilter>('all');
  const [pattern, setPattern] = useState('');
  const [rules, setRules] = useState<LinkRules>({ include: '', exclude: '' });
  const [patternOpen, setPatternOpen] = useState(false);
  const [rulesOpen, setRulesOpen] = useState(false);
  /** The page whose links are shown, and the scan that may still fill them in. */
  const scanned = useRef<string | null>(null);
  const run = useRef(0);

  const scan = useCallback(async () => {
    const url = useBrowserStore.getState().currentUrl;
    run.current += 1;
    const mine = run.current;
    if (url !== scanned.current) {
      setLinks([]);
      setSelected({});
    }
    scanned.current = url;
    if (!isValidBrowserPageUrl(url)) {
      setStatus('no-page');
      return;
    }
    setStatus('scanning');
    const found = await readActivePageFiles(FILE_EXTENSIONS);
    if (mine !== run.current) {
      return;
    }
    if (found == null) {
      // Asked again the next time the screen opens.
      scanned.current = null;
      setStatus('failed');
      return;
    }
    setLinks(found);
    setSelected(Object.fromEntries(found.map((link) => [link, true])));
    setStatus('done');
  }, []);

  // The screen stays open under the Browser tab: back on it with another page in the browser, that page is read.
  useFocusEffect(
    useCallback(() => {
      if (scanned.current === null || scanned.current !== currentUrl) void scan();
    }, [currentUrl, scan]),
  );
  useEffect(
    () => () => {
      run.current += 1;
    },
    [],
  );

  const visible = useMemo(() => applyRules(links, rules).filter((url) => matchesFilter(url, filter)), [filter, links, rules]);
  /** Only what the list shows: a link the rules or the chip leave out isn't added behind the user's back. */
  const selectedLinks = useMemo(() => visible.filter((url) => selected[url]), [selected, visible]);

  const toggle = useCallback((url: string) => {
    setSelected((current) => {
      const next = { ...current };
      if (next[url]) {
        delete next[url];
      } else {
        next[url] = true;
      }
      return next;
    });
  }, []);

  const selectShown = useCallback(
    (on: boolean) => {
      setSelected((current) => {
        const next = { ...current };
        for (const url of visible) {
          if (on) next[url] = true;
          else delete next[url];
        }
        return next;
      });
    },
    [visible],
  );

  const addPattern = useCallback(
    (used: string, added: string[]) => {
      setPattern(used);
      setLinks((current) => mergeLinks(current, added));
      setSelected((current) => ({ ...current, ...Object.fromEntries(added.map((link) => [link, true] as const)) }));
      toast(added.length === 1 ? t('lightLinkGrabber.patternAddedOne') : t('lightLinkGrabber.patternAddedOther', { count: added.length }));
    },
    [t],
  );

  const addSelected = useCallback(() => {
    if (selectedLinks.length === 0) {
      return;
    }
    batchAddPrefill.set(selectedLinks.join('\n'));
    navigation.push(routePaths.batchAdd);
  }, [selectedLinks]);

  const countLine =
    status === 'scanning'
      ? t('lightLinkGrabber.scanning')
      : status === 'no-page'
        ? t('lightLinkGrabber.noPage')
        : status === 'failed'
          ? t('lightLinkGrabber.pageFailed')
          : links.length === 1
            ? t('lightLinkGrabber.linksFoundOne')
            : t('lightLinkGrabber.linksFoundOther', { count: links.length });
  // P4 #363 feeds live with the watched links (P3); P5 #486 saves the site the page belongs to.
  const openFeeds = useCallback(() => navigation.push(WATCHED_LINKS_ROUTE), []);
  const openSiteGrabber = useCallback(() => navigation.push(siteGrabberPath(status === 'no-page' ? null : currentUrl)), [currentUrl, status]);
  const pageTitle = status === 'no-page' ? '—' : pageHostPath(currentUrl) || '—';

  const bindings: GuideBindings<43> = {
    f484: { onPress: () => void scan(), disabled: status === 'scanning', hint: t('lightLinkGrabber.rescanA11y'), testID: 'link-grabber-scan' },
    f485: { onPress: () => setPatternOpen(true), selected: Boolean(pattern), testID: 'link-grabber-pattern' },
    f486: { onPress: openSiteGrabber, hint: t('siteGrabber.rowHint'), testID: 'link-grabber-site' },
    f363: { onPress: openFeeds, hint: t('watchedLinks.rowHint'), testID: 'link-grabber-rss' },
    f362: { onPress: openFeeds, hint: t('watchedLinks.rowHint'), testID: 'link-grabber-polling' },
    f505: {
      onPress: () => setRulesOpen(true),
      value: rules.include || rules.exclude ? t('common.on') : t('common.off'),
      testID: 'link-grabber-rules',
    },
  };

  return (
    <GuideScreen
      screen={43}
      bindings={bindings}
      testID="link-grabber-screen"
      footer={
        <DsButtonRow>
          {visible.length > 1 ? (
            <DsButton
              flex
              label={t(selectedLinks.length > 0 ? 'bulkAdd.selectNone' : 'bulkAdd.selectAll')}
              variant="secondary"
              onPress={() => selectShown(selectedLinks.length === 0)}
              testID="link-grabber-all"
            />
          ) : null}
          <DsButton
              flex
            label={t('lightLinkGrabber.addSelected')}
            onPress={addSelected}
            disabled={selectedLinks.length === 0}
            testID="link-grabber-add-selected"
          />
        </DsButtonRow>
      }>
      <Pressable
        onPress={() => void scan()}
        disabled={status === 'scanning'}
        accessibilityRole="button"
        accessibilityLabel={`${pageTitle}, ${countLine}`}
        accessibilityHint={t('lightLinkGrabber.rescanA11y')}
        testID="link-grabber-page">
        <DsCard>
          <DsText variant="cardTitle" numberOfLines={1}>
            {pageTitle}
          </DsText>
          <DsText variant="body" style={{ marginTop: 4 }} testID="link-grabber-count">
            {countLine}
          </DsText>
        </DsCard>
      </Pressable>

      <DsChipRow>
        {LINK_FILTERS.map((value) => (
          <DsChip key={value} label={t(FILTER_LABELS[value])} selected={filter === value} onPress={() => setFilter(value)} testID={`link-grabber-filter-${value}`} />
        ))}
      </DsChipRow>

      {visible.length > 0 ? (
        <DsRowGroup testID="link-grabber-links">
          {visible.map((url) => {
            const name = linkFileName(url);
            const checked = Boolean(selected[url]);
            return (
              <DsRow
                key={url}
                leading={<CheckTile checked={checked} />}
                title={name}
                subtitle={linkHost(url)}
                trailing="none"
                onPress={() => toggle(url)}
                accessibilityLabel={checked ? t('lightLinkGrabber.deselectA11y', { name }) : t('lightLinkGrabber.selectA11y', { name })}
              />
            );
          })}
        </DsRowGroup>
      ) : null}

      <PatternModal visible={patternOpen} initial={pattern} onAdd={addPattern} onClose={() => setPatternOpen(false)} />
      <RulesModal visible={rulesOpen} rules={rules} onApply={setRules} onClose={() => setRulesOpen(false)} />
    </GuideScreen>
  );
});
