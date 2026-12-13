'use client';

import { useMemo, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { streamStatusValues, streamTypeValues } from '@/lib/validation';
import { formatInZone, localInputToUtc, utcToLocalInput } from '@/lib/time';
import {
  MAX_OCCURRENCES,
  WEEKDAY_LABELS,
  WEEKDAY_ORDER,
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

type RepeatMode = 'none' | 'weekly';
type RepeatEndMode = 'count' | 'until';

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
  const [repeatEndMode, setRepeatEndMode] = useState<RepeatEndMode>('count');
  const [repeatCount, setRepeatCount] = useState('8');
  const [repeatUntil, setRepeatUntil] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function set<K extends keyof StreamFormValues>(key: K, value: StreamFormValues[K]) {
    setValues((v) => ({ ...v, [key]: value }));
  }

  function changeRepeatMode(next: RepeatMode) {
    setRepeatMode(next);
    // Google Calendar pre-checks the weekday of the event you're editing.
    if (next === 'weekly' && repeatDays.length === 0 && values.startTimeLocal) {
      try {
        const day = weekdayOfLocalInput(values.startTimeLocal, values.timezone);
        if (day !== null) setRepeatDays([day]);
      } catch {
        // Invalid timezone — surfaced on submit; leave the day picker empty for now.
      }
    }
  }

  function toggleRepeatDay(day: number) {
    setRepeatDays((days) =>
      days.includes(day) ? days.filter((d) => d !== day) : [...days, day].sort((a, b) => a - b)
    );
  }

  const previewStarts = useMemo(() => {
    if (repeatMode !== 'weekly' || repeatDays.length === 0 || !values.startTimeLocal) return null;

    const count = repeatEndMode === 'count' ? Number(repeatCount) : undefined;
    if (count !== undefined && (!Number.isInteger(count) || count < 1)) return null;
    if (repeatEndMode === 'until' && !repeatUntil) return null;

    try {
      return generateOccurrenceStarts({
        start: localInputToUtc(values.startTimeLocal, values.timezone),
        timezone: values.timezone,
        daysOfWeek: repeatDays,
        count,
        until: repeatEndMode === 'until' ? repeatUntil : undefined,
      });
    } catch {
      return null;
    }
  }, [
    repeatMode,
    repeatDays,
    repeatEndMode,
    repeatCount,
    repeatUntil,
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
        | { daysOfWeek: number[]; count?: number; until?: string }
        | undefined;

      if (mode === 'create' && repeatMode === 'weekly') {
        if (repeatDays.length === 0) {
          setError('Pick at least one day for the stream to repeat on.');
          setSubmitting(false);
          return;
        }

        if (repeatEndMode === 'count') {
          const count = Number(repeatCount);
          if (!Number.isInteger(count) || count < 1 || count > MAX_OCCURRENCES) {
            setError(`Enter how many streams to create (1–${MAX_OCCURRENCES}).`);
            setSubmitting(false);
            return;
          }
          recurrence = { daysOfWeek: repeatDays, count };
        } else {
          if (!repeatUntil) {
            setError('Choose the date the recurrence ends.');
            setSubmitting(false);
            return;
          }
          const startDate = formatInZone(
            localInputToUtc(values.startTimeLocal, values.timezone),
            values.timezone,
            'yyyy-MM-dd'
          );
          if (repeatUntil < startDate) {
            setError('The repeat end date must be on or after the start date.');
            setSubmitting(false);
            return;
          }
          recurrence = { daysOfWeek: repeatDays, until: repeatUntil };
        }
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

  const creatingMany = mode === 'create' && repeatMode === 'weekly' && previewStarts !== null;
  const repeatSummary =
    repeatMode === 'weekly'
      ? WEEKDAY_ORDER.filter((day) => repeatDays.includes(day))
          .map((day) => WEEKDAY_LABELS[day])
          .join(', ')
      : '';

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
            onChange={(e) => set('startTimeLocal', e.target.value)}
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
                Weekly recurrence — same start/end time and timezone.
              </p>
            </div>
            <select
              value={repeatMode}
              onChange={(e) => changeRepeatMode(e.target.value as RepeatMode)}
              className={inputClass}
            >
              <option value="none">Does not repeat</option>
              <option value="weekly">Weekly</option>
            </select>
          </div>

          {repeatMode === 'weekly' && (
            <div className="mt-4 flex flex-col gap-4 border-t border-border pt-4">
              <div>
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono text-xs uppercase tracking-wide text-faint">Repeat on</span>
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
              </div>

              <div>
                <span className="font-mono text-xs uppercase tracking-wide text-faint">Ends</span>
                <div className="mt-2 flex flex-col gap-2 text-sm text-muted">
                  <label className="flex items-center gap-2">
                    <input
                      type="radio"
                      name="repeatEnd"
                      checked={repeatEndMode === 'count'}
                      onChange={() => setRepeatEndMode('count')}
                      className="accent-accent"
                    />
                    <span>After</span>
                    <input
                      type="number"
                      min={1}
                      max={MAX_OCCURRENCES}
                      value={repeatCount}
                      onChange={(e) => {
                        setRepeatEndMode('count');
                        setRepeatCount(e.target.value);
                      }}
                      className={`${inputClass} w-20 py-1`}
                    />
                    <span>streams</span>
                  </label>

                  <label className="flex items-center gap-2">
                    <input
                      type="radio"
                      name="repeatEnd"
                      checked={repeatEndMode === 'until'}
                      onChange={() => setRepeatEndMode('until')}
                      className="accent-accent"
                    />
                    <span>On</span>
                    <input
                      type="date"
                      value={repeatUntil}
                      onChange={(e) => {
                        setRepeatEndMode('until');
                        setRepeatUntil(e.target.value);
                      }}
                      className={`${inputClass} py-1`}
                    />
                  </label>
                </div>
              </div>

              <p className="rounded bg-panel px-3 py-2 text-xs text-muted">
                {previewStarts === null ? (
                  'Pick at least one day and an end condition to preview the recurring streams.'
                ) : (
                  <>
                    Creates <span className="text-ink">{previewStarts.length}</span>{' '}
                    {previewStarts.length === 1 ? 'stream' : 'streams'} on{' '}
                    <span className="text-ink">{repeatSummary || 'the selected days'}</span> at{' '}
                    <span className="text-ink">{values.startTimeLocal.slice(11, 16)}</span>{' '}
                    {values.timezone}
                    {previewStarts.length > 0 && (
                      <>
                        , ending{' '}
                        <span className="text-ink">
                          {formatInZone(
                            previewStarts[previewStarts.length - 1],
                            values.timezone,
                            'EEE, MMM d, yyyy'
                          )}
                        </span>
                      </>
                    )}
                    .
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
