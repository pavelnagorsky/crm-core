import { Logger } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import {
  BookingChannel,
  BookingStatus,
  Prisma,
  PrismaClient,
  SmsMessageKind,
} from '@prisma/client';
import {
  inTransaction,
  testDb,
} from '../src/shared/database/transactions/testing/test-database.js';
import { AuditActorRole } from '../src/modules/audit/enums/audit-actor-role.enum.js';
import { AuditEntity } from '../src/modules/audit/enums/audit-entity.enum.js';
import {
  BookingCancelled,
  BookingCreated,
  BookingDeleted,
  BookingRescheduled,
} from '../src/modules/bookings/events/booking.events.js';
import { ClientNoticeChannel } from '../src/modules/client-notifications/enums/client-notice-channel.enum.js';
import { BookingNoticeDue } from '../src/modules/client-notifications/events/client-notifications.events.js';
import { BookingNoticeService } from '../src/modules/client-notifications/services/booking-notice.service.js';
import { ClientNotificationSettingsService } from '../src/modules/client-notifications/services/client-notification-settings.service.js';
import { SmsBookingReader } from '../src/modules/client-notifications/services/sms-booking-reader.service.js';
import { BookingNoticeScheduler } from '../src/modules/client-notifications/subscribers/booking-notice-scheduler.subscriber.js';
import { BookingNoticeSender } from '../src/modules/client-notifications/subscribers/booking-notice-sender.subscriber.js';
import { DomainEventType } from '../src/modules/domain-events/interfaces/domain-event-type.interface.js';
import { DomainEventInbox } from '../src/modules/domain-events/services/domain-event-inbox.service.js';
import { DomainEventPublisher } from '../src/modules/domain-events/services/domain-event-publisher.service.js';
import { toMessage } from '../src/modules/domain-events/services/domain-event-relay.service.js';
import { DomainEventTestBus } from '../src/modules/domain-events/testing/domain-event-test-bus.js';

/**
 * The notice window of staff changes (docs/refactoring-plan.md, D11, Ф4) against a real
 * PostgreSQL: bookings publish their events, `BookingNoticeScheduler` keeps one pending notice per
 * booking, and when the delayed due events come only the last one sends. Emails and SMS are
 * recorded, not composed. Needs a migrated database in TEST_DATABASE_URL; everything runs in one
 * transaction that is rolled back.
 */
const url = process.env.TEST_DATABASE_URL;
const ROLLBACK = new Error('rollback');
const owner = { name: 'Ольга', role: AuditActorRole.OWNER };

// 12:00 in Minsk, by day: each change opens a window of 2 minutes.
const T0 = new Date('2030-01-15T09:00:00Z');
const minute = (n: number) => new Date(T0.getTime() + n * 60_000);
const A = new Date('2030-01-20T10:00:00Z');
const B = new Date('2030-01-21T10:00:00Z');
const C = new Date('2030-01-22T10:00:00Z');
const HOUR = 3_600_000;

describe.skipIf(!url)('Client notice of staff changes', () => {
  const db = new PrismaClient({
    adapter: new PrismaPg({ connectionString: url }),
  });

  beforeAll(() => {
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
  });

  afterAll(() => db.$disconnect());

  async function inRolledBackTransaction(
    run: (tx: Prisma.TransactionClient) => Promise<void>,
  ): Promise<void> {
    await db
      .$transaction(
        async (tx) => {
          await tx.domainEvent.updateMany({
            where: { dispatchedAt: null },
            data: { dispatchedAt: new Date() },
          });
          await run(tx);
          throw ROLLBACK;
        },
        { timeout: 30_000 },
      )
      .catch((error: unknown) => {
        if (error !== ROLLBACK) throw error;
      });
  }

  async function world(tx: Prisma.TransactionClient) {
    const inTx = new Proxy(tx, {
      get: (target, key) =>
        key === '$transaction'
          ? (run: (client: Prisma.TransactionClient) => unknown) => run(tx)
          : (target as unknown as Record<PropertyKey, unknown>)[key],
    }) as never;
    const publisher = new DomainEventPublisher({} as never, testDb(db));
    const notices = new BookingNoticeService(testDb(inTx), publisher);
    const reader = new SmsBookingReader(testDb(inTx));
    const settings = new ClientNotificationSettingsService(testDb(inTx));
    const inbox = new DomainEventInbox(testDb(db));
    const locations = {
      profile: async () => ({ timezone: 'Europe/Minsk' }),
    } as never;
    // Nobody is in the bot of the salon: the way of an SMS.
    const chats = { ofBooking: async () => null } as never;
    const scheduler = new BookingNoticeScheduler(
      testDb(inTx),
      inbox,
      notices,
      locations,
      reader,
      chats,
    );
    const emails = { queueCreated: vi.fn(), queueStatus: vi.fn() };
    const sms = {
      queueEvent: vi.fn(async (..._args: unknown[]) => ({
        channel: ClientNoticeChannel.SMS,
        messageId: null,
      })),
      channel: async () => ClientNoticeChannel.SMS,
    };
    const sender = new BookingNoticeSender(
      testDb(inTx),
      inbox,
      reader,
      notices,
      emails as never,
      sms as never,
      settings,
      locations,
      {} as never,
    );
    const bus = new DomainEventTestBus(tx, [scheduler]);

    const brand = await tx.brand.create({ data: { name: 'notice e2e' } });
    const location = await tx.location.create({
      data: {
        brandId: brand.id,
        name: 'here',
        countryCode: 'BY',
        currency: 'BYN',
        timezone: 'Europe/Minsk',
      },
    });
    const booking = await tx.booking.create({
      data: {
        number: Math.floor(Math.random() * 1000000000) + 1,
        locationId: location.id,
        startAt: A,
        endAt: new Date(A.getTime() + HOUR),
        status: BookingStatus.CONFIRMED,
        channel: BookingChannel.MANUAL,
        clientFirstName: 'Мария',
        clientLastName: 'Тест',
        clientEmail: 'maria@example.com',
        clientPhone: '+375291112233',
      },
    });

    /** What bookings do: one write raises the version, the event of it carries the version and `after`. */
    const publish = async <T extends { bookingId: string }>(
      type: DomainEventType<T>,
      occurredAt: Date,
      data: Omit<T, 'after'>,
    ) => {
      const written = await tx.booking.update({
        where: { id: booking.id },
        data: { version: { increment: 1 } },
      });
      return inTransaction(tx, () =>
        publisher.publish(type, {
          brandId: brand.id,
          locationId: location.id,
          actor: owner,
          subject: {
            type: AuditEntity.BOOKING,
            id: booking.id,
            version: written.version,
          },
          data: {
            ...data,
            after: {
              clientId: null,
              status: written.status,
              startAt: written.startAt.toISOString(),
              endAt: written.endAt.toISOString(),
              staffIds: [],
              serviceIds: [],
              groupSessionId: null,
              partySize: 1,
              servicesTotal: '40.00',
            },
          } as unknown as T,
          occurredAt,
        }),
      );
    };
    const before = (startAt: Date, status = BookingStatus.CONFIRMED) => ({
      status,
      startAt: startAt.toISOString(),
      endAt: new Date(startAt.getTime() + HOUR).toISOString(),
      staffIds: [],
      serviceIds: [],
      groupSessionId: null,
      partySize: 1,
    });

    /** What bookings do: the write, then its event; the scheduler handles it at once. */
    const staff = {
      create: async (at: Date) => {
        await publish(BookingCreated, at, {
          bookingId: booking.id,
          status: BookingStatus.CONFIRMED,
        });
        await bus.drain();
      },
      move: async (from: Date, to: Date, at: Date) => {
        await tx.booking.update({
          where: { id: booking.id },
          data: { startAt: to, endAt: new Date(to.getTime() + HOUR) },
        });
        await publish(BookingRescheduled, at, {
          bookingId: booking.id,
          before: before(from),
          changed: [],
          previousServicesTotal: '40.00',
        });
        await bus.drain();
      },
      cancel: async (startAt: Date, at: Date) => {
        await tx.booking.update({
          where: { id: booking.id },
          data: {
            status: BookingStatus.CANCELLED,
            cancellationReason: 'Мастер заболел',
          },
        });
        await publish(BookingCancelled, at, {
          bookingId: booking.id,
          before: before(startAt),
          reason: 'Мастер заболел',
        });
        await bus.drain();
      },
      remove: async (startAt: Date, at: Date) => {
        await tx.booking.update({
          where: { id: booking.id },
          data: { deletedAt: at },
        });
        await publish(BookingDeleted, at, {
          bookingId: booking.id,
          before: before(startAt),
        });
        await bus.drain();
      },
    };

    /**
     * The windows pass: pg-boss hands over every delayed due event published so far (the relay
     * of the test bus already marked them), each after its time.
     */
    const windowsPass = async () => {
      const rows = await tx.domainEvent.findMany({
        where: {
          type: BookingNoticeDue.type,
          subjectId: booking.id,
          deliverAt: { not: null },
        },
        orderBy: [{ occurredAt: 'asc' }, { id: 'asc' }],
      });
      for (const row of rows)
        await sender.onDue(
          toMessage(row) as never,
          new Date(row.deliverAt!.getTime() + 1_000),
        );
      return rows.length;
    };

    const sent = () => ({
      created: emails.queueCreated.mock.calls.length,
      status: emails.queueStatus.mock.calls.map(
        ([sentBooking, kind, details]) => ({
          kind,
          startAt: (sentBooking as { startAt: Date }).startAt,
          details,
        }),
      ),
      sms: sms.queueEvent.mock.calls.map(([, kind]) => kind as SmsMessageKind),
    });
    const pending = () =>
      tx.bookingClientNotice.findUnique({ where: { bookingId: booking.id } });
    return { staff, windowsPass, sent, pending };
  }

  it('create -> move -> move inside the creation window: one confirmation with the final time', async () => {
    await inRolledBackTransaction(async (tx) => {
      const { staff, windowsPass, sent, pending } = await world(tx);
      await staff.create(minute(0));
      await staff.move(A, B, minute(1));
      await staff.move(B, C, minute(2));

      expect(await windowsPass()).toBe(3);

      expect(sent()).toEqual({
        created: 1,
        status: [],
        sms: [SmsMessageKind.STAFF_CREATED],
      });
      expect((await pending())?.dueAt ?? null).toBeNull();
    });
  });

  it('after the confirmation went out, move -> move in one window: one notice, «было» from the first move, «стало» the last', async () => {
    await inRolledBackTransaction(async (tx) => {
      const { staff, windowsPass, sent } = await world(tx);
      await staff.create(minute(0));
      await windowsPass();

      await staff.move(A, B, minute(10));
      await staff.move(B, C, minute(11));
      await windowsPass();

      expect(sent()).toEqual({
        created: 1,
        status: [
          {
            kind: 'RESCHEDULED',
            startAt: C,
            // The booking of this test has no items: what the client knew costs 0.00.
            details: { previousStartAt: A, previousServicesTotal: '0.00' },
          },
        ],
        sms: [SmsMessageKind.STAFF_CREATED, SmsMessageKind.STAFF_RESCHEDULED],
      });
    });
  });

  it('after the confirmation went out, move -> cancel in one window: only the cancellation', async () => {
    await inRolledBackTransaction(async (tx) => {
      const { staff, windowsPass, sent } = await world(tx);
      await staff.create(minute(0));
      await windowsPass();

      await staff.move(A, B, minute(10));
      await staff.cancel(B, minute(11));
      await windowsPass();

      expect(sent().status).toEqual([
        {
          kind: 'CANCELLED',
          startAt: B,
          details: { cancellationReason: 'Мастер заболел' },
        },
      ]);
      expect(sent().sms).toEqual([
        SmsMessageKind.STAFF_CREATED,
        SmsMessageKind.STAFF_CANCELLED,
      ]);
    });
  });

  it('create -> move -> cancel inside the creation window: the client never heard of it, nothing goes', async () => {
    await inRolledBackTransaction(async (tx) => {
      const { staff, windowsPass, sent, pending } = await world(tx);
      await staff.create(minute(0));
      await staff.move(A, B, minute(1));
      await staff.cancel(B, minute(2));
      await windowsPass();

      expect(sent()).toEqual({ created: 0, status: [], sms: [] });
      expect((await pending())?.dueAt ?? null).toBeNull();
    });
  });

  it('create -> delete inside the window: nothing goes and no notice is left', async () => {
    await inRolledBackTransaction(async (tx) => {
      const { staff, windowsPass, sent, pending } = await world(tx);
      await staff.create(minute(0));
      expect(await pending()).not.toBeNull();
      await staff.remove(A, minute(1));
      expect(await pending()).toBeNull();
      await windowsPass();

      expect(sent()).toEqual({ created: 0, status: [], sms: [] });
    });
  });
});
