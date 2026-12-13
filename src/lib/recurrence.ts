import { formatInTimeZone } from 'date-fns-tz';
import { localInputToUtc } from './time';

/**
 * Weekly recurrence helpers.
 *
 * Occurrences are "materialized": each one becomes its own Stream row sharing a
 * `recurrenceId`, so the public calendar, stream pages, admin edit/delete, and
 * all the existing ordering logic keep working unchanged.
 *
 * Weekdays use the same convention as `RecurringSchedule.dayOfWeek` in the
 * Prisma schema: 0 = Sunday ... 6 = Saturday.
 */

export const MAX_OCCURRENCES = 200;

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

export interface RecurrenceInput {
  /** The first occurrence (already a UTC instant). */
  start: Date;
  /** Timezone the wall-clock time is anchored to (the streamer's home timezone). */
  timezone: string;
  /** 0 = Sunday ... 6 = Saturday. */
  daysOfWeek: number[];
  /** Total occurrences, including the first. Capped at MAX_OCCURRENCES. */
  count?: number | null;
  /** Last calendar date (in `timezone`), as `yyyy-MM-dd`. */
  until?: string | null;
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

/**
 * Expands a weekly rule into concrete UTC start instants.
 *
 * - The original start is always the first occurrence (like Google Calendar:
 *   changing "repeats on" never moves the event you're editing).
 * - Only dates whose weekday is selected are added, keeping the same wall-clock
 *   time in `timezone` — so a 6pm stream stays at 6pm across DST changes.
 * - Bounded by `count` (total occurrences) and/or `until` (`yyyy-MM-dd`),
 *   whichever comes first, and never exceeds MAX_OCCURRENCES.
 */
export function generateOccurrenceStarts({
  start,
  timezone,
  daysOfWeek,
  count,
  until,
}: RecurrenceInput): Date[] {
  const startDate = formatInTimeZone(start, timezone, 'yyyy-MM-dd');
  const wallTime = formatInTimeZone(start, timezone, 'HH:mm');
  const selected = new Set(daysOfWeek.filter((day) => Number.isInteger(day) && day >= 0 && day <= 6));
  const untilDate = until && /^\d{4}-\d{2}-\d{2}$/.test(until) ? until : null;

  // A repeat window that ends before it starts still keeps the original event.
  if (untilDate && untilDate < startDate) return [start];

  const bounded = count != null || untilDate != null;
  const limit = bounded
    ? Math.min(Math.max(1, Math.floor(count ?? MAX_OCCURRENCES)), MAX_OCCURRENCES)
    : 1;

  const starts: Date[] = [];
  let cursor = new Date(`${startDate}T00:00:00.000Z`);
  const lastDay = new Date(`${untilDate ?? '9999-12-31'}T00:00:00.000Z`).getTime();

  while (starts.length < limit && cursor.getTime() <= lastDay) {
    const dateStr = cursor.toISOString().slice(0, 10);
    const isStartDate = dateStr === startDate;

    if (isStartDate || selected.has(cursor.getUTCDay())) {
      starts.push(
        isStartDate ? start : localInputToUtc(`${dateStr}T${wallTime}`, timezone)
      );
    }

    cursor = new Date(cursor.getTime() + 86_400_000); // one calendar day, no DST drift
    if (!bounded) break;
  }

  return starts;
}

/** Human summary like "Mon, Wed, Fri", Monday-first. */
export function describeWeekdays(daysOfWeek: number[]): string {
  return WEEKDAY_ORDER.filter((day) => daysOfWeek.includes(day))
    .map((day) => WEEKDAY_LABELS[day])
    .join(', ');
}
