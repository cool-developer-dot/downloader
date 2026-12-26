/** Light theme (CEO design) — `lightTabs` screen strings: design 2 "Browser · Tabs" and 35 "Tab · Long-press menu". */
export const lightTabsEn = {
  // Header subtitle: "5 tabs · 2 groups" (the plural "{count} tabs" is browserTabGroups.closedGroupTabs).
  subtitle: '{tabs} · {groups}',
  tabsOne: '1 tab',
  groupsOne: '1 group',
  groupsOther: '{count} groups',
  // Filter chips ("All" is downloads.filterAll, "Incognito" is browserIncognito.badge).
  filterGroups: 'Groups',
  filterSleeping: 'Sleeping',
  // The grid.
  newTile: 'New tab',
  sleeping: 'Sleeping',
  tileA11y: '{title}, {site}',
  newTabHint: 'Opens a new tab and shows it',
  noGroups: 'No groups yet. Touch and hold a tab, then choose Add to group.',
  noSleeping: 'No tab is asleep.',
  // The header's menu.
  more: 'More tab actions',
  // RECENTLY CLOSED.
  recentlyClosed: 'Recently closed',
  reopenHint: 'Opens this tab again where it was',
  showAllClosed: 'Show all {count}',
  timeline: 'Tab timeline',
  timelineHint: 'Open and closed tabs, day by day',
  // TAB SETTINGS.
  settings: 'Tab settings',
  smartGrouping: 'Group tabs automatically',
  smartGroupingHint: 'Tabs of one site, and links opened from a page, stay together',
  // Tab options (design 35).
  sleepTab: 'Sleep tab',
  sleepTabHint: 'Frees its page; it loads again when you open the tab',
  sleepTabBlocked: 'The tab in front, or one playing sound, stays awake',
  linkLongPress: 'Link long-press',
  openInBackground: 'Open in background',
  openInBackgroundHint: 'This page again in a new tab, behind this one',
  openInIncognitoHint: 'This page in a new incognito tab',
  tabGone: 'That tab is closed',
} as const;
