import { HttpStatus } from '@nestjs/common';
import { Prisma, ReviewStatus } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { PrismaErrorCode } from '../../../shared/database/errors/prisma-error-codes.js';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { AuditActorRole } from '../../audit/enums/audit-actor-role.enum.js';
import { AuditEvent } from '../../audit/enums/audit-event.enum.js';
import { BookingVisitsService } from '../../bookings/visits/services/booking-visits.service.js';
import { ReviewSearchRequestDto } from '../dto/review-search-request.dto.js';
import { ReviewSearchOrderBy } from '../enums/review-search-order-by.enum.js';
import { ReviewWithVisit } from '../interfaces/review-with-visit.interface.js';
import { ReviewAggregatesService } from './review-aggregates.service.js';
import { ReviewModerationService } from './review-moderation.service.js';

const actor = { id: 'u1', name: 'Мария Иванова', role: AuditActorRole.OWNER };

const stored = {
  id: 'review',
  locationId: 'loc',
  bookingId: 'booking' as string | null,
  authorFirstName: 'Анна',
  authorLastName: 'Козлова',
  rating: 4,
  text: 'Хорошо',
  status: ReviewStatus.PUBLISHED as ReviewStatus,
  hiddenAt: null as Date | null,
  hiddenReason: null as string | null,
  replyText: null as string | null,
  repliedAt: null as Date | null,
  repliedByName: null as string | null,
  staff: [],
};

const visit = {
  startAt: new Date('2026-03-05T11:00:00Z'),
  services: [
    { id: 's-cut', name: 'Стрижка и укладка' },
    { id: 's-color', name: 'Окрашивание' },
  ],
};

function setup(existing: typeof stored | null = stored) {
  const db = {
    review: {
      findFirst: vi.fn().mockResolvedValue(existing),
      findMany: vi.fn().mockReturnValue('findMany'),
      count: vi.fn().mockReturnValue('count'),
      update: vi.fn(async ({ data }) => ({ ...stored, ...data })),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      findUniqueOrThrow: vi.fn(async () => ({
        ...stored,
        replyText: 'Спасибо!',
      })),
      delete: vi.fn().mockResolvedValue(undefined),
    },
    $transaction: vi.fn((work: unknown): unknown =>
      typeof work === 'function' ? work(db) : Promise.resolve([[stored], 1]),
    ),
  };
  const aggregates = {
    invalidateLocation: vi.fn(),
    getLocationSummary: vi.fn(),
    getStaffSummary: vi.fn(),
    getClientSummary: vi.fn(),
  };
  const visits = {
    findByBookingIds: vi.fn().mockResolvedValue(new Map([['booking', visit]])),
  };
  const events = { publish: vi.fn() };
  const service = new ReviewModerationService(
    db as unknown as DatabaseService,
    aggregates as unknown as ReviewAggregatesService,
    events as never,
    visits as unknown as BookingVisitsService,
  );
  return { db, aggregates, visits, events, service };
}

function searchDto(patch: Partial<ReviewSearchRequestDto> = {}) {
  return Object.assign(new ReviewSearchRequestDto(), {
    page: 2,
    pageSize: 10,
    ...patch,
  });
}

const codeOf = (error: unknown) => ({
  code: (error as AppException).errorCode,
});

describe('ReviewModerationService.search', () => {
  it('filters by location, status, rating, staff, period and text with paging', async () => {
    const { db, service } = setup();
    const result = await service.search(
      'loc',
      searchDto({
        status: ReviewStatus.HIDDEN,
        rating: 2,
        staffId: 's1',
        from: '2026-10-01T00:00:00.000Z',
        to: '2026-10-31T00:00:00.000Z',
        search: ' Анна ',
      }),
    );
    expect(result).toEqual({ items: [{ ...stored, visit }], totalItems: 1 });
    const args = db.review.findMany.mock.calls[0][0];
    expect(args.where).toMatchObject({
      locationId: 'loc',
      status: ReviewStatus.HIDDEN,
      rating: 2,
      staff: { some: { staffId: 's1' } },
      reviewedAt: {
        gte: new Date('2026-10-01T00:00:00.000Z'),
        lte: new Date('2026-10-31T00:00:00.000Z'),
      },
    });
    expect(args.where.OR).toHaveLength(4);
    expect(args.where.OR[0]).toEqual({
      authorFirstName: { contains: 'Анна', mode: 'insensitive' },
    });
    expect(args).toMatchObject({ skip: 10, take: 10 });
    expect(db.review.count).toHaveBeenCalledWith({ where: args.where });
  });

  it('reads an export page after the cursor in the list order', async () => {
    const { db, service } = setup();
    db.review.findMany.mockResolvedValue([]);
    await service.exportPage(
      'loc',
      { status: ReviewStatus.HIDDEN, orderBy: ReviewSearchOrderBy.RATING },
      {
        id: 'review-9',
        rating: 4,
        reviewedAt: new Date('2026-05-01T00:00:00Z'),
      } as ReviewWithVisit,
      500,
    );
    const args = db.review.findMany.mock.calls[0][0];
    expect(args.take).toBe(500);
    expect(args.cursor).toBeUndefined();
    expect(args.where.AND[0]).toMatchObject({
      locationId: 'loc',
      status: ReviewStatus.HIDDEN,
    });
    // Seek past the cursor values, so a deleted cursor row does not end the walk.
    expect(args.where.AND[1].OR[0]).toEqual({ rating: { lt: 4 } });
    expect(args.where.AND[1].OR.at(-1)).toEqual({
      AND: [
        { rating: 4 },
        { reviewedAt: new Date('2026-05-01T00:00:00Z') },
        { id: { lt: 'review-9' } },
      ],
    });
    expect(args.orderBy[0]).toEqual({ rating: 'desc' });
    expect(args.orderBy).toContainEqual({ reviewedAt: 'desc' });
    expect(args.orderBy.at(-1)).toEqual({ id: 'desc' });
  });

  it('reads the first export page without a cursor', async () => {
    const { db, service } = setup();
    db.review.findMany.mockResolvedValue([]);
    await service.exportPage('loc', {}, null, 500);
    const args = db.review.findMany.mock.calls[0][0];
    expect(args.where.AND).toBeUndefined();
    expect(args.take).toBe(500);
  });
});

describe('ReviewModerationService visits', () => {
  it('loads the visits of a page in one call; imported and deleted bookings get null', async () => {
    const { db, visits, service } = setup();
    db.$transaction.mockResolvedValue([
      [
        stored,
        { ...stored, id: 'imported', bookingId: null },
        { ...stored, id: 'deleted', bookingId: 'gone' },
      ],
      3,
    ]);
    const { items } = await service.search('loc', searchDto());
    expect(visits.findByBookingIds).toHaveBeenCalledTimes(1);
    expect(visits.findByBookingIds).toHaveBeenCalledWith('loc', [
      'booking',
      'gone',
    ]);
    expect(items.map((item) => item.visit)).toEqual([visit, null, null]);
  });

  it('attaches the visit to a single review and to update results', async () => {
    const { service } = setup();
    expect((await service.findById('loc', 'review')).visit).toEqual(visit);
    expect(
      (await service.saveReply('loc', 'review', 'Спасибо!', actor)).visit,
    ).toEqual(visit);
    expect(
      (
        await service.setVisibility(
          'loc',
          'review',
          { status: ReviewStatus.PUBLISHED },
          actor,
        )
      ).visit,
    ).toEqual(visit);
  });

  it('keeps the visit out of the audit snapshots', async () => {
    const { events, service } = setup();
    await service.saveReply('loc', 'review', 'Спасибо!', actor);
    const payload = events.publish.mock.calls[0][2].audit;
    expect(JSON.stringify(payload)).not.toContain('Окрашивание');
  });
});

describe('ReviewModerationService.getSummary', () => {
  it('combines the public summary with moderation counters', async () => {
    const { db, aggregates, service } = setup();
    const summary = { count: 3, average: 4.5, distribution: {} };
    aggregates.getLocationSummary.mockResolvedValue(summary);
    db.review.count.mockResolvedValueOnce(2).mockResolvedValueOnce(5);
    await expect(service.getSummary('loc', {})).resolves.toEqual({
      summary,
      hiddenCount: 2,
      unansweredCount: 5,
    });
    expect(db.review.count).toHaveBeenNthCalledWith(1, {
      where: { locationId: 'loc', status: ReviewStatus.HIDDEN },
    });
    expect(db.review.count).toHaveBeenNthCalledWith(2, {
      where: {
        locationId: 'loc',
        status: ReviewStatus.PUBLISHED,
        replyText: null,
      },
    });
  });
});

describe('ReviewModerationService.getSummary for one staff member', () => {
  it('uses the staff summary and scopes the counters to their reviews', async () => {
    const { db, aggregates, service } = setup();
    const summary = { count: 1, average: null, distribution: {} };
    aggregates.getStaffSummary.mockResolvedValue(summary);
    db.review.count.mockResolvedValueOnce(0).mockResolvedValueOnce(1);

    await expect(service.getSummary('loc', { staffId: 's1' })).resolves.toEqual(
      {
        summary,
        hiddenCount: 0,
        unansweredCount: 1,
      },
    );
    expect(aggregates.getStaffSummary).toHaveBeenCalledWith('loc', 's1');
    expect(aggregates.getLocationSummary).not.toHaveBeenCalled();
    expect(db.review.count).toHaveBeenNthCalledWith(1, {
      where: {
        locationId: 'loc',
        staff: { some: { staffId: 's1' } },
        status: ReviewStatus.HIDDEN,
      },
    });
  });
});

describe('ReviewModerationService.getSummary for one client', () => {
  it('uses the client summary and scopes the counters to their reviews', async () => {
    const { db, aggregates, service } = setup();
    const summary = { count: 2, average: null, distribution: {} };
    aggregates.getClientSummary.mockResolvedValue(summary);
    db.review.count.mockResolvedValueOnce(1).mockResolvedValueOnce(0);

    await expect(
      service.getSummary('loc', { clientId: 'c1', staffId: 's1' }),
    ).resolves.toEqual({ summary, hiddenCount: 1, unansweredCount: 0 });
    expect(aggregates.getClientSummary).toHaveBeenCalledWith('loc', 'c1', 's1');
    expect(aggregates.getStaffSummary).not.toHaveBeenCalled();
    expect(db.review.count).toHaveBeenNthCalledWith(1, {
      where: {
        locationId: 'loc',
        staff: { some: { staffId: 's1' } },
        clientId: 'c1',
        status: ReviewStatus.HIDDEN,
      },
    });
  });
});

describe('ReviewModerationService.search filters', () => {
  it.each([
    [true, { not: null }],
    [false, null],
  ])('replied=%s filters by reply presence', async (replied, replyText) => {
    const { db, service } = setup();
    await service.search('loc', searchDto({ replied, clientId: 'c1' }));
    expect(db.review.findMany.mock.calls[0][0].where).toMatchObject({
      clientId: 'c1',
      replyText,
    });
  });

  it('does not filter by reply when replied is absent', async () => {
    const { db, service } = setup();
    await service.search('loc', searchDto());
    expect(db.review.findMany.mock.calls[0][0].where).not.toHaveProperty(
      'replyText',
    );
  });
});

describe('ReviewModerationService.findById', () => {
  it('scopes the lookup to the location and throws REVIEW_NOT_FOUND', async () => {
    const { db, service } = setup(null);
    const error = await service.findById('loc', 'x').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AppException);
    expect((error as AppException).getStatus()).toBe(HttpStatus.NOT_FOUND);
    expect(codeOf(error).code).toBe(ErrorCode.REVIEW_NOT_FOUND.code);
    expect(db.review.findFirst).toHaveBeenCalledWith({
      where: { id: 'x', locationId: 'loc' },
      include: { staff: true },
    });
  });
});

describe('ReviewModerationService.setVisibility', () => {
  it.each([undefined, '', '   '])(
    'hides without a reason (%j)',
    async (reason) => {
      const { db, service } = setup();
      await service.setVisibility(
        'loc',
        'review',
        { status: ReviewStatus.HIDDEN, reason },
        actor,
      );
      const data = db.review.update.mock.calls[0][0].data;
      expect(data).toMatchObject({
        status: ReviewStatus.HIDDEN,
        hiddenReason: null,
      });
      expect(data.hiddenAt).toBeInstanceOf(Date);
    },
  );

  it('hides with a trimmed reason, refreshes the cache and audits', async () => {
    const { db, aggregates, events, service } = setup();
    await service.setVisibility(
      'loc',
      'review',
      { status: ReviewStatus.HIDDEN, reason: ' спам ' },
      actor,
    );
    const data = db.review.update.mock.calls[0][0].data;
    expect(data).toMatchObject({
      status: ReviewStatus.HIDDEN,
      hiddenReason: 'спам',
    });
    expect(data.hiddenAt).toBeInstanceOf(Date);
    expect(aggregates.invalidateLocation).toHaveBeenCalledWith('loc');
    expect(events.publish).toHaveBeenCalledWith(
      db,
      expect.objectContaining({ type: 'review.visibility-changed' }),
      expect.objectContaining({
        locationId: 'loc',
        data: { reviewId: 'review', status: ReviewStatus.HIDDEN },
        audit: expect.objectContaining({
          eventType: AuditEvent.REVIEW_VISIBILITY_CHANGED,
          entityId: 'review',
        }),
      }),
    );
  });

  it('publishing clears the hidden state and ignores a reason', async () => {
    const hidden = {
      ...stored,
      status: ReviewStatus.HIDDEN,
      hiddenAt: new Date(),
      hiddenReason: 'спам',
    };
    const { db, service } = setup(hidden);
    await service.setVisibility(
      'loc',
      'review',
      { status: ReviewStatus.PUBLISHED, reason: 'ignored' },
      actor,
    );
    expect(db.review.update.mock.calls[0][0].data).toEqual({
      status: ReviewStatus.PUBLISHED,
      hiddenAt: null,
      hiddenReason: null,
    });
  });

  it('keeps the original hidden date when only the reason changes', async () => {
    const hiddenAt = new Date('2026-10-01T00:00:00Z');
    const { db, service } = setup({
      ...stored,
      status: ReviewStatus.HIDDEN,
      hiddenAt,
      hiddenReason: 'старая причина',
    });
    await service.setVisibility(
      'loc',
      'review',
      { status: ReviewStatus.HIDDEN, reason: 'новая причина' },
      actor,
    );
    expect(db.review.update.mock.calls[0][0].data.hiddenAt).toBe(hiddenAt);
  });

  it('is a no-op when nothing changes', async () => {
    const { db, aggregates, events, service } = setup();
    await service.setVisibility(
      'loc',
      'review',
      { status: ReviewStatus.PUBLISHED },
      actor,
    );
    expect(db.review.update).not.toHaveBeenCalled();
    expect(aggregates.invalidateLocation).not.toHaveBeenCalled();
    expect(events.publish).not.toHaveBeenCalled();
  });
});

describe('ReviewModerationService replies', () => {
  it('saves a reply stamped with the actor name', async () => {
    const { db, events, service } = setup();
    const review = await service.saveReply('loc', 'review', 'Спасибо!', actor);
    expect(db.review.update.mock.calls[0][0].data).toMatchObject({
      replyText: 'Спасибо!',
      repliedByName: 'Мария Иванова',
    });
    expect(review.repliedAt).toBeInstanceOf(Date);
    expect(events.publish).toHaveBeenCalledWith(
      db,
      expect.objectContaining({ type: 'review.replied' }),
      expect.objectContaining({
        audit: expect.objectContaining({
          eventType: AuditEvent.REVIEW_REPLIED,
        }),
      }),
    );
  });

  it('does nothing when the reply text is unchanged', async () => {
    const { db, events, service } = setup({ ...stored, replyText: 'Спасибо!' });
    await service.saveReply('loc', 'review', 'Спасибо!', actor);
    expect(db.review.update).not.toHaveBeenCalled();
    expect(events.publish).not.toHaveBeenCalled();
  });

  it('saves the first reply only while the review has none', async () => {
    const { db, events, service } = setup();
    const review = await service.saveFirstReply(
      'loc',
      'review',
      'Спасибо!',
      actor,
    );
    expect(db.review.updateMany).toHaveBeenCalledWith({
      where: { id: 'review', replyText: null },
      data: expect.objectContaining({ replyText: 'Спасибо!' }),
    });
    expect(review.replyText).toBe('Спасибо!');
    expect(events.publish).toHaveBeenCalledTimes(1);
  });

  it('refuses the first reply when another one came in between', async () => {
    const { db, events, service } = setup();
    db.review.updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(
      service.saveFirstReply('loc', 'review', 'Спасибо!', actor),
    ).rejects.toMatchObject({
      errorCode: ErrorCode.REVIEW_ALREADY_REPLIED.code,
    });
    expect(events.publish).not.toHaveBeenCalled();
  });

  it('keeps another reply and answers the same one as saved', async () => {
    const { db, service } = setup({ ...stored, replyText: 'Спасибо!' });
    await expect(
      service.saveFirstReply('loc', 'review', 'Другой', actor),
    ).rejects.toMatchObject({
      errorCode: ErrorCode.REVIEW_ALREADY_REPLIED.code,
    });
    const same = await service.saveFirstReply(
      'loc',
      'review',
      'Спасибо!',
      actor,
    );
    expect(same.replyText).toBe('Спасибо!');
    expect(db.review.updateMany).not.toHaveBeenCalled();
  });

  it('deletes a reply', async () => {
    const { db, events, service } = setup({ ...stored, replyText: 'Спасибо!' });
    await service.deleteReply('loc', 'review', actor);
    expect(db.review.update.mock.calls[0][0].data).toEqual({
      replyText: null,
      repliedAt: null,
      repliedByName: null,
    });
    expect(events.publish).toHaveBeenCalledWith(
      db,
      expect.objectContaining({ type: 'review.reply-deleted' }),
      expect.objectContaining({
        audit: expect.objectContaining({
          eventType: AuditEvent.REVIEW_REPLY_DELETED,
        }),
      }),
    );
  });

  it('rejects deleting a missing reply with REVIEW_REPLY_NOT_FOUND', async () => {
    const { db, service } = setup();
    const error = await service
      .deleteReply('loc', 'review', actor)
      .catch((e: unknown) => e);
    expect((error as AppException).getStatus()).toBe(HttpStatus.NOT_FOUND);
    expect(codeOf(error).code).toBe(ErrorCode.REVIEW_REPLY_NOT_FOUND.code);
    expect(db.review.update).not.toHaveBeenCalled();
  });

  it('maps a concurrent delete to REVIEW_NOT_FOUND', async () => {
    const { db, service } = setup();
    db.review.update.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('gone', {
        code: PrismaErrorCode.RECORD_NOT_FOUND,
        clientVersion: 'test',
      }),
    );
    const error = await service
      .saveReply('loc', 'review', 'Спасибо!', actor)
      .catch((e: unknown) => e);
    expect(codeOf(error).code).toBe(ErrorCode.REVIEW_NOT_FOUND.code);
  });
});

describe('ReviewModerationService.delete', () => {
  it('hard deletes, refreshes the cache and audits the last snapshot', async () => {
    const { db, aggregates, events, service } = setup();
    await service.delete('loc', 'review', actor);
    expect(db.review.delete).toHaveBeenCalledWith({ where: { id: 'review' } });
    expect(aggregates.invalidateLocation).toHaveBeenCalledWith('loc');
    expect(events.publish).toHaveBeenCalledWith(
      db,
      expect.objectContaining({ type: 'review.deleted' }),
      expect.objectContaining({
        locationId: 'loc',
        audit: expect.objectContaining({
          eventType: AuditEvent.REVIEW_DELETED,
          entityId: 'review',
        }),
      }),
    );
  });

  it('does not touch another location review', async () => {
    const { db, events, service } = setup(null);
    await expect(service.delete('loc', 'review', actor)).rejects.toBeInstanceOf(
      AppException,
    );
    expect(db.review.delete).not.toHaveBeenCalled();
    expect(events.publish).not.toHaveBeenCalled();
  });
});
