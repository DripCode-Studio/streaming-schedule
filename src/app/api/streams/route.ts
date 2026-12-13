import { NextRequest, NextResponse } from 'next/server';
import { randomUUID } from 'crypto';
import { db } from '@/lib/db';
import { requireAdminSession } from '@/lib/require-admin';
import { streamCreateSchema } from '@/lib/validation';
import { uniqueSlug } from '@/lib/slug';
import { generateOccurrenceStarts } from '@/lib/recurrence';
import { formatInZone } from '@/lib/time';

export async function GET(req: NextRequest) {
  const params = req.nextUrl.searchParams;
  const status = params.get('status') ?? undefined;
  const series = params.get('series') ?? undefined;
  const project = params.get('project') ?? undefined;
  const tag = params.get('tag') ?? undefined;
  const year = params.get('year') ?? undefined;
  const search = params.get('search') ?? undefined;
  const page = Math.max(1, Number(params.get('page') ?? '1'));
  const size = Math.min(100, Math.max(1, Number(params.get('size') ?? '20')));

  const where: Record<string, unknown> = {};
  if (status) where.status = status;
  if (series) where.series = { slug: series };
  if (project) where.project = { slug: project };
  if (tag) where.tags = { some: { slug: tag } };
  if (year) {
    where.startTime = {
      gte: new Date(`${year}-01-01T00:00:00.000Z`),
      lt: new Date(`${Number(year) + 1}-01-01T00:00:00.000Z`),
    };
  }
  if (search) {
    where.OR = [
      { title: { contains: search, mode: 'insensitive' } },
      { description: { contains: search, mode: 'insensitive' } },
      { category: { contains: search, mode: 'insensitive' } },
    ];
  }

  const [items, total] = await Promise.all([
    db.stream.findMany({
      where,
      orderBy: { startTime: 'desc' },
      skip: (page - 1) * size,
      take: size,
      include: { series: true, project: true, tags: true },
    }),
    db.stream.count({ where }),
  ]);

  return NextResponse.json({ items, total, page, size });
}

export async function POST(req: NextRequest) {
  const session = await requireAdminSession();
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const body = await req.json();
  const parsed = streamCreateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const { tagIds, recurrence, ...data } = parsed.data;
  const tags = tagIds?.length ? { connect: tagIds.map((id) => ({ id })) } : undefined;

  const baseData = {
    ...data,
    thumbnailUrl: data.thumbnailUrl || null,
    twitchUrl: data.twitchUrl || null,
    twitchVodUrl: data.twitchVodUrl || null,
    youtubeUrl: data.youtubeUrl || null,
    tags,
  };

  // Single stream: behave exactly as before.
  if (!recurrence) {
    const slug = await uniqueSlug(
      data.title,
      async (candidate) => (await db.stream.count({ where: { slug: candidate } })) > 0
    );

    const stream = await db.stream.create({
      data: { ...baseData, slug },
      include: { series: true, project: true, tags: true },
    });

    return NextResponse.json(stream, { status: 201 });
  }

  // Recurring stream: materialize one row per occurrence, all sharing a group id.
  const streamDate = formatInZone(data.startTime, data.timezone, 'yyyy-MM-dd');
  if (recurrence.startDate < streamDate) {
    return NextResponse.json(
      { error: 'The repeat range cannot start before the stream date.' },
      { status: 400 }
    );
  }
  if (recurrence.endDate < recurrence.startDate) {
    return NextResponse.json(
      { error: 'The repeat range must end on or after it starts.' },
      { status: 400 }
    );
  }

  const earlyDate = recurrence.dates.find((date) => date < streamDate);
  if (earlyDate) {
    return NextResponse.json(
      { error: `Specific dates must be on or after the stream date (${streamDate}).` },
      { status: 400 }
    );
  }

  const starts = generateOccurrenceStarts({
    start: data.startTime,
    timezone: data.timezone,
    startDate: recurrence.startDate,
    endDate: recurrence.endDate,
    daysOfWeek: recurrence.daysOfWeek,
    dates: recurrence.dates,
  });

  if (starts.length === 0) {
    return NextResponse.json({ error: 'The recurrence did not produce any streams.' }, { status: 400 });
  }

  // Reserve unique slugs up front: the count query can't see rows created in
  // the same transaction, so track candidates locally as well.
  const used = new Set<string>();
  const slugs: string[] = [];
  for (let i = 0; i < starts.length; i += 1) {
    const slug = await uniqueSlug(
      data.title,
      async (candidate) => used.has(candidate) || (await db.stream.count({ where: { slug: candidate } })) > 0
    );
    used.add(slug);
    slugs.push(slug);
  }

  const durationMs = data.endTime ? data.endTime.getTime() - data.startTime.getTime() : null;
  const recurrenceId = randomUUID();

  const created = await db.$transaction(
    starts.map((startTime, index) =>
      db.stream.create({
        data: {
          ...baseData,
          slug: slugs[index],
          startTime,
          endTime:
            durationMs != null && durationMs > 0 ? new Date(startTime.getTime() + durationMs) : null,
          recurrenceId,
        },
        include: { series: true, project: true, tags: true },
      })
    )
  );

  return NextResponse.json({ items: created, count: created.length, recurrenceId }, { status: 201 });
}
