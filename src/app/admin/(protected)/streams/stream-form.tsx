'use client';

import { useMemo, useState, type FormEvent, type KeyboardEvent } from 'react';
import { useRouter } from 'next/navigation';
import { streamStatusValues, streamTypeValues } from '@/lib/validation';
import { formatInZone, localInputToUtc, utcToLocalInput } from '@/lib/time';
import {
  ISO_DATE_PATTERN,
  MAX_OCCURRENCES,
  WEEKDAY_LABELS,
  WEEKDAY_ORDER,
  addDaysToIsoDate,
  describeWeekdays,
  generateOccurrenceStarts,
  weekdayOfLocalInput,
} from '@/lib/recurrence';

export interface StreamFormValues {
  title: string;
  description: string;
  status: (typeof streamStatusValues)[number];
  type: (typeof streamTypeValues)[number];
  startTimeLocal: string; // datetime-local string
  endTimeLocal: string;
  timezone: string;
  category: string;
}

const EMPTY: StreamFormValues = {
  title: '',
  description: '',
  status: 'SCHEDULED',
  type: 'CODING',
  startTimeLocal: '',
  endTimeLocal: '',
  timezone: 'America/Toronto',
  category: '',
};

type RepeatMode = 'none' | 'custom';

interface Props {
  mode: 'create' | 'edit';
  streamId?: string;
  isRecurring?: boolean;
  initialValues?: Partial<StreamFormValues>;
}

export function StreamForm({ mode, streamId, isRecurring = false, initialValues }: Props) {
  const router = useRouter();
  const [values, setValues] = useState<StreamFormValues>({ ...EMPTY, ...initialValues });
  const [repeatMode, setRepeatMode] = useState<RepeatMode>('none');
  const [repeatDays, setRepeatDays] = useState<number[]>([]);
  const [rangeStart, setRangeStart] = useState('');
  const [rangeEnd, setRangeEnd] = useState('');
  const [specificDates, setSpecificDates] = useState<string[]>([]);
  const [specificDateInput, setSpecificDateInput] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function set<K extends keyof StreamFormValues>(key: K, value: StreamFormValues[K]) {
    setValues((v) => ({ ...v, [key]: value }));
  }

  /** The stream's calendar date in its own timezone, or null if it can't be computed. */
  function isoDateOfLocalInput(value: string): string | null {
    if (!value) return null;
    try {
      return formatInZone(localInputToUtc(value, values.timezone), values.timezone, 'yyyy-MM-dd');
    } catch {
      return null;
    }
  }

  function streamDate(): string | null {
    return isoDateOfLocalInput(values.startTimeLocal);
  }

  /** Human label for a `yyyy-MM-dd` date in the stream's timezone. */
  function formatDateLabel(date: string): string {
    if (!date) return '—';
    try {
      return formatInZone(
        localInputToUtc(`${date}T12:00`, values.timezone),
        values.timezone,
        'MMM d, yyyy'
      );
    } catch {
      return date;
    }
  }

  /** Fill the repeat range from a freshly chosen start time. */
  function handleStartTimeChange(value: string) {
    set('startTimeLocal', value);
    if (repeatMode !== 'custom') return;

    const date = isoDateOfLocalInput(value);
    if (!date) return;

    setRangeStart((current) => current || date);
    setRangeEnd((current) => current || addDaysToIsoDate(date, 6));

    if (repeatDays.length === 0) {
      try {
        const day = weekdayOfLocalInput(value, values.timezone);
        if (day !== null) setRepeatDays([day]);
      } catch {
        // Invalid timezone — surfaced on submit.
      }
    }
  }

  function changeRepeatMode(next: RepeatMode) {
    setRepeatMode(next);
    if (next !== 'custom') return;

    const date = streamDate();
    if (date) {
      setRangeStart((current) => current || date);
      setRangeEnd((current) => current || addDaysToIsoDate(date, 6));

      // Pre-check the weekday of the event you're creating, like Google Calendar.
      if (repeatDays.length === 0) {
        try {
          const day = weekdayOfLocalInput(values.startTimeLocal, values.timezone);
          if (day !== null) setRepeatDays([day]);
        } catch {
          // Invalid timezone — surfaced on submit.
        }
      }
    }
  }

  function toggleRepeatDay(day: number) {
    setRepeatDays((days) =>
      days.includes(day) ? days.filter((d) => d !== day) : [...days, day].sort((a, b) => a - b)
    );
  }

  function addSpecificDate() {
    if (!ISO_DATE_PATTERN.test(specificDateInput)) return;
    setSpecificDates((dates) => [...new Set([...dates, specificDateInput])].sort());
    setSpecificDateInput('');
  }

  function removeSpecificDate(date: string) {
    setSpecificDates((dates) => dates.filter((d) => d !== date));
  }

  function handleSpecificDateKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter') {
      e.preventDefault();
      addSpecificDate();
    }
  }

  const previewStarts = useMemo(() => {
    if (repeatMode !== 'custom' || !values.startTimeLocal) return null;
    if (repeatDays.length === 0 && specificDates.length === 0) return null;

    const date = streamDate();
    if (!date) return null;

    try {
      return generateOccurrenceStarts({
        start: localInputToUtc(values.startTimeLocal, values.timezone),
        timezone: values.timezone,
        startDate: rangeStart || date,
        endDate: rangeEnd || date,
        daysOfWeek: repeatDays,
        dates: specificDates,
      });
    } catch {
      return null;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    repeatMode,
    repeatDays,
    specificDates,
    rangeStart,
    rangeEnd,
    values.startTimeLocal,
    values.timezone,
  ]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);

    if (!values.startTimeLocal) {
      setError('Start time is required.');
      setSubmitting(false);
      return;
    }

    try {
      let recurrence:
        | { startDate: string; endDate: string; daysOfWeek: number[]; dates: string[] }
        | undefined;

      if (mode === 'create' && repeatMode === 'custom') {
        const date = streamDate();
        if (!date) {
          setError('Check the timezone and start time before adding a repeat.');
          setSubmitting(false);
          return;
        }

        if (!rangeStart || !rangeEnd) {
          setError('Choose the first and last day of the repeat range.');
          setSubmitting(false);
          return;
        }
        if (rangeStart < date) {
          setError('The repeat range cannot start before the stream date.');
          setSubmitting(false);
          return;
        }
        if (rangeEnd < rangeStart) {
          setError('The repeat range must end on or after it starts.');
          setSubmitting(false);
          return;
        }
        if (repeatDays.length === 0 && specificDates.length === 0) {
          setError('Pick at least one day or add a specific date.');
          setSubmitting(false);
          return;
        }
        if (specificDates.some((specific) => specific < date)) {
          setError(`Specific dates must be on or after the stream date (${date}).`);
          setSubmitting(false);
          return;
        }

        recurrence = {
          startDate: rangeStart,
          endDate: rangeEnd,
          daysOfWeek: repeatDays,
          dates: specificDates,
        };
      }

      const payload = {
        title: values.title,
        description: values.description || null,
        status: values.status,
        type: values.type,
        startTime: localInputToUtc(values.startTimeLocal, values.timezone).toISOString(),
        endTime: values.endTimeLocal
          ? localInputToUtc(values.endTimeLocal, values.timezone).toISOString()
          : null,
        timezone: values.timezone,
        category: values.category || null,
        recurrence,
      };

      const res = await fetch(mode === 'create' ? '/api/streams' : `/api/streams/${streamId}`, {
        method: mode === 'create' ? 'POST' : 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      setSubmitting(false);

      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        setError(body?.error ? 'Please check the form for errors.' : 'Something went wrong.');
        return;
      }

      router.push('/admin/streams');
      router.refresh();
    } catch {
      setSubmitting(false);
      setError('Check the timezone and times — e.g. timezone "America/Toronto" and a valid start time.');
    }
  }

  const creatingMany = mode === 'create' && repeatMode === 'custom' && previewStarts !== null;
  const capped = previewStarts !== null && previewStarts.length >= MAX_OCCURRENCES;
  const streamDateLabel = streamDate();

  return (
    <form onSubmit={handleSubmit} className="flex max-w-2xl flex-col gap-6">
      <Field label="Title">
        <input
          required
          value={values.title}
          onChange={(e) => set('title', e.target.value)}
          className={inputClass}
        />
      </Field>

      <Field label="Description">
        <textarea
          value={values.description}
          onChange={(e) => set('description', e.target.value)}
          rows={4}
          className={inputClass}
        />
      </Field>

      <div className="grid grid-cols-2 gap-4">
        <Field label="Status">
          <select
            value={values.status}
            onChange={(e) => set('status', e.target.value as StreamFormValues['status'])}
            className={inputClass}
          >
            {streamStatusValues.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </Field>

        <Field label="Type">
          <select
            value={values.type}
            onChange={(e) => set('type', e.target.value as StreamFormValues['type'])}
            className={inputClass}
          >
            {streamTypeValues.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </Field>
      </div>

      <div className="grid grid-cols-2 gap-4">
        <Field label="Start time">
          <input
            type="datetime-local"
            required
            value={values.startTimeLocal}
            onChange={(e) => handleStartTimeChange(e.target.value)}
            className={inputClass}
          />
        </Field>
        <Field label="End time">
          <input
            type="datetime-local"
            value={values.endTimeLocal}
            onChange={(e) => set('endTimeLocal', e.target.value)}
            className={inputClass}
          />
        </Field>
      </div>

      <Field label="Timezone" hint="e.g. America/Toronto — used to interpret the times above">
        <input
          value={values.timezone}
          onChange={(e) => set('timezone', e.target.value)}
          className={inputClass}
        />
      </Field>

      <Field label="Category">
        <input
          value={values.category}
          onChange={(e) => set('category', e.target.value)}
          className={inputClass}
          placeholder="Java, Spring Boot, PostgreSQL"
        />
      </Field>

      {mode === 'create' ? (
        <div className="rounded border border-border bg-panel/40 px-4 py-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="font-mono text-xs uppercase tracking-wide text-faint">Repeat</p>
              <p className="mt-1 text-xs text-faint">
                Pick days, a date range, specific dates, or any mix — same time for all.
              </p>
            </div>
            <select
              value={repeatMode}
              onChange={(e) => changeRepeatMode(e.target.value as RepeatMode)}
              className={inputClass}
            >
              <option value="none">Does not repeat</option>
              <option value="custom">Custom days &amp; dates</option>
            </select>
          </div>

          {repeatMode === 'custom' && (
            <div className="mt-4 flex flex-col gap-4 border-t border-border pt-4">
              <div>
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono text-xs uppercase tracking-wide text-faint">
                    Days in the range (optional)
                  </span>
                  <div className="flex gap-3 font-mono text-xs text-muted">
                    <button
                      type="button"
                      onClick={() => setRepeatDays([1, 2, 3, 4, 5])}
                      className="hover:text-accent"
                    >
                      Weekdays
                    </button>
                    <button type="button" onClick={() => setRepeatDays([0, 6])} className="hover:text-accent">
                      Weekends
                    </button>
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {WEEKDAY_ORDER.map((day) => {
                    const active = repeatDays.includes(day);
                    return (
                      <button
                        key={day}
                        type="button"
                        aria-pressed={active}
                        onClick={() => toggleRepeatDay(day)}
                        className={`rounded border px-2.5 py-1.5 font-mono text-xs transition-colors ${
                          active
                            ? 'border-accent bg-accent-dim text-ink'
                            : 'border-border text-muted hover:border-border-strong hover:text-ink'
                        }`}
                      >
                        {WEEKDAY_LABELS[day]}
                      </button>
                    );
                  })}
                </div>
                <p className="mt-2 text-xs text-faint">
                  Every matching day between the dates below gets a stream. Leave empty to use only
                  specific dates.
                </p>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <Field label="Range from">
                  <input
                    type="date"
                    value={rangeStart}
                    onChange={(e) => setRangeStart(e.target.value)}
                    className={inputClass}
                  />
                </Field>
                <Field label="Range to">
                  <input
                    type="date"
                    value={rangeEnd}
                    onChange={(e) => setRangeEnd(e.target.value)}
                    className={inputClass}
                  />
                </Field>
              </div>

              <div>
                <span className="font-mono text-xs uppercase tracking-wide text-faint">
                  Specific dates (optional)
                </span>
                <div className="mt-2 flex gap-2">
                  <input
                    type="date"
                    value={specificDateInput}
                    min={streamDateLabel ?? undefined}
                    onChange={(e) => setSpecificDateInput(e.target.value)}
                    onKeyDown={handleSpecificDateKeyDown}
                    className={`${inputClass} flex-1`}
                  />
                  <button
                    type="button"
                    onClick={addSpecificDate}
                    disabled={!ISO_DATE_PATTERN.test(specificDateInput)}
                    className="rounded border border-border px-3 py-2 text-sm text-muted hover:border-border-strong hover:text-ink disabled:opacity-50"
                  >
                    Add date
                  </button>
                </div>
                {specificDates.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {specificDates.map((date) => (
                      <span
                        key={date}
                        className="inline-flex items-center gap-1.5 rounded border border-border px-2 py-1 font-mono text-xs text-muted"
                      >
                        {date}
                        <button
                          type="button"
                          onClick={() => removeSpecificDate(date)}
                          aria-label={`Remove ${date}`}
                          className="text-faint hover:text-danger"
                        >
                          ×
                        </button>
                      </span>
                    ))}
                  </div>
                )}
                <p className="mt-2 text-xs text-faint">
                  Added on top of the selected days — useful for one-off extra dates.
                </p>
              </div>

              <p className="rounded bg-panel px-3 py-2 text-xs text-muted">
                {previewStarts === null ? (
                  'Pick a day or add a specific date to preview the streams.'
                ) : previewStarts.length === 0 ? (
                  'No streams match this repeat yet.'
                ) : (
                  <>
                    Creates <span className="text-ink">{previewStarts.length}</span>{' '}
                    {previewStarts.length === 1 ? 'stream' : 'streams'}
                    {repeatDays.length > 0 && (
                      <>
                        {' '}
                        on <span className="text-ink">{describeWeekdays(repeatDays)}</span> between{' '}
                        <span className="text-ink">{formatDateLabel(rangeStart)}</span> and{' '}
                        <span className="text-ink">{formatDateLabel(rangeEnd)}</span>
                      </>
                    )}
                    {specificDates.length > 0 && (
                      <>
                        {' '}
                        {repeatDays.length > 0 ? 'plus' : 'on'}{' '}
                        <span className="text-ink">{specificDates.length}</span>{' '}
                        {specificDates.length === 1 ? 'specific date' : 'specific dates'}
                      </>
                    )}
                    , all at <span className="text-ink">{values.startTimeLocal.slice(11, 16)}</span>{' '}
                    {values.timezone}, ending{' '}
                    <span className="text-ink">
                      {formatInZone(
                        previewStarts[previewStarts.length - 1],
                        values.timezone,
                        'EEE, MMM d, yyyy'
                      )}
                    </span>
                    . The original stream date is always included.
                    {capped && (
                      <span className="mt-1 block text-danger">
                        Only the first {MAX_OCCURRENCES} streams can be created — narrow the range.
                      </span>
                    )}
                  </>
                )}
              </p>
            </div>
          )}
        </div>
      ) : (
        isRecurring && (
          <p className="rounded border border-border px-4 py-3 text-xs text-muted">
            This stream is part of a recurring series. Changes here only affect this occurrence —
            use <span className="text-ink">Delete series</span> in the stream list to remove the
            whole series.
          </p>
        )
      )}

      {error && <p className="text-sm text-danger">{error}</p>}

      <div className="flex gap-4">
        <button
          type="submit"
          disabled={submitting}
          className="rounded bg-accent px-5 py-2 text-sm font-medium text-bg hover:opacity-90 disabled:opacity-50"
        >
          {submitting
            ? 'Saving…'
            : mode === 'create'
              ? creatingMany
                ? `Create ${previewStarts.length} streams`
                : 'Create stream'
              : 'Save changes'}
        </button>
      </div>
    </form>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1">
      <span className="font-mono text-xs uppercase tracking-wide text-faint">{label}</span>
      {children}
      {hint && <span className="text-xs text-faint">{hint}</span>}
    </label>
  );
}

const inputClass =
  'rounded border border-border bg-panel px-3 py-2 text-sm text-ink outline-none focus:border-accent';

export { utcToLocalInput };
