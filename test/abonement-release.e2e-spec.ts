import { Logger } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import {
  AbonementChoiceMode,
  AbonementCounterMode,
  AbonementStartMode,
  BookingChannel,
  BookingStatus,
  LoyaltyAccountStatus,
  LoyaltyAccountType,
  OrderItemType,
  Prisma,
  PrismaClient,
  ValidityUnit,
} from '@prisma/client';
import {
  inTransaction,
  testDb,
} from '../src/shared/database/transactions/testing/test-database.js';
import { AuditActorRole } from '../src/modules/audit/enums/audit-actor-role.enum.js';
import { AuditEntity } from '../src/modules/audit/enums/audit-entity.enum.js';
import { BookingUpdated } from '../src/modules/bookings/events/booking.events.js';
import { BookingEventsService } from '../src/modules/bookings/services/booking-events.service.js';
import { BookingAbonementReleaseService } from '../src/modules/bookings/services/write/booking-abonement-release.service.js';
import { BookingAbonementReleaseSubscriber } from '../src/modules/bookings/subscribers/booking-abonement-release.subscriber.js';
import { DomainEventPublisher } from '../src/modules/domain-events/services/domain-event-publisher.service.js';
import { DomainEventTestBus } from '../src/modules/domain-events/testing/domain-event-test-bus.js';
import {
  AbonementClientChanged,
  AbonementFrozen,
  AbonementRefunded,
} from '../src/modules/loyalty-abonements/events/abonement.events.js';
import { AbonementVoided } from '../src/modules/loyalty/events/loyalty.events.js';
import { LoyaltyLedgerFacade } from '../src/modules/loyalty/loyalty-ledger.facade.js';
import { LoyaltyFacade } from '../src/modules/loyalty/loyalty.facade.js';
import { AbonementLedgerService } from '../src/modules/loyalty/services/abonement-ledger.service.js';
import { CertificateLedgerService } from '../src/modules/loyalty/services/certificate-ledger.service.js';
import { LoyaltyAccountsService } from '../src/modules/loyalty/services/loyalty-accounts.service.js';
import { LoyaltyJournalService } from '../src/modules/loyalty/services/loyalty-journal.service.js';

/**
 * Future bookings leave an abonement through events (docs/refactoring-plan.md, D10): the loyalty
 * events run through `BookingAbonementReleaseSubscriber` with `DomainEventTestBus` against a real
 * PostgreSQL. Needs a migrated database in TEST_DATABASE_URL; everything runs in one transaction
 * that is rolled back.
 */
const url = process.env.TEST_DATABASE_URL;
const ROLLBACK = new Error('rollback');
const actor = { name: 'Ольга', role: AuditActorRole.OWNER };
/** A local day of Minsk far ahead, so every booking is in the future. */
const DAY = '2030-01-10';

describe.skipIf(!url)('Abonement release on PostgreSQL', () => {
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
    let serial = 0;
    const counters = { next: async () => ++serial } as never;
    const none = {} as never;
    const publisher = new DomainEventPublisher(
      {
        record: async () => undefined,
      } as never,
      testDb(db),
    );
    const journal = new LoyaltyJournalService(testDb(db));
    const certificates = new CertificateLedgerService(
      counters,
      journal,
      testDb(db),
    );
    const ledger = new AbonementLedgerService(counters, journal, testDb(db));
    const loyalty = new LoyaltyFacade(
      new LoyaltyLedgerFacade(
        journal,
        publisher,
        certificates,
        ledger,
        none,
        testDb(db),
      ),
      certificates,
      ledger,
      journal,
      new LoyaltyAccountsService(testDb(inTx)),
      none,
      none,
      none,
      none,
      none,
      { get: () => ({ domain: 'https://klendo.by' }) } as never,
      none,
      none,
      none,
      none,
      none,
    );
    const release = new BookingAbonementReleaseService(
      testDb(inTx),
      { planRelease: async () => null } as never,
      new BookingEventsService(
        publisher,
        {
          getLocale: async () => ({
            currency: 'BYN',
            timezone: 'Europe/Minsk',
          }),
        } as never,
        testDb(db),
      ),
    );
    const bus = new DomainEventTestBus(tx, [
      new BookingAbonementReleaseSubscriber(testDb(inTx), loyalty, release),
    ]);

    const brand = await tx.brand.create({
      data: { name: 'abonement-release e2e' },
    });
    const location = await tx.location.create({
      data: {
        brandId: brand.id,
        name: 'Центр',
        countryCode: 'BY',
        currency: 'BYN',
        timezone: 'Europe/Minsk',
      },
    });
    const staff = await tx.staff.create({
      data: { kind: 'PERSON', locationId: location.id, name: 'Anna' },
    });
    const service = await tx.service.create({
      data: {
        performerKind: 'PERSON',
        durationMode: 'FIXED',
        locationId: location.id,
        title: 'Massage',
        price: 40,
        durationMinutes: 60,
      },
    });
    const client = (phone: string) =>
      tx.client.create({
        data: {
          brandId: brand.id,
          firstName: 'Maria',
          lastName: 'Test',
          phone,
        },
      });
    const maria = await client('+375290000001');
    const olga = await client('+375290000002');

    const template = await tx.abonementTemplate.create({
      data: {
        brandId: brand.id,
        name: 'Massage x10',
        price: 100,
        counterMode: AbonementCounterMode.SHARED,
        visits: 10,
        validityValue: 12,
        validityUnit: ValidityUnit.MONTH,
        startMode: AbonementStartMode.ON_SALE,
      },
    });
    const line = await tx.abonementTemplateLine.create({
      data: {
        templateId: template.id,
        title: 'Massage',
        sortOrder: 0,
        services: {
          create: { serviceId: service.id, locationId: location.id },
        },
      },
    });
    const order = await tx.order.create({
      data: {
        number: Math.floor(Math.random() * 1000000000) + 1,
        locationId: location.id,
        clientId: maria.id,
        currency: 'BYN',
        occurredAt: new Date('2026-12-01T10:00:00.000Z'),
        createdByName: 'Anna',
        items: {
          create: {
            locationId: location.id,
            type: OrderItemType.ABONEMENT,
            catalogItemId: template.id,
            title: template.name,
            quantity: 1,
            baseUnitPrice: 100,
            listUnitPrice: 100,
            unitPrice: 100,
            lineSubtotal: 100,
            lineTotal: 100,
          },
        },
      },
      include: { items: true },
    });
    const account = await tx.loyaltyAccount.create({
      data: {
        brandId: brand.id,
        type: LoyaltyAccountType.ABONEMENT,
        clientId: maria.id,
        serialNumber: 1,
        name: template.name,
        initialAmount: 10,
        balance: 10,
        currency: 'BYN',
        validUntil: new Date('2031-01-01T00:00:00.000Z'),
        timezone: 'Europe/Minsk',
        soldLocationId: location.id,
        orderId: order.id,
        orderItemId: order.items[0].id,
        issuedAt: new Date('2026-12-01T10:00:00.000Z'),
        abonement: {
          create: {
            templateId: template.id,
            counterMode: AbonementCounterMode.SHARED,
            price: 100,
            startMode: AbonementStartMode.ON_SALE,
            validFrom: new Date('2026-12-01T00:00:00.000Z'),
            validityValue: 12,
            validityUnit: ValidityUnit.MONTH,
            freezeMaxTimes: 2,
            freezeMaxDays: 30,
            valueLeft: 0,
          },
        },
      },
    });
    const counter = await tx.abonementCounter.create({
      data: {
        accountId: account.id,
        templateLineId: line.id,
        title: line.title,
        initialVisits: 10,
        balance: 10,
        visitPrice: 10,
        sortOrder: 0,
      },
    });

    /** A CONFIRMED booking of `clientId` at 12:00 of `day` (Minsk), its item by the abonement. */
    const booking = async (clientId: string, day = DAY) => {
      const startAt = new Date(`${day}T09:00:00.000Z`);
      const endAt = new Date(startAt.getTime() + 3_600_000);
      return tx.booking.create({
        data: {
          number: Math.floor(Math.random() * 1000000000) + 1,
          locationId: location.id,
          clientId,
          startAt,
          endAt,
          status: BookingStatus.CONFIRMED,
          channel: BookingChannel.MANUAL,
          clientFirstName: 'Maria',
          clientLastName: 'Test',
          items: {
            create: {
              staffKind: 'PERSON',
              locationId: location.id,
              serviceId: service.id,
              staffId: staff.id,
              sortOrder: 0,
              startAt,
              endAt,
              stage: 0,
              serviceTitle: 'Massage',
              serviceDuration: 60,
              basePrice: 40,
              staffPrice: 40,
              listPrice: 40,
              discountTotal: 40,
              chargedPrice: 0,
              staffName: 'Anna',
              abonementChoice: AbonementChoiceMode.ACCOUNT,
              abonementAccountId: account.id,
              abonementCounterId: counter.id,
              abonementVisitPrice: 10,
            },
          },
        },
      });
    };
    const publish = <TData,>(
      type: { type: string; version: number; __data?: TData },
      data: Record<string, unknown>,
    ) =>
      inTransaction(tx, () =>
        publisher.publish(type as typeof AbonementRefunded, {
          brandId: brand.id,
          locationId: location.id,
          actor,
          subject: { type: AuditEntity.LOYALTY_ACCOUNT, id: account.id },
          data: { accountId: account.id, ...data } as never,
        }),
      );
    /** The abonement of the item now, and its charged price. */
    const itemOf = async (bookingId: string) => {
      const item = await tx.bookingItem.findFirstOrThrow({
        where: { bookingId },
      });
      return {
        abonementAccountId: item.abonementAccountId,
        abonementChoice: item.abonementChoice,
        chargedPrice: item.chargedPrice.toFixed(2),
      };
    };
    const releaseEvents = () =>
      tx.domainEvent.findMany({
        where: {
          type: BookingUpdated.type,
          subjectType: AuditEntity.BOOKING,
          brandId: brand.id,
        },
        orderBy: { occurredAt: 'asc' },
      });
    return {
      bus,
      maria,
      olga,
      account,
      booking,
      publish,
      itemOf,
      releaseEvents,
    };
  }

  const released = {
    abonementAccountId: null,
    abonementChoice: AbonementChoiceMode.NONE,
    chargedPrice: '40.00',
  };

  it('a voided sale takes every future booking off the abonement, a repeat changes nothing', async () => {
    await inRolledBackTransaction(async (tx) => {
      const { bus, maria, account, booking, publish, itemOf, releaseEvents } =
        await world(tx);
      const first = await booking(maria.id);
      const second = await booking(maria.id, '2030-02-01');
      await tx.loyaltyAccount.update({
        where: { id: account.id },
        data: { status: LoyaltyAccountStatus.VOIDED },
      });
      await publish(AbonementVoided, { orderId: 'order-1' });

      const [voided] = await bus.drain();

      expect(await itemOf(first.id)).toEqual(released);
      expect(await itemOf(second.id)).toEqual(released);
      const events = await releaseEvents();
      expect(events).toHaveLength(2);
      expect(
        events.map(
          (event) =>
            (event.data as { abonementRelease: string }).abonementRelease,
        ),
      ).toEqual(['SALE_VOIDED', 'SALE_VOIDED']);

      await tx.domainEvent.update({
        where: { id: voided.id },
        data: { dispatchedAt: null },
      });
      await bus.drain();
      expect(await releaseEvents()).toHaveLength(2);
    });
  });

  it('a refund releases with its reason', async () => {
    await inRolledBackTransaction(async (tx) => {
      const { bus, maria, account, booking, publish, itemOf, releaseEvents } =
        await world(tx);
      const visit = await booking(maria.id);
      await tx.loyaltyAccount.update({
        where: { id: account.id },
        data: { status: LoyaltyAccountStatus.VOIDED },
      });
      await publish(AbonementRefunded, { refundAmount: '50.00' });

      await bus.drain();

      expect(await itemOf(visit.id)).toEqual(released);
      expect((await releaseEvents())[0].data).toMatchObject({
        bookingId: visit.id,
        abonementRelease: 'REFUND',
      });
    });
  });

  it('a handed over abonement keeps only the bookings of its new client', async () => {
    await inRolledBackTransaction(async (tx) => {
      const { bus, maria, olga, account, booking, publish, itemOf } =
        await world(tx);
      const marias = await booking(maria.id);
      const olgas = await booking(olga.id, '2030-01-11');
      await tx.loyaltyAccount.update({
        where: { id: account.id },
        data: { clientId: olga.id },
      });
      await publish(AbonementClientChanged, {
        fromClientId: maria.id,
        toClientId: olga.id,
      });

      await bus.drain();

      expect(await itemOf(marias.id)).toEqual(released);
      expect((await itemOf(olgas.id)).abonementAccountId).toBe(account.id);
    });
  });

  it('a freeze releases the bookings on its days only; an early end keeps the rest', async () => {
    await inRolledBackTransaction(async (tx) => {
      const { bus, maria, account, booking, publish, itemOf } = await world(tx);
      const frozenDay = await booking(maria.id, DAY);
      const afterEarlyEnd = await booking(maria.id, '2030-01-12');
      const outside = await booking(maria.id, '2030-01-20');
      // Frozen 10-15 January, then ended early on the 11th: the 12th is covered again.
      await tx.abonementFreeze.create({
        data: {
          accountId: account.id,
          startDate: new Date(`${DAY}T00:00:00.000Z`),
          endDate: new Date('2030-01-11T00:00:00.000Z'),
          days: 2,
          endedEarlyAt: new Date(),
          createdByName: 'Ольга',
        },
      });
      await publish(AbonementFrozen, {
        freezeId: 'freeze-1',
        startDate: DAY,
        endDate: '2030-01-11',
        validUntil: '2031-01-02',
      });

      await bus.drain();

      expect(await itemOf(frozenDay.id)).toEqual(released);
      expect((await itemOf(afterEarlyEnd.id)).abonementAccountId).toBe(
        account.id,
      );
      expect((await itemOf(outside.id)).abonementAccountId).toBe(account.id);
    });
  });
});
