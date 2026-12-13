import { formatInTimeZone } from 'date-fns-tz';
import { localInputToUtc } from './time';

/**
 * Personalized (non-weekly) recurrence helpers.
 *
 * A rule is a date range plus a set of weekdays and/or specific calendar dates.
 * Every match becomes its own Stream row sharing a `recurrenceId`, so the
 * public calendar, stream pages, admin edit/delete, and the existing ordering
 * logic all keep working unchanged.
 *
 * Weekdays use the same convention as `RecurringSchedule.dayOfWeek` in the
 * Prisma schema: 0 = Sunday ... 6 = Saturday.
 *
 * Dates are plain `yyyy-MM-dd` strings interpreted in the stream's timezone.
 */

export const MAX_OCCURRENCES = 200;

/** Upper bound on how many days the range scan will walk (10 years). */
const MAX_RANGE_DAYS = 3_660;

/** Monday-first order for UI pickers. */
export const WEEKDAY_ORDER = [1, 2, 3, 4, 5, 6, 0] as const;

export const WEEKDAY_LABELS: Record<number, string> = {
  0: 'Sun',
  1: 'Mon',
  2: 'Tue',
  3: 'Wed',
  4: 'Thu',
  5: 'Fri',
  6: 'Sat',
};

export const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export interface RecurrenceInput {
  /** The first occurrence (already a UTC instant); also defines the time of day. */
  start: Date;
  /** Timezone the wall-clock time is anchored to (the streamer's home timezone). */
  timezone: string;
  /** First day of the range to scan, `yyyy-MM-dd` (inclusive). */
  startDate: string;
  /** Last day of the range to scan, `yyyy-MM-dd` (inclusive). */
  endDate: string;
  /** 0 = Sunday ... 6 = Saturday. Empty when only specific dates are used. */
  daysOfWeek: number[];
  /** Extra one-off dates to include, `yyyy-MM-dd` (inclusive). */
  dates?: string[];
}

/** 0 = Sunday ... 6 = Saturday for `date` as observed in `timezone`. */
export function weekdayInTimeZone(date: Date, timezone: string): number {
  const isoWeekday = Number(formatInTimeZone(date, timezone, 'i')); // 1 = Mon ... 7 = Sun
  return isoWeekday % 7;
}

/** Weekday of a `<input type="datetime-local">` value interpreted in `timezone`. */
export function weekdayOfLocalInput(value: string, timezone: string): number | null {
  if (!value) return null;
  return weekdayInTimeZone(localInputToUtc(value, timezone), timezone);
}

/** Calendar-safe `yyyy-MM-dd` arithmetic (no timezone/DST drift). */
export function addDaysToIsoDate(date: string, days: number): string {
  const [year, month, day] = date.split('-').map(Number);
  const next = new Date(Date.UTC(year, month - 1, day + days));
  return next.toISOString().slice(0, 10);
}

/**
 * Expands a personalized rule into concrete UTC start instants.
 *
 * Included dates (deduplicated, ascending):
 * - the original stream date (always — that's the stream being created);
 * - every date in [startDate, endDate] whose weekday is selected;
 * - every explicit date in `dates` that is on or after the stream date.
 *
 * All occurrences keep the same wall-clock time in `timezone`, so a 6pm stream
 * stays at 6pm across DST changes. Capped at MAX_OCCURRENCES.
 */
export function generateOccurrenceStarts({
  start,
  timezone,
  startDate,
  endDate,
  daysOfWeek,
  dates = [],
}: RecurrenceInput): Date[] {
  const streamDate = formatInTimeZone(start, timezone, 'yyyy-MM-dd');
  const wallTime = formatInTimeZone(start, timezone, 'HH:mm');
  const selectedDays = new Set(
    daysOfWeek.filter((day) => Number.isInteger(day) && day >= 0 && day <= 6)
  );

  const rangeStart = ISO_DATE_PATTERN.test(startDate) ? startDate : streamDate;
  const rangeEnd = ISO_DATE_PATTERN.test(endDate) ? endDate : streamDate;

  const chosen = new Set<string>([streamDate]);

  if (selectedDays.size > 0 && rangeStart <= rangeEnd) {
    let cursor = new Date(`${rangeStart}T00:00:00.000Z`);
    const lastDay = new Date(`${rangeEnd}T00:00:00.000Z`).getTime();
    let scanned = 0;

    while (cursor.getTime() <= lastDay && scanned < MAX_RANGE_DAYS) {
      if (selectedDays.has(cursor.getUTCDay())) {
        chosen.add(cursor.toISOString().slice(0, 10));
        if (chosen.size >= MAX_OCCURRENCES) break;
      }
      cursor = new Date(cursor.getTime() + 86_400_000); // one calendar day
      scanned += 1;
    }
  }

  for (const date of dates) {
    if (ISO_DATE_PATTERN.test(date) && date >= streamDate) chosen.add(date);
  }

  return [...chosen]
    .sort()
    .slice(0, MAX_OCCURRENCES)
    .map((date) => (date === streamDate ? start : localInputToUtc(`${date}T${wallTime}`, timezone)));
}

/** Human summary like "Mon, Wed, Fri", Monday-first. */
export function describeWeekdays(daysOfWeek: number[]): string {
  return WEEKDAY_ORDER.filter((day) => daysOfWeek.includes(day))
    .map((day) => WEEKDAY_LABELS[day])
    .join(', ');
}
