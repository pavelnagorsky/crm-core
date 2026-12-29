import { PrismaPg } from '@prisma/adapter-pg';
import {
  AbonementCounterMode,
  AbonementStartMode,
  BookingChannel,
  BookingStatus,
  LoyaltyAccountType,
  LoyaltyEntryKind,
  OrderItemType,
  Prisma,
  PrismaClient,
  ValidityUnit,
} from '@prisma/client';
import { testDb } from '../src/shared/database/transactions/testing/test-database.js';
import { AbonementReadService } from '../src/modules/loyalty-abonements/services/abonement-read.service.js';
import { AbonementCoverageService } from '../src/modules/loyalty/services/abonement-coverage.service.js';
import { AbonementPublicReadsService } from '../src/modules/loyalty/services/abonement-public-reads.service.js';
import { AbonementReserveQuery } from '../src/modules/loyalty/services/abonement-reserve.query.js';

/**
 * The abonement reserve against a real PostgreSQL (docs/refactoring-plan.md, B7): pricing
 * coverage, the cabinet card and list, and the online booking read one reserve and agree.
 * Needs a migrated database in TEST_DATABASE_URL; everything runs in one transaction that is
 * rolled back.
 */
const url = process.env.TEST_DATABASE_URL;

/** Thrown to roll the seeded transaction back. */
const ROLLBACK = new Error('rollback');

const START = new Date('2030-01-10T10:00:00.000Z');

describe.skipIf(!url)('abonement reserve on PostgreSQL', () => {
  const db = new PrismaClient({
    adapter: new PrismaPg({ connectionString: url }),
  });

  afterAll(() => db.$disconnect());

  async function inRolledBackTransaction(
    run: (tx: Prisma.TransactionClient) => Promise<void>,
  ): Promise<void> {
    await db
      .$transaction(
        async (tx) => {
          await run(tx);
          throw ROLLBACK;
        },
        { timeout: 30_000 },
      )
      .catch((error: unknown) => {
        if (error !== ROLLBACK) throw error;
      });
  }

  async function world(tx: Prisma.TransactionClient, noShowWritesOff: boolean) {
    const brand = await tx.brand.create({
      data: {
        name: 'abonement-reserve e2e',
        abonementNoShowWritesOff: noShowWritesOff,
      },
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
    const service = (title: string) =>
      tx.service.create({
        data: {
          performerKind: 'PERSON',
          durationMode: 'FIXED',
          locationId: location.id,
          title,
          price: 40,
          durationMinutes: 60,
        },
      });
    const massage = await service('Massage');
    const manicure = await service('Manicure');
    const pedicure = await service('Pedicure');
    const client = await tx.client.create({
      data: {
        brandId: brand.id,
        firstName: 'Maria',
        lastName: 'Test',
        phone: '+375290000001',
      },
    });

    let serial = 0;
    /** A sold ACTIVE abonement with a counter per line, 10 visits each. */
    const abonement = async (
      counterMode: AbonementCounterMode,
      lines: { title: string; serviceId: string }[],
    ) => {
      serial += 1;
      const template = await tx.abonementTemplate.create({
        data: {
          brandId: brand.id,
          name: `Template ${serial}`,
          price: 100,
          counterMode,
          visits: counterMode === AbonementCounterMode.SHARED ? 10 : null,
          validityValue: 12,
          validityUnit: ValidityUnit.MONTH,
          startMode: AbonementStartMode.ON_SALE,
        },
      });
      const templateLines = [];
      for (const [index, line] of lines.entries())
        templateLines.push(
          await tx.abonementTemplateLine.create({
            data: {
              templateId: template.id,
              title: line.title,
              visits:
                counterMode === AbonementCounterMode.PER_SERVICE ? 10 : null,
              sortOrder: index,
              services: {
                create: { serviceId: line.serviceId, locationId: location.id },
              },
            },
          }),
        );
      const order = await tx.order.create({
        data: {
          number: Math.floor(Math.random() * 1000000000) + 1,
          locationId: location.id,
          clientId: client.id,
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
          clientId: client.id,
          serialNumber: serial,
          name: template.name,
          initialAmount: 10 * lines.length,
          balance: 10 * lines.length,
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
              counterMode,
              price: 100,
              startMode: AbonementStartMode.ON_SALE,
              validFrom: new Date('2026-12-01T00:00:00.000Z'),
              validityValue: 12,
              validityUnit: ValidityUnit.MONTH,
              freezeMaxTimes: 0,
              freezeMaxDays: 0,
              valueLeft: 0,
            },
          },
        },
      });
      const counters = [];
      for (const [index, line] of templateLines.entries())
        counters.push(
          await tx.abonementCounter.create({
            data: {
              accountId: account.id,
              templateLineId: line.id,
              title: line.title,
              initialVisits: 10,
              balance: 10,
              visitPrice: 10,
              sortOrder: index,
            },
          }),
        );
      return { account, counters };
    };

    let bookings = 0;
    /** A booking whose items go by the given counters; the item ids in the same order. */
    const booking = async (
      status: BookingStatus,
      items: { accountId: string; counterId: string; serviceId: string }[],
      extra: { deletedAt?: Date } = {},
    ) => {
      bookings += 1;
      const startAt = new Date(START.getTime() + bookings * 3_600_000);
      const endAt = new Date(startAt.getTime() + 3_600_000);
      const created = await tx.booking.create({
        data: {
          number: Math.floor(Math.random() * 1000000000) + 1,
          locationId: location.id,
          clientId: client.id,
          startAt,
          endAt,
          status,
          channel: BookingChannel.MANUAL,
          clientFirstName: 'Maria',
          clientLastName: 'Test',
          deletedAt: extra.deletedAt ?? null,
          items: {
            create: items.map((item, index) => ({
              staffKind: 'PERSON',
              locationId: location.id,
              serviceId: item.serviceId,
              staffId: staff.id,
              sortOrder: index,
              startAt,
              endAt,
              stage: 0,
              serviceTitle: 'Service',
              serviceDuration: 60,
              basePrice: 40,
              staffPrice: 40,
              listPrice: 40,
              discountTotal: 40,
              chargedPrice: 0,
              staffName: 'Anna',
              abonementAccountId: item.accountId,
              abonementCounterId: item.counterId,
              abonementVisitPrice: 10,
            })),
          },
        },
        include: { items: { orderBy: { sortOrder: 'asc' } } },
      });
      return { id: created.id, itemIds: created.items.map((item) => item.id) };
    };

    /** VISIT (-1) or VISIT_REVERSAL (+1) lines of an item, in order. */
    const visitLines = async (
      accountId: string,
      counterId: string,
      bookingItemId: string,
      kinds: LoyaltyEntryKind[],
    ) => {
      for (const kind of kinds)
        await tx.loyaltyEntry.create({
          data: {
            accountId,
            counterId,
            bookingItemId,
            kind,
            amount: kind === LoyaltyEntryKind.VISIT ? -1 : 1,
            balanceAfter: 10,
            occurredAt: START,
            createdByName: 'system',
          },
        });
    };

    const noShowDecision = (bookingItemId: string, writesOff: boolean) =>
      tx.abonementNoShow.create({ data: { bookingItemId, writesOff } });

    const query = new AbonementReserveQuery(testDb(tx));
    const coverage = new AbonementCoverageService(testDb(tx), query);
    const publicReads = new AbonementPublicReadsService(testDb(tx), query);
    const cabinet = new AbonementReadService(
      testDb(tx),
      {
        abonementReserve: (ids: readonly string[], options?: object) =>
          query.reserve(ids, options),
      } as never,
      { findInBrand: async () => ({}) } as never,
      { totalsByOrders: async () => new Map() } as never,
      {} as never,
    );

    return {
      brand,
      location,
      client,
      massage,
      manicure,
      pedicure,
      abonement,
      booking,
      visitLines,
      noShowDecision,
      coverage,
      publicReads,
      cabinet,
    };
  }

  type World = Awaited<ReturnType<typeof world>>;

  /** Reserved visits by counter as each reader sees them. */
  async function readers(w: World, excludeBookingId?: string) {
    const fromCoverage = new Map<string, number>();
    const coverageRemaining = new Map<string, number>();
    for (const entry of await w.coverage.abonementsFor(
      w.brand.id,
      w.client.id,
      {
        excludeBookingId,
      },
    )) {
      let remaining = 0;
      for (const counter of entry.counters) {
        fromCoverage.set(counter.counterId, counter.reserved);
        remaining += Math.max(counter.balance - counter.reserved, 0);
      }
      coverageRemaining.set(entry.name, remaining);
    }
    const forClient = await w.cabinet.forClient(w.brand.id, w.client.id);
    const publicRemaining = new Map(
      (
        await w.publicReads.usableForClient(
          w.brand.id,
          w.client.id,
          [w.location.id],
        )
      ).map((row) => [row.name, row.remaining]),
    );
    return {
      fromCoverage,
      coverageRemaining,
      cabinet: forClient.reserved,
      publicRemaining,
    };
  }

  /**
   * A shared counter with every booking state that matters. Held: a future booking, a completed
   * one not written off, a reversed visit, a no-show decided to write off and not written off
   * yet, and a no-show without a decision when the brand writes no-shows off.
   */
  async function sharedCase(
    tx: Prisma.TransactionClient,
    noShowWritesOff: boolean,
  ) {
    const w = await world(tx, noShowWritesOff);
    const { account, counters } = await w.abonement(
      AbonementCounterMode.SHARED,
      [{ title: 'Massage', serviceId: w.massage.id }],
    );
    const on = [
      {
        accountId: account.id,
        counterId: counters[0].id,
        serviceId: w.massage.id,
      },
    ];
    const write = (itemId: string, kinds: LoyaltyEntryKind[]) =>
      w.visitLines(account.id, counters[0].id, itemId, kinds);
    const { VISIT, VISIT_REVERSAL } = LoyaltyEntryKind;

    const future = await w.booking(BookingStatus.CONFIRMED, on);
    await w.booking(BookingStatus.CANCELLED, on);
    await w.booking(BookingStatus.CONFIRMED, on, { deletedAt: START });
    await w.booking(BookingStatus.COMPLETED, on);
    const written = await w.booking(BookingStatus.COMPLETED, on);
    await write(written.itemIds[0], [VISIT]);
    const reversed = await w.booking(BookingStatus.COMPLETED, on);
    await write(reversed.itemIds[0], [VISIT, VISIT_REVERSAL]);
    const rewritten = await w.booking(BookingStatus.COMPLETED, on);
    await write(rewritten.itemIds[0], [VISIT, VISIT_REVERSAL, VISIT]);
    const noShowTrue = await w.booking(BookingStatus.NO_SHOW, on);
    await w.noShowDecision(noShowTrue.itemIds[0], true);
    const noShowFalse = await w.booking(BookingStatus.NO_SHOW, on);
    await w.noShowDecision(noShowFalse.itemIds[0], false);
    await w.booking(BookingStatus.NO_SHOW, on);
    const noShowWritten = await w.booking(BookingStatus.NO_SHOW, on);
    await w.noShowDecision(noShowWritten.itemIds[0], true);
    await write(noShowWritten.itemIds[0], [VISIT]);

    return { w, account, counter: counters[0], future };
  }

  it.each([
    { noShowWritesOff: false, held: 4 },
    { noShowWritesOff: true, held: 5 },
  ])(
    'shared counter, brand writes no-shows off: $noShowWritesOff - every reader holds $held',
    async ({ noShowWritesOff, held }) => {
      await inRolledBackTransaction(async (tx) => {
        const { w, account, counter } = await sharedCase(tx, noShowWritesOff);
        const read = await readers(w);
        expect(read.fromCoverage.get(counter.id)).toBe(held);
        expect(read.cabinet.get(counter.id)).toBe(held);
        expect(read.publicRemaining.get(account.name ?? '')).toBe(10 - held);
        expect(read.coverageRemaining.get(account.name ?? '')).toBe(10 - held);

        const detail = await w.cabinet.detail(w.brand.id, account.id);
        expect(detail.reserved.get(counter.id)).toBe(held);
        expect(detail.upcoming).toHaveLength(held);
        expect(detail.upcoming.map((item) => item.status)).toEqual([
          BookingStatus.CONFIRMED,
          BookingStatus.COMPLETED,
          BookingStatus.COMPLETED,
          BookingStatus.NO_SHOW,
          ...(noShowWritesOff ? [BookingStatus.NO_SHOW] : []),
        ]);
      });
    },
  );

  it('coverage leaves the excluded booking out of the reserve', async () => {
    await inRolledBackTransaction(async (tx) => {
      const { w, counter, future } = await sharedCase(tx, false);
      const read = await readers(w, future.id);
      expect(read.cabinet.get(counter.id)).toBe(4);
      expect(read.fromCoverage.get(counter.id)).toBe(3);
    });
  });

  it('per-service counters hold apart, every reader agrees, exclusion per booking', async () => {
    await inRolledBackTransaction(async (tx) => {
      const w = await world(tx, false);
      const { account, counters } = await w.abonement(
        AbonementCounterMode.PER_SERVICE,
        [
          { title: 'Manicure', serviceId: w.manicure.id },
          { title: 'Pedicure', serviceId: w.pedicure.id },
        ],
      );
      const [mani, pedi] = counters;
      const onMani = {
        accountId: account.id,
        counterId: mani.id,
        serviceId: w.manicure.id,
      };
      const onPedi = {
        accountId: account.id,
        counterId: pedi.id,
        serviceId: w.pedicure.id,
      };
      await w.booking(BookingStatus.CONFIRMED, [onMani, onPedi]);
      const second = await w.booking(BookingStatus.CONFIRMED, [onMani]);
      const reversed = await w.booking(BookingStatus.COMPLETED, [onPedi]);
      await w.visitLines(account.id, pedi.id, reversed.itemIds[0], [
        LoyaltyEntryKind.VISIT,
        LoyaltyEntryKind.VISIT_REVERSAL,
      ]);
      const noShow = await w.booking(BookingStatus.NO_SHOW, [onPedi]);
      await w.noShowDecision(noShow.itemIds[0], false);

      const read = await readers(w);
      const expected = new Map([
        [mani.id, 2],
        [pedi.id, 2],
      ]);
      expect(read.fromCoverage).toEqual(expected);
      expect(read.cabinet).toEqual(expected);
      expect(read.publicRemaining.get(account.name ?? '')).toBe(8 + 8);
      expect(read.coverageRemaining.get(account.name ?? '')).toBe(8 + 8);

      const excluded = await readers(w, second.id);
      expect(excluded.fromCoverage).toEqual(
        new Map([
          [mani.id, 1],
          [pedi.id, 2],
        ]),
      );
    });
  });
});
