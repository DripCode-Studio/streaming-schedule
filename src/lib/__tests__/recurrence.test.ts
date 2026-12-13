import { describe, it, expect } from 'vitest';
import {
  MAX_OCCURRENCES,
  describeWeekdays,
  generateOccurrenceStarts,
  weekdayInTimeZone,
} from '../recurrence';
import { localInputToUtc } from '../time';

const TZ = 'America/Toronto';
const MONDAY = '2026-09-14'; // Monday
const WEDNESDAY = '2026-09-16';
const FRIDAY = '2026-09-18';

function starts(
  dateTimeLocal: string,
  daysOfWeek: number[],
  options: { count?: number; until?: string } = {}
) {
  return generateOccurrenceStarts({
    start: localInputToUtc(dateTimeLocal, TZ),
    timezone: TZ,
    daysOfWeek,
    count: options.count,
    until: options.until,
  }).map((date) => date.toISOString());
}

describe('generateOccurrenceStarts', () => {
  it('repeats weekly on the selected days', () => {
    const occurrences = starts(`${MONDAY}T18:00`, [1, 3, 5], { count: 6 });

    expect(occurrences).toEqual([
      localInputToUtc(`${MONDAY}T18:00`, TZ).toISOString(),
      localInputToUtc(`${WEDNESDAY}T18:00`, TZ).toISOString(),
      localInputToUtc(`${FRIDAY}T18:00`, TZ).toISOString(),
      localInputToUtc('2026-09-21T18:00', TZ).toISOString(),
      localInputToUtc('2026-09-23T18:00', TZ).toISOString(),
      localInputToUtc('2026-09-25T18:00', TZ).toISOString(),
    ]);
  });

  it('always keeps the original start date, even when its weekday is not selected', () => {
    // Starts on a Tuesday, repeats Mon/Wed.
    const occurrences = starts('2026-09-15T18:00', [1, 3], { count: 4 });

    expect(occurrences).toEqual([
      localInputToUtc('2026-09-15T18:00', TZ).toISOString(), // original Tuesday
      localInputToUtc(`${WEDNESDAY}T18:00`, TZ).toISOString(),
      localInputToUtc('2026-09-21T18:00', TZ).toISOString(),
      localInputToUtc('2026-09-23T18:00', TZ).toISOString(),
    ]);
  });

  it('stops on the inclusive end date', () => {
    const occurrences = starts(`${MONDAY}T18:00`, [1, 3], { until: '2026-09-23' });

    expect(occurrences).toHaveLength(4);
    expect(occurrences[3]).toBe(localInputToUtc('2026-09-23T18:00', TZ).toISOString());
  });

  it('keeps the same wall-clock time across a DST change', () => {
    // Mar 1 2026 18:00 is EST (UTC-5); Mar 8 2026 is the spring-forward date (EDT, UTC-4).
    const occurrences = starts('2026-03-01T18:00', [0], { count: 3 });

    expect(occurrences.map((iso) => iso.slice(0, 10))).toEqual([
      '2026-03-01',
      '2026-03-08',
      '2026-03-15',
    ]);
    expect(occurrences[0]).toBe('2026-03-01T23:00:00.000Z');
    expect(occurrences[1]).toBe('2026-03-08T22:00:00.000Z');
    expect(occurrences[2]).toBe('2026-03-15T22:00:00.000Z');
  });

  it('never creates more than the hard cap', () => {
    const occurrences = starts(`${MONDAY}T18:00`, [1, 2, 3, 4, 5, 6, 0], { count: 10_000 });
    expect(occurrences).toHaveLength(MAX_OCCURRENCES);
  });

  it('keeps the original event when the end date is before the start', () => {
    const occurrences = starts(`${MONDAY}T18:00`, [1, 3], { until: '2026-09-01' });
    expect(occurrences).toEqual([localInputToUtc(`${MONDAY}T18:00`, TZ).toISOString()]);
  });

  it('defaults to a single occurrence when unbounded', () => {
    const occurrences = starts(`${MONDAY}T18:00`, [1, 3]);
    expect(occurrences).toHaveLength(1);
  });
});

describe('weekdayInTimeZone', () => {
  it('returns the weekday as observed in the streamer timezone', () => {
    expect(weekdayInTimeZone(localInputToUtc(`${MONDAY}T18:00`, TZ), TZ)).toBe(1);
    expect(weekdayInTimeZone(localInputToUtc('2026-09-20T23:00', TZ), TZ)).toBe(0);
  });
});

describe('describeWeekdays', () => {
  it('lists days Monday-first', () => {
    expect(describeWeekdays([0, 3, 1])).toBe('Mon, Wed, Sun');
  });
});
