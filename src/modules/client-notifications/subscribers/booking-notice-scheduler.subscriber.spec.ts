import {
  BookingClientNotice,
  BookingClientNoticeType,
  BookingStatus,
  Prisma,
} from '@prisma/client';
import { AuditActorRole } from '../../audit/enums/audit-actor-role.enum.js';
import { DomainEventMessage } from '../../domain-events/interfaces/domain-event-message.interface.js';
import { RecordingPublisher } from '../../domain-events/testing/recording-publisher.js';
import { BookingNoticeDue } from '../events/client-notifications.events.js';
import { NoticeBooking } from '../interfaces/notice-booking.interface.js';
import { defaultClientNotifications } from '../rules/client-notification-defaults.rules.js';
import { BookingNoticeService } from '../services/booking-notice.service.js';
import { BookingNoticeScheduler } from './booking-notice-scheduler.subscriber.js';

// 13:00 in Minsk: the window ends at 13:02, by day.
const CREATED_AT = '2026-12-04T10:00:00.000Z';
const A = new Date('2026-12-10T10:00:00Z');
const B = new Date('2026-12-11T10:00:00Z');
const C = new Date('2026-12-12T10:00:00Z');
const plusWindow = (iso: string) => new Date(new Date(iso).getTime() + 120_000);

function visit(overrides: Partial<NoticeBooking> = {}): NoticeBooking {
  return {
    id: 'b1',
    locationId: 'l1',
    status: BookingStatus.CONFIRMED,
    startAt: A,
    endAt: new Date(A.getTime() + 3_600_000),
    createdAt: new Date(CREATED_AT),
    clientPhone: '+375291112233',
    clientEmail: 'anna@example.com',
    clientFirstName: 'Анна',
    clientLastName: 'Петрова',
    notifyClient: true,
    cancellationReason: null,
    staffNames: ['Ольга'],
    items: [],
    ...overrides,
  };
}

let nextId = 0;
function event<T>(
  type: string,
  data: T,
  occurredAt: string,
  role: AuditActorRole = AuditActorRole.OWNER,
): DomainEventMessage<T> {
  return {
    id: `e${++nextId}`,
    type,
    version: 1,
    occurredAt,
    brandId: 'br1',
    locationId: 'l1',
    actor: { name: 'Ольга', role },
    subject: { type: 'BOOKING', id: 'b1' },
    data,
  };
}

const before = (
  startAt: Date,
  status: BookingStatus = BookingStatus.CONFIRMED,
) => ({
  status,
  startAt: startAt.toISOString(),
  endAt: new Date(startAt.getTime() + 3_600_000).toISOString(),
  staffIds: ['s1'],
  serviceIds: ['sv1'],
});

/** The notice table in memory, the real `BookingNoticeService` and a recording publisher. */
function setup(current: NoticeBooking | null = visit()) {
  const rows = new Map<string, BookingClientNotice>();
  const handled = new Set<string>();
  const tx = {
    $executeRaw: vi.fn(),
    bookingClientNotice: {
      findUnique: vi.fn(
        async ({ where }: { where: { bookingId: string } }) =>
          rows.get(where.bookingId) ?? null,
      ),
      upsert: vi.fn(
        async ({
          where,
          update,
        }: {
          where: { bookingId: string };
          update: Omit<BookingClientNotice, 'bookingId' | 'updatedAt'>;
        }) =>
          rows.set(where.bookingId, {
            bookingId: where.bookingId,
            updatedAt: new Date(),
            ...update,
          }),
      ),
      deleteMany: vi.fn(async ({ where }: { where: { bookingId: string } }) =>
        rows.delete(where.bookingId),
      ),
    },
  };
  const db = {
    $transaction: vi.fn(async (run: (client: typeof tx) => unknown) => run(tx)),
  };
  const inbox = {
    claim: vi.fn(async (_tx: unknown, message: { id: string }) => {
      if (handled.has(message.id)) return false;
      handled.add(message.id);
      return true;
    }),
  };
  const state = { booking: current };
  const reader = { findForNotice: vi.fn(async () => state.booking) };
  const recorder = new RecordingPublisher();
  const settings = {
    get: vi.fn().mockResolvedValue(defaultClientNotifications('l1')),
  };
  const locations = {
    profile: vi.fn().mockResolvedValue({ timezone: 'Europe/Minsk' }),
  };
  const scheduler = new BookingNoticeScheduler(
    db as never,
    inbox as never,
    reader as never,
    new BookingNoticeService(db as never, recorder.publisher),
    settings as never,
    locations as never,
  );
  const notice = () => rows.get('b1') ?? null;
  const due = () =>
    recorder.published
      .filter((e) => e.type === BookingNoticeDue.type)
      .map((e) => e.input);
  return { scheduler, state, notice, due, tx, recorder };
}

describe('BookingNoticeScheduler', () => {
  it('a staff creation queues the confirmation and its delayed due event, under the booking lock', async () => {
    const ctx = setup();
    await ctx.scheduler.onCreated(
      event(
        'booking.created',
        { bookingId: 'b1', status: BookingStatus.CONFIRMED },
        CREATED_AT,
      ),
    );
    expect(ctx.notice()).toMatchObject({
      type: BookingClientNoticeType.CREATED,
      sendAt: plusWindow(CREATED_AT),
    });
    expect(ctx.tx.$executeRaw).toHaveBeenCalled();
    const [due] = ctx.due();
    expect(due).toMatchObject({
      deliverAt: plusWindow(CREATED_AT),
      subject: { type: 'BOOKING', id: 'b1' },
      data: { bookingId: 'b1', sendAt: plusWindow(CREATED_AT).toISOString() },
    });
    expect(ctx.recorder.published[0].tx).toBe(ctx.tx);
  });

  it('an online booking queues nothing here: the client is told at once', async () => {
    const ctx = setup();
    await ctx.scheduler.onCreated(
      event(
        'booking.created',
        { bookingId: 'b1', status: BookingStatus.CONFIRMED },
        CREATED_AT,
        AuditActorRole.CLIENT,
      ),
    );
    expect(ctx.notice()).toBeNull();
    ctx.recorder.expectNotPublished();
  });

  it('a series of staff moves ends in one move notice from the first start; the send time follows the last move', async () => {
    const ctx = setup();
    ctx.state.booking = visit({ startAt: B });
    await ctx.scheduler.onRescheduled(
      event(
        'booking.rescheduled',
        {
          bookingId: 'b1',
          before: before(A),
          changed: [],
          previousServicesTotal: '40.00',
        },
        CREATED_AT,
      ),
    );
    ctx.state.booking = visit({ startAt: C });
    const second = '2026-12-04T10:01:00.000Z';
    await ctx.scheduler.onRescheduled(
      event(
        'booking.rescheduled',
        {
          bookingId: 'b1',
          before: before(B),
          changed: [],
          previousServicesTotal: '55.00',
        },
        second,
      ),
    );
    expect(ctx.notice()).toMatchObject({
      type: BookingClientNoticeType.RESCHEDULED,
      sendAt: plusWindow(second),
      fromStartAt: A,
      fromTotal: new Prisma.Decimal('40.00'),
    });
    expect(ctx.due().map((due) => due.deliverAt)).toEqual([
      plusWindow(CREATED_AT),
      plusWindow(second),
    ]);
  });

  it('moving back to the first start drops the notice', async () => {
    const ctx = setup();
    ctx.state.booking = visit({ startAt: B });
    await ctx.scheduler.onRescheduled(
      event(
        'booking.rescheduled',
        {
          bookingId: 'b1',
          before: before(A),
          changed: [],
          previousServicesTotal: '40.00',
        },
        CREATED_AT,
      ),
    );
    ctx.state.booking = visit({ startAt: A });
    await ctx.scheduler.onRescheduled(
      event(
        'booking.rescheduled',
        {
          bookingId: 'b1',
          before: before(B),
          changed: [],
          previousServicesTotal: '40.00',
        },
        CREATED_AT,
      ),
    );
    expect(ctx.notice()).toBeNull();
  });

  it('a client move drops a pending staff move', async () => {
    const ctx = setup();
    ctx.state.booking = visit({ startAt: B });
    await ctx.scheduler.onRescheduled(
      event(
        'booking.rescheduled',
        {
          bookingId: 'b1',
          before: before(A),
          changed: [],
          previousServicesTotal: '40.00',
        },
        CREATED_AT,
      ),
    );
    await ctx.scheduler.onRescheduled(
      event(
        'booking.rescheduled',
        {
          bookingId: 'b1',
          before: before(B),
          changed: [],
          previousServicesTotal: '40.00',
        },
        CREATED_AT,
        AuditActorRole.CLIENT,
      ),
    );
    expect(ctx.notice()).toBeNull();
  });

  it('a staff cancellation after a move keeps where it moved from; restoring brings the move back', async () => {
    const ctx = setup();
    ctx.state.booking = visit({ startAt: B });
    await ctx.scheduler.onRescheduled(
      event(
        'booking.rescheduled',
        {
          bookingId: 'b1',
          before: before(A),
          changed: [],
          previousServicesTotal: '40.00',
        },
        CREATED_AT,
      ),
    );
    ctx.state.booking = visit({ startAt: B, status: BookingStatus.CANCELLED });
    await ctx.scheduler.onCancelled(
      event(
        'booking.cancelled',
        { bookingId: 'b1', before: before(B), reason: null },
        CREATED_AT,
      ),
    );
    expect(ctx.notice()).toMatchObject({
      type: BookingClientNoticeType.CANCELLED,
      fromStartAt: A,
    });
    ctx.state.booking = visit({ startAt: B });
    await ctx.scheduler.onRestored(
      event(
        'booking.restored',
        { bookingId: 'b1', before: before(B, BookingStatus.CANCELLED) },
        CREATED_AT,
      ),
    );
    expect(ctx.notice()).toMatchObject({
      type: BookingClientNoticeType.RESCHEDULED,
      fromStartAt: A,
    });
  });

  it('a cancellation inside the creation window tells the client nothing', async () => {
    const ctx = setup();
    await ctx.scheduler.onCreated(
      event(
        'booking.created',
        { bookingId: 'b1', status: BookingStatus.CONFIRMED },
        CREATED_AT,
      ),
    );
    ctx.state.booking = visit({ status: BookingStatus.CANCELLED });
    await ctx.scheduler.onCancelled(
      event(
        'booking.cancelled',
        { bookingId: 'b1', before: before(A), reason: null },
        CREATED_AT,
      ),
    );
    expect(ctx.notice()).toBeNull();
  });

  it('completion, a no-show, deletion and a deleted booking drop the notice', async () => {
    const closing = [
      (s: BookingNoticeScheduler) =>
        s.onClosed(event('booking.completed', { bookingId: 'b1' }, CREATED_AT)),
      (s: BookingNoticeScheduler) =>
        s.onStatusChanged(
          event(
            'booking.status-changed',
            {
              bookingId: 'b1',
              from: BookingStatus.CONFIRMED,
              to: BookingStatus.NO_SHOW,
            },
            CREATED_AT,
          ),
        ),
      (s: BookingNoticeScheduler) =>
        s.onClosed(
          event(
            'booking.deleted',
            { bookingId: 'b1', before: before(A) },
            CREATED_AT,
          ),
        ),
    ];
    for (const close of closing) {
      const ctx = setup();
      await ctx.scheduler.onCreated(
        event(
          'booking.created',
          { bookingId: 'b1', status: BookingStatus.CONFIRMED },
          CREATED_AT,
        ),
      );
      await close(ctx.scheduler);
      expect(ctx.notice()).toBeNull();
    }

    const gone = setup();
    await gone.scheduler.onCreated(
      event(
        'booking.created',
        { bookingId: 'b1', status: BookingStatus.CONFIRMED },
        CREATED_AT,
      ),
    );
    gone.state.booking = null;
    await gone.scheduler.onRescheduled(
      event(
        'booking.rescheduled',
        {
          bookingId: 'b1',
          before: before(A),
          changed: [],
          previousServicesTotal: '40.00',
        },
        CREATED_AT,
      ),
    );
    expect(gone.notice()).toBeNull();
  });

  it('a status change between active statuses keeps the notice', async () => {
    const ctx = setup();
    await ctx.scheduler.onCreated(
      event(
        'booking.created',
        { bookingId: 'b1', status: BookingStatus.CONFIRMED },
        CREATED_AT,
      ),
    );
    await ctx.scheduler.onStatusChanged(
      event(
        'booking.status-changed',
        {
          bookingId: 'b1',
          from: BookingStatus.NO_SHOW,
          to: BookingStatus.CONFIRMED,
        },
        CREATED_AT,
      ),
    );
    expect(ctx.notice()?.type).toBe(BookingClientNoticeType.CREATED);
  });

  it('a redelivered event changes nothing and publishes nothing again', async () => {
    const ctx = setup();
    const created = event(
      'booking.created',
      { bookingId: 'b1', status: BookingStatus.CONFIRMED },
      CREATED_AT,
    );
    await ctx.scheduler.onCreated(created);
    await ctx.scheduler.onCreated(created);
    expect(ctx.due()).toHaveLength(1);
  });
});
