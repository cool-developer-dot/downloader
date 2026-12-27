import { resolveOnboardingSurfaces } from '@/theme/onboarding-surfaces';

export const LIBRARY_COPY = {
  titleLead: 'Everything',
  titleAccent: 'Organized.',
  titleTrail: 'Instantly Accessible.',
  subtitle:
    'Search, play, organize and manage every download from one beautiful offline library.',
  accessibilityLabel:
    'Everything Organized. Instantly Accessible. Your offline media library stays organized, searchable, and ready to watch.',
  searchPlaceholder: 'Search downloads...',
  searchQuery: 'Movie',
  playingLabel: 'Playing Offline',
} as const;

const DARK_SURFACES = resolveOnboardingSurfaces('dark');

/** @deprecated Prefer useOnboardingSurfaces(); dark cinematic allowlist only. */
export const LIBRARY_COLORS = {
  background: DARK_SURFACES.background,
  radialGlow: DARK_SURFACES.radialGlow,
  title: DARK_SURFACES.title,
  titleAccent: DARK_SURFACES.titleAccent,
  subtitle: DARK_SURFACES.subtitle,
  glassBg: DARK_SURFACES.glassBg,
  glassBorder: DARK_SURFACES.glassBorder,
  glassBorderActive: DARK_SURFACES.glassBorderActive,
  chipBg: DARK_SURFACES.chipBg,
  chipBorder: DARK_SURFACES.chipBorder,
  chipText: DARK_SURFACES.chipText,
  chipIcon: DARK_SURFACES.chipIcon,
  muted: DARK_SURFACES.muted,
  softWhite: DARK_SURFACES.softWhite,
  accent: DARK_SURFACES.accent,
  accentSoft: DARK_SURFACES.accentSoft,
  accentGlow: DARK_SURFACES.accentGlow,
  searchBg: DARK_SURFACES.searchBg,
  searchBorder: DARK_SURFACES.searchBorder,
  searchPlaceholder: DARK_SURFACES.searchPlaceholder,
  searchText: DARK_SURFACES.searchText,
  caret: DARK_SURFACES.caret,
  waveform: DARK_SURFACES.waveform,
} as const;

export type LibraryCardId = 'movie' | 'travel' | 'react' | 'vacation';

export type LibraryCard = {
  id: LibraryCardId;
  title: string;
  meta: string;
  /** Matches the typed search query "Movie" */
  matchesSearch: boolean;
  scatter: { x: number; y: number };
  grid: { x: number; y: number };
  dash: { x: number; y: number };
};

export const LIBRARY_CARDS: readonly LibraryCard[] = [
  {
    id: 'movie',
    title: 'Movie Trailer',
    meta: 'Completed',
    matchesSearch: true,
    scatter: { x: -78, y: -72 },
    grid: { x: -82, y: -32 },
    dash: { x: -74, y: -28 },
  },
  {
    id: 'travel',
    title: 'Travel Vlog',
    meta: '1080P',
    matchesSearch: false,
    scatter: { x: 86, y: -38 },
    grid: { x: 82, y: -32 },
    dash: { x: 74, y: -28 },
  },
  {
    id: 'react',
    title: 'React Course',
    meta: 'Saved',
    matchesSearch: false,
    scatter: { x: -96, y: 58 },
    grid: { x: -82, y: 52 },
    dash: { x: -74, y: 50 },
  },
  {
    id: 'vacation',
    title: 'Vacation Reel',
    meta: 'Offline',
    matchesSearch: false,
    scatter: { x: 72, y: 78 },
    grid: { x: 82, y: 52 },
    dash: { x: 74, y: 50 },
  },
] as const;

export type LibraryFeatureId =
  | 'favorites'
  | 'history'
  | 'search'
  | 'player'
  | 'library'
  | 'settings';

export type LibraryFeature = {
  id: LibraryFeatureId;
  label: string;
  /** Where it floats before it settles into its row. */
  floatY: number;
  /** Its row at the end; its place in the row comes from the measured widths (`chipRow`). */
  row: 'top' | 'bottom';
};

export const LIBRARY_FEATURES: readonly LibraryFeature[] = [
  {
    id: 'favorites',
    label: 'Favorites',
    floatY: -94,
    row: 'top',
  },
  {
    id: 'history',
    label: 'History',
    floatY: -98,
    row: 'top',
  },
  {
    id: 'search',
    label: 'Smart Search',
    floatY: -92,
    row: 'top',
  },
  {
    id: 'player',
    label: 'Offline Player',
    floatY: 118,
    row: 'bottom',
  },
  {
    id: 'library',
    label: 'Organized Library',
    floatY: 132,
    row: 'bottom',
  },
  {
    id: 'settings',
    label: 'Settings',
    floatY: 114,
    row: 'bottom',
  },
] as const;

export const LIBRARY_LAYOUT = {
  cardWidth: 148,
  cardHeight: 72,
  chipHeight: 40,
  chipGap: 8,
  /** The label rows, above and below the cards (from the canvas center). */
  chipRowY: { top: -90, bottom: 112 },
  /** The top of the search field: above the first label row, so it covers nothing. */
  searchTop: -164,
  glowSize: 300,
  canvasMax: 360,
  maxFontMultiplier: 1.25,
  searchMaxWidth: 280,
} as const;
