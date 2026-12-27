import { intlLocaleForLanguage } from '@/localization/config';
import { getActiveLanguage, translate } from '@/localization/translate';

function parse(iso: string | null | undefined): Date | null {
  const date = iso ? new Date(iso) : null;
  return date && !Number.isNaN(date.getTime()) ? date : null;
}

function format(date: Date, options: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat(intlLocaleForLanguage(getActiveLanguage()), options).format(date);
}

/** "Just now", "5m ago", "Yesterday", "Dec 3" in the app's language; "" without a readable time. */
export function formatRelativeDate(iso: string | null | undefined, now = new Date()): string {
  const date = parse(iso);
  if (!date) return '';
  const minutes = Math.floor(Math.max(0, now.getTime() - date.getTime()) / 60_000);
  if (minutes < 1) return translate('dates.justNow');
  if (minutes < 60) return translate('dates.minutesAgo', { count: minutes });
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return translate('dates.hoursAgo', { count: hours });
  const days = Math.floor(hours / 24);
  if (days === 1) return translate('dates.yesterday');
  if (days < 7) return translate('dates.daysAgo', { count: days });
  return format(date, { month: 'short', day: 'numeric' });
}

/** "Dec 26, 2026" in the app's language; null without a readable time. */
export function formatDay(iso: string | null | undefined): string | null {
  const date = parse(iso);
  return date && format(date, { month: 'short', day: 'numeric', year: 'numeric' });
}

/** "Dec 26, 2026, 4:05 PM" in the app's language, on this phone's clock; null without a readable time. */
export function formatDayTime(iso: string | null | undefined): string | null {
  const date = parse(iso);
  return date && format(date, { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
}

/** The time of day on this phone, "4:05 PM", in the app's language. */
export function formatClock(iso: string | null | undefined): string {
  const date = parse(iso);
  return date ? format(date, { hour: 'numeric', minute: '2-digit' }) : '';
}
