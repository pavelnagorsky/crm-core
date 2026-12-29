import { Logger } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import {
  BookingChannel,
  BookingStatus,
  EmailAudience,
  EmailCancelReason,
  EmailDeliveryMode,
  EmailStatus,
  Prisma,
  PrismaClient,
} from '@prisma/client';
import {
  inTransaction,
  testDb,
} from '../src/shared/database/transactions/testing/test-database.js';
import { AuditActorRole } from '../src/modules/audit/enums/audit-actor-role.enum.js';
import { AuditEntity } from '../src/modules/audit/enums/audit-entity.enum.js';
import {
  BookingCancelled,
  BookingUpdated,
} from '../src/modules/bookings/events/booking.events.js';
import { BookingPendingEmailsSubscriber } from '../src/modules/client-notifications/subscribers/booking-pending-emails.subscriber.js';
import { DomainEventPublisher } from '../src/modules/domain-events/services/domain-event-publisher.service.js';
import { DomainEventTestBus } from '../src/modules/domain-events/testing/domain-event-test-bus.js';
import { EmailLogService } from '../src/modules/notifications/services/email-log.service.js';
import { NotificationsService } from '../src/modules/notifications/services/notifications.service.js';

/**
 * Client emails of a booking queued before a status change are cancelled by the
 * client-notifications subscriber (docs/refactoring-plan.md, D11), against a real PostgreSQL with
 * `DomainEventTestBus`. Needs a migrated database in TEST_DATABASE_URL; everything runs in one
 * transaction that is rolled back.
 */
const url = process.env.TEST_DATABASE_URL;
const ROLLBACK = new Error('rollback');
const actor = { name: 'Ольга', role: AuditActorRole.OWNER };
const before = {
  status: BookingStatus.CONFIRMED,
  startAt: '2026-12-20T10:00:00.000Z',
  endAt: '2026-12-20T11:00:00.000Z',
  staffIds: [],
  serviceIds: [],
  groupSessionId: null,
  partySize: 1,
};

describe.skipIf(!url)('Pending client emails on a booking change', () => {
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
    const subscriber = new BookingPendingEmailsSubscriber(
      testDb(inTx),
      new NotificationsService(
        {} as never,
        {} as never,
        new EmailLogService(testDb(inTx)),
      ),
    );
    const bus = new DomainEventTestBus(tx, [subscriber]);
    const brand = await tx.brand.create({
      data: { name: 'pending-emails e2e' },
    });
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
        startAt: new Date(before.startAt),
        endAt: new Date(before.endAt),
        status: BookingStatus.CONFIRMED,
        channel: BookingChannel.MANUAL,
        clientFirstName: 'Maria',
        clientLastName: 'Test',
      },
    });
    const email = (
      queuedAt: string,
      status: EmailStatus = EmailStatus.QUEUED,
    ) =>
      tx.emailMessage.create({
        data: {
          template: 'booking-reminder',
          audience: EmailAudience.CLIENT,
          deliveryMode: EmailDeliveryMode.QUEUED,
          recipient: 'maria@example.com',
          locationId: location.id,
          bookingId: booking.id,
          status,
          queuedAt: new Date(queuedAt),
        },
      });
    const publish = (
      type: typeof BookingCancelled,
      occurredAt: string,
      data: Record<string, unknown>,
    ) =>
      inTransaction(tx, () =>
        publisher.publish(type, {
          brandId: brand.id,
          locationId: location.id,
          actor,
          subject: { type: AuditEntity.BOOKING, id: booking.id },
          data: {
            bookingId: booking.id,
            before,
            after: {
              ...before,
              status: BookingStatus.CANCELLED,
              servicesTotal: '0.00',
            },
            reason: null,
            ...data,
          },
          occurredAt: new Date(occurredAt),
        }),
      );
    const statusOf = async (id: string) =>
      tx.emailMessage.findUniqueOrThrow({
        where: { id },
        select: { status: true, cancelReason: true },
      });
    return { bus, email, publish, statusOf };
  }

  it('a cancellation cancels the emails queued before it, not the later ones; a repeat changes nothing', async () => {
    await inRolledBackTransaction(async (tx) => {
      const { bus, email, publish, statusOf } = await world(tx);
      const queued = await email('2026-12-05T09:00:00Z');
      const retrying = await email(
        '2026-12-05T09:01:00Z',
        EmailStatus.RETRYING,
      );
      const sent = await email('2026-12-05T09:02:00Z', EmailStatus.SENT);
      const later = await email('2026-12-05T11:00:00Z');
      await publish(BookingCancelled, '2026-12-05T10:00:00Z', {});

      const [cancelled] = await bus.drain();

      const gone = {
        status: EmailStatus.CANCELLED,
        cancelReason: EmailCancelReason.BOOKING_CHANGED,
      };
      expect(await statusOf(queued.id)).toEqual(gone);
      expect(await statusOf(retrying.id)).toEqual(gone);
      expect(await statusOf(sent.id)).toEqual({
        status: EmailStatus.SENT,
        cancelReason: null,
      });
      expect(await statusOf(later.id)).toEqual({
        status: EmailStatus.QUEUED,
        cancelReason: null,
      });

      await tx.domainEvent.update({
        where: { id: cancelled.id },
        data: { dispatchedAt: null },
      });
      await bus.drain();
      expect(
        await tx.emailMessageEvent.count({
          where: { messageId: { in: [queued.id, retrying.id] } },
        }),
      ).toBe(2);
    });
  });

  it('an edit without a move or status change leaves the emails', async () => {
    await inRolledBackTransaction(async (tx) => {
      const { bus, email, publish, statusOf } = await world(tx);
      const queued = await email('2026-12-05T09:00:00Z');
      await publish(BookingUpdated as never, '2026-12-05T10:00:00Z', {
        changed: ['notes'],
      });

      await bus.drain();

      expect((await statusOf(queued.id)).status).toBe(EmailStatus.QUEUED);
    });
  });
});
