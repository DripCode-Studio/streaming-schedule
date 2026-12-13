import { describe, it, expect } from 'vitest';
import {
  MAX_OCCURRENCES,
  addDaysToIsoDate,
  describeWeekdays,
  generateOccurrenceStarts,
  weekdayInTimeZone,
} from '../recurrence';
import { localInputToUtc } from '../time';

const TZ = 'America/Toronto';

function starts(
  dateTimeLocal: string,
  options: { startDate: string; endDate: string; days?: number[]; dates?: string[] }
) {
  return generateOccurrenceStarts({
    start: localInputToUtc(dateTimeLocal, TZ),
    timezone: TZ,
    startDate: options.startDate,
    endDate: options.endDate,
    daysOfWeek: options.days ?? [],
    dates: options.dates ?? [],
  }).map((date) => date.toISOString());
}

describe('generateOccurrenceStarts', () => {
  it('creates streams on the selected days inside the range', () => {
    const occurrences = starts('2026-09-14T18:00', {
      startDate: '2026-09-14',
      endDate: '2026-09-20',
      days: [1, 3, 5], // Mon, Wed, Fri
    });

    expect(occurrences).toEqual([
      localInputToUtc('2026-09-14T18:00', TZ).toISOString(),
      localInputToUtc('2026-09-16T18:00', TZ).toISOString(),
      localInputToUtc('2026-09-18T18:00', TZ).toISOString(),
    ]);
  });

  it('always keeps the original stream date, even outside the selected days or range', () => {
    // Stream starts on a Tuesday; only Wednesdays are selected and the range starts later.
    const occurrences = starts('2026-09-15T18:00', {
      startDate: '2026-09-16',
      endDate: '2026-09-20',
      days: [3],
    });

    expect(occurrences).toEqual([
      localInputToUtc('2026-09-15T18:00', TZ).toISOString(),
      localInputToUtc('2026-09-16T18:00', TZ).toISOString(),
    ]);
  });

  it('adds specific dates on top of the selected days', () => {
    const occurrences = starts('2026-09-14T18:00', {
      startDate: '2026-09-14',
      endDate: '2026-09-18',
      days: [1],
      dates: ['2026-09-19'],
    });

    expect(occurrences).toEqual([
      localInputToUtc('2026-09-14T18:00', TZ).toISOString(),
      localInputToUtc('2026-09-19T18:00', TZ).toISOString(),
    ]);
  });

  it('supports specific dates only (no weekdays selected)', () => {
    const occurrences = starts('2026-09-14T18:00', {
      startDate: '2026-09-14',
      endDate: '2026-09-14',
      dates: ['2026-09-15', '2026-09-21'],
    });

    expect(occurrences).toEqual([
      localInputToUtc('2026-09-14T18:00', TZ).toISOString(),
      localInputToUtc('2026-09-15T18:00', TZ).toISOString(),
      localInputToUtc('2026-09-21T18:00', TZ).toISOString(),
    ]);
  });

  it('deduplicates a specific date that also matches a selected day', () => {
    const occurrences = starts('2026-09-14T18:00', {
      startDate: '2026-09-14',
      endDate: '2026-09-20',
      days: [3],
      dates: ['2026-09-16'],
    });

    expect(occurrences).toEqual([
      localInputToUtc('2026-09-14T18:00', TZ).toISOString(),
      localInputToUtc('2026-09-16T18:00', TZ).toISOString(),
    ]);
  });

  it('ignores specific dates before the stream date', () => {
    const occurrences = starts('2026-09-14T18:00', {
      startDate: '2026-09-14',
      endDate: '2026-09-14',
      dates: ['2026-09-01'],
    });

    expect(occurrences).toEqual([localInputToUtc('2026-09-14T18:00', TZ).toISOString()]);
  });

  it('keeps the same wall-clock time across a DST change', () => {
    // Mar 1 2026 18:00 is EST (UTC-5); Mar 8 2026 is the spring-forward date (EDT, UTC-4).
    const occurrences = starts('2026-03-01T18:00', {
      startDate: '2026-03-01',
      endDate: '2026-03-15',
      days: [0],
    });

    expect(occurrences).toEqual([
      '2026-03-01T23:00:00.000Z',
      '2026-03-08T22:00:00.000Z',
      '2026-03-15T22:00:00.000Z',
    ]);
  });

  it('never creates more than the hard cap', () => {
    const occurrences = starts('2026-01-01T18:00', {
      startDate: '2026-01-01',
      endDate: '2026-12-31',
      days: [1, 2, 3, 4, 5, 6, 0],
    });

    expect(occurrences).toHaveLength(MAX_OCCURRENCES);
  });

  it('keeps just the original stream when the range is inverted', () => {
    const occurrences = starts('2026-09-14T18:00', {
      startDate: '2026-09-20',
      endDate: '2026-09-14',
      days: [1, 3],
    });

    expect(occurrences).toEqual([localInputToUtc('2026-09-14T18:00', TZ).toISOString()]);
  });

  it('keeps just the original stream when no rule is provided', () => {
    const occurrences = starts('2026-09-14T18:00', {
      startDate: '2026-09-14',
      endDate: '2026-09-20',
    });

    expect(occurrences).toEqual([localInputToUtc('2026-09-14T18:00', TZ).toISOString()]);
  });
});

describe('addDaysToIsoDate', () => {
  it('adds days across month and year boundaries', () => {
    expect(addDaysToIsoDate('2026-09-28', 6)).toBe('2026-10-04');
    expect(addDaysToIsoDate('2026-12-30', 3)).toBe('2027-01-02');
  });
});

describe('weekdayInTimeZone', () => {
  it('returns the weekday as observed in the streamer timezone', () => {
    expect(weekdayInTimeZone(localInputToUtc('2026-09-14T18:00', TZ), TZ)).toBe(1);
    expect(weekdayInTimeZone(localInputToUtc('2026-09-20T23:00', TZ), TZ)).toBe(0);
  });
});

describe('describeWeekdays', () => {
  it('lists days Monday-first', () => {
    expect(describeWeekdays([0, 3, 1])).toBe('Mon, Wed, Sun');
  });
});
