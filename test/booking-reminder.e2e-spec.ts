import { Logger } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import {
  BookingChannel,
  BookingStatus,
  Prisma,
  PrismaClient,
  SmsConnectionStatus,
  SmsMessageKind,
  SmsProviderKind,
  SmsReminderKind,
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
  BookingRescheduled,
} from '../src/modules/bookings/events/booking.events.js';
import { BookingReachService } from '../src/modules/bookings/services/booking-reach.service.js';
import { BookingReminderDue } from '../src/modules/client-notifications/events/client-notifications.events.js';
import { BookingReminderService } from '../src/modules/client-notifications/services/booking-reminder.service.js';
import { ClientNotificationSettingsService } from '../src/modules/client-notifications/services/client-notification-settings.service.js';
import { ReminderSmsService } from '../src/modules/client-notifications/services/reminder-sms.service.js';
import { SmsBookingReader } from '../src/modules/client-notifications/services/sms-booking-reader.service.js';
import { SmsMessageService } from '../src/modules/client-notifications/services/sms-message.service.js';
import { SmsOutboxService } from '../src/modules/client-notifications/services/sms-outbox.service.js';
import { SmsReadyConnectionService } from '../src/modules/client-notifications/services/sms-ready-connection.service.js';
import { BookingReminderScheduler } from '../src/modules/client-notifications/subscribers/booking-reminder-scheduler.subscriber.js';
import { BookingReminderSender } from '../src/modules/client-notifications/subscribers/booking-reminder-sender.subscriber.js';
import { DomainEventType } from '../src/modules/domain-events/interfaces/domain-event-type.interface.js';
import { DomainEventInbox } from '../src/modules/domain-events/services/domain-event-inbox.service.js';
import { DomainEventPublisher } from '../src/modules/domain-events/services/domain-event-publisher.service.js';
import { toMessage } from '../src/modules/domain-events/services/domain-event-relay.service.js';
import { DomainEventTestBus } from '../src/modules/domain-events/testing/domain-event-test-bus.js';

/**
 * SMS reminders as a row and a delayed event per booking (docs/refactoring-plan.md, Ф8) against a
 * real PostgreSQL: bookings publish their events, `BookingReminderScheduler` keeps the row, and the
 * due event sends once. Needs a migrated database in TEST_DATABASE_URL; everything runs in one
 * transaction that is rolled back.
 */
const url = process.env.TEST_DATABASE_URL;
const ROLLBACK = new Error('rollback');
const owner = { name: 'Ольга', role: AuditActorRole.OWNER };
const HOUR = 3_600_000;

// 13:00 and 14:00 in Minsk; a reminder 1 hour before.
const A = new Date('2030-01-20T10:00:00Z');
const B = new Date('2030-01-21T11:00:00Z');
const T0 = new Date('2030-01-15T09:00:00Z');

describe.skipIf(!url)('SMS reminders of bookings', () => {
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
    const reader = new SmsBookingReader(testDb(inTx));
    const settings = new ClientNotificationSettingsService(testDb(inTx));
    const messages = new SmsMessageService(testDb(inTx));
    const locations = {
      profile: async () => ({
        timezone: 'Europe/Minsk',
        currency: 'BYN',
        salon: 'Лотос',
        address: '',
        locationPhone: '',
      }),
    } as never;
    // Nobody is in the bot of the salon: the way of an SMS.
    const bot = { reminderKeys: async () => [] } as never;
    const reminders = new BookingReminderService(
      testDb(inTx),
      publisher,
      reader,
      settings,
      locations,
      messages,
      bot,
    );
    const inbox = new DomainEventInbox(testDb(db));
    const scheduler = new BookingReminderScheduler(testDb(inTx), reminders);
    // The job is not sent: the test reads the rows.
    const outbox = new SmsOutboxService(messages, {
      send: async () => undefined,
    } as never);

    const brand = await tx.brand.create({ data: { name: 'reminder e2e' } });
    const location = await tx.location.create({
      data: {
        brandId: brand.id,
        name: 'here',
        countryCode: 'BY',
        currency: 'BYN',
        timezone: 'Europe/Minsk',
      },
    });
    const connection = {
      status: SmsConnectionStatus.ACTIVE as SmsConnectionStatus,
      sender: 'Lotos',
      provider: SmsProviderKind.ROCKET_SMS,
    };
    const sender = new BookingReminderSender(
      testDb(inTx),
      inbox,
      reminders,
      reader,
      locations,
      new ReminderSmsService(
        settings,
        new SmsReadyConnectionService({
          active: async () => connection,
        } as never),
        locations,
        outbox,
        { url: async () => 'k.by/x' } as never,
      ),
      { ofBooking: async () => null } as never,
      bot,
    );
    const bus = new DomainEventTestBus(tx, [scheduler]);
    await tx.locationSmsReminder.create({
      data: {
        locationId: location.id,
        position: 1,
        enabled: true,
        kind: SmsReminderKind.HOURS_BEFORE,
        hours: 1,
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
        clientPhone: '+375291112233',
      },
    });

    const publish = <T,>(type: DomainEventType<T>, data: T) =>
      inTransaction(tx, () =>
        publisher.publish(type, {
          brandId: brand.id,
          locationId: location.id,
          actor: owner,
          subject: { type: AuditEntity.BOOKING, id: booking.id },
          data,
          occurredAt: T0,
        }),
      );
    const before = (startAt: Date) => ({
      status: BookingStatus.CONFIRMED,
      startAt: startAt.toISOString(),
      endAt: new Date(startAt.getTime() + HOUR).toISOString(),
      staffIds: [],
      serviceIds: [],
      groupSessionId: null,
      partySize: 1,
    });

    const after = (startAt: Date, status: BookingStatus) => ({
      ...before(startAt),
      status,
      servicesTotal: '40.00',
    });

    const act = {
      create: async () => {
        await publish(BookingCreated, {
          bookingId: booking.id,
          status: BookingStatus.CONFIRMED,
          after: after(A, BookingStatus.CONFIRMED),
        });
        await bus.drain();
      },
      move: async (from: Date, to: Date) => {
        await tx.booking.update({
          where: { id: booking.id },
          data: { startAt: to, endAt: new Date(to.getTime() + HOUR) },
        });
        await publish(BookingRescheduled, {
          bookingId: booking.id,
          before: before(from),
          after: after(to, BookingStatus.CONFIRMED),
          changed: [],
          previousServicesTotal: '40.00',
        });
        await bus.drain();
      },
      cancel: async (startAt: Date) => {
        await tx.booking.update({
          where: { id: booking.id },
          data: { status: BookingStatus.CANCELLED },
        });
        await publish(BookingCancelled, {
          bookingId: booking.id,
          before: before(startAt),
          after: after(startAt, BookingStatus.CANCELLED),
          reason: null,
        });
        await bus.drain();
      },
    };

    const dueEvents = () =>
      tx.domainEvent.findMany({
        where: {
          type: BookingReminderDue.type,
          subjectId: booking.id,
          deliverAt: { not: null },
        },
        orderBy: [{ occurredAt: 'asc' }, { id: 'asc' }],
      });
    /** pg-boss hands over every delayed due event published so far, each after its time. */
    const dueEventsFire = async () => {
      const rows = await dueEvents();
      for (const row of rows)
        await sender.onDue(
          toMessage(row) as never,
          new Date(row.deliverAt!.getTime() + 1_000),
        );
      return rows.length;
    };
    const row = () =>
      tx.bookingReminder.findUnique({ where: { bookingId: booking.id } });
    const sent = () =>
      tx.smsMessage.findMany({
        where: { bookingId: booking.id, kind: SmsMessageKind.REMINDER },
        orderBy: { sendAt: 'asc' },
      });
    return {
      connection,
      sender,
      act,
      dueEvents,
      dueEventsFire,
      row,
      sent,
      reminders,
      location,
      tx,
    };
  }

  const hourBefore = (start: Date) => new Date(start.getTime() - HOUR);

  it('create: a row and a delayed event at the reminder time', async () => {
    await inRolledBackTransaction(async (tx) => {
      const { act, row, dueEvents } = await world(tx);
      await act.create();
      expect((await row())?.sendAt).toEqual(hourBefore(A));
      const events = await dueEvents();
      expect(events).toHaveLength(1);
      expect(events[0].deliverAt).toEqual(hourBefore(A));
    });
  });

  it('reschedule: the row takes the new time, the old event sends nothing, the new one sends once', async () => {
    await inRolledBackTransaction(async (tx) => {
      const { act, row, dueEventsFire, sent } = await world(tx);
      await act.create();
      await act.move(A, B);
      expect((await row())?.sendAt).toEqual(hourBefore(B));

      expect(await dueEventsFire()).toBe(2);
      const messages = await sent();
      expect(messages).toHaveLength(1);
      expect(messages[0].sendAt).toEqual(hourBefore(B));
      expect(await row()).toBeNull();

      // The same events again (redelivery): still one SMS.
      await dueEventsFire();
      expect(await sent()).toHaveLength(1);
    });
  });

  it('moved closer than the reminder: nothing goes for the moment that has passed', async () => {
    await inRolledBackTransaction(async (tx) => {
      const { act, row, dueEvents, sent } = await world(tx);
      await act.create();
      const soon = new Date(Date.now() + HOUR / 2);
      await act.move(A, soon);
      expect(await row()).toBeNull();
      expect(await dueEvents()).toHaveLength(1);
      expect(await sent()).toHaveLength(0);
    });
  });

  it('the mark «not reached» touches neither the version nor `updatedAt`', async () => {
    await inRolledBackTransaction(async (tx) => {
      const { location } = await world(tx);
      const read = () =>
        tx.booking.findFirstOrThrow({ where: { locationId: location.id } });
      const { clientNotReachedAt, ...before } = await read();
      expect(clientNotReachedAt).toBeNull();
      const reach = new BookingReachService(testDb(tx));
      await inTransaction(tx, () => reach.markNotReached(before.id, T0));
      expect(await read()).toEqual({ ...before, clientNotReachedAt: T0 });
      await reach.markReached(before.id);
      expect(await read()).toEqual({ ...before, clientNotReachedAt: null });
    });
  });

  it('connection not ready: the reminder is tried again in 15 minutes, once ready it is sent once', async () => {
    await inRolledBackTransaction(async (tx) => {
      const { act, row, dueEvents, sender, sent, connection } = await world(tx);
      await act.create();
      connection.status = SmsConnectionStatus.AUTH_FAILED;
      const first = (await dueEvents())[0];
      const at = new Date(first.deliverAt!.getTime() + 1_000);
      await sender.onDue(toMessage(first) as never, at);
      expect(await sent()).toHaveLength(0);
      const retryAt = new Date(at.getTime() + 15 * 60_000);
      expect((await row())?.sendAt).toEqual(retryAt);
      const events = await dueEvents();
      expect(events).toHaveLength(2);

      connection.status = SmsConnectionStatus.ACTIVE;
      await sender.onDue(toMessage(events[1]) as never, retryAt);
      expect(await sent()).toHaveLength(1);
      expect(await row()).toBeNull();
    });
  });

  it('connection never ready before the visit: the row is dropped', async () => {
    await inRolledBackTransaction(async (tx) => {
      const { act, row, dueEvents, sender, sent, connection } = await world(tx);
      await act.create();
      connection.status = SmsConnectionStatus.AUTH_FAILED;
      const first = (await dueEvents())[0];
      await sender.onDue(
        toMessage(first) as never,
        new Date(A.getTime() - 10 * 60_000),
      );
      expect(await sent()).toHaveLength(0);
      expect(await row()).toBeNull();
    });
  });

  it('cancel: the row goes and nothing is sent', async () => {
    await inRolledBackTransaction(async (tx) => {
      const { act, row, dueEventsFire, sent } = await world(tx);
      await act.create();
      await act.cancel(A);
      expect(await row()).toBeNull();
      await dueEventsFire();
      expect(await sent()).toHaveLength(0);
    });
  });

  it('a booking cancelled after the row was made: the due event sends nothing', async () => {
    await inRolledBackTransaction(async (tx) => {
      const { act, row, dueEventsFire, sent } = await world(tx);
      await act.create();
      // Changed without an event (a missed one): the sender still looks at the booking.
      await tx.booking.update({
        where: { id: (await row())!.bookingId },
        data: { status: BookingStatus.CANCELLED },
      });
      await dueEventsFire();
      expect(await sent()).toHaveLength(0);
      expect(await row()).toBeNull();
    });
  });

  it('switched-off reminders: no row, nothing sent; switching on again fills the row', async () => {
    await inRolledBackTransaction(async (tx) => {
      const { act, row, dueEventsFire, sent, reminders, location } =
        await world(tx);
      await tx.locationSmsReminder.updateMany({
        where: { locationId: location.id },
        data: { enabled: false },
      });
      await act.create();
      expect(await row()).toBeNull();
      await dueEventsFire();
      expect(await sent()).toHaveLength(0);

      await tx.locationSmsReminder.updateMany({
        where: { locationId: location.id },
        data: { enabled: true },
      });
      await reminders.resyncLocation(location.id, T0);
      expect((await row())?.sendAt).toEqual(hourBefore(A));

      await tx.locationSmsReminder.updateMany({
        where: { locationId: location.id },
        data: { enabled: false },
      });
      await reminders.resyncLocation(location.id, T0);
      expect(await row()).toBeNull();
    });
  });
});
