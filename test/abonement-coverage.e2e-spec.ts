import { PrismaPg } from '@prisma/adapter-pg';
import {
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
import { testDb } from '../src/shared/database/transactions/testing/test-database.js';
import { AbonementCoverageService } from '../src/modules/loyalty/services/abonement-coverage.service.js';
import { AbonementReserveQuery } from '../src/modules/loyalty/services/abonement-reserve.query.js';

/**
 * What an abonement covers, read by the price engine, against a real PostgreSQL
 * (docs/loyalty-stage3-api.md, section 5): the services of a counter and the levels of a
 * template by the rule «Состав», counter modes, freezes, the last day, and which accounts are
 * read at all. The reserve itself is in abonement-reserve.e2e-spec.ts. Needs a migrated database
 * in TEST_DATABASE_URL; everything runs in one transaction that is rolled back.
 */
const url = process.env.TEST_DATABASE_URL;

/** Thrown to roll the seeded transaction back. */
const ROLLBACK = new Error('rollback');

const ISSUED_AT = new Date('2026-12-01T10:00:00.000Z');
const BEFORE_SALE = new Date('2026-11-30T10:00:00.000Z');
const AFTER_SALE = new Date('2026-12-02T10:00:00.000Z');
const START = new Date('2030-01-10T10:00:00.000Z');

type LineSeed = {
  title: string;
  services: { id: string; removedAt?: Date }[];
  removedAt?: Date;
};

describe.skipIf(!url)('abonement coverage on PostgreSQL', () => {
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

  async function world(tx: Prisma.TransactionClient) {
    const brand = await tx.brand.create({
      data: { name: 'abonement-coverage e2e' },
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
    const level = (name: string) =>
      tx.priceLevel.create({ data: { locationId: location.id, name } });
    const standard = await level('Standard');
    const top = await level('Top');
    const client = await tx.client.create({
      data: {
        brandId: brand.id,
        firstName: 'Maria',
        lastName: 'Test',
        phone: '+375290000003',
      },
    });

    let serial = 0;
    /** A sold abonement; every counter has 10 visits and the visit price 10. */
    const sell = async (options: {
      counterMode: AbonementCounterMode;
      lines: LineSeed[];
      levels?: { id: string; removedAt?: Date }[];
      status?: LoyaltyAccountStatus;
      forClient?: { id: string; brandId: string };
      issuedAt?: Date;
      validUntil?: Date | null;
      startDeadline?: Date | null;
    }) => {
      serial += 1;
      const owner = options.forClient ?? client;
      const template = await tx.abonementTemplate.create({
        data: {
          brandId: owner.brandId ?? brand.id,
          name: `Template ${serial}`,
          price: 100,
          counterMode: options.counterMode,
          visits:
            options.counterMode === AbonementCounterMode.SHARED ? 10 : null,
          validityValue: 1,
          validityUnit: ValidityUnit.MONTH,
          startMode: AbonementStartMode.ON_SALE,
          levels: {
            create: (options.levels ?? []).map((item) => ({
              priceLevelId: item.id,
              removedAt: item.removedAt ?? null,
            })),
          },
        },
      });
      const lines = [];
      for (const [index, line] of options.lines.entries())
        lines.push(
          await tx.abonementTemplateLine.create({
            data: {
              templateId: template.id,
              title: line.title,
              visits:
                options.counterMode === AbonementCounterMode.PER_SERVICE
                  ? 10
                  : null,
              sortOrder: index,
              removedAt: line.removedAt ?? null,
              services: {
                create: line.services.map((item) => ({
                  serviceId: item.id,
                  locationId: location.id,
                  removedAt: item.removedAt ?? null,
                })),
              },
            },
          }),
        );
      const order = await tx.order.create({
        data: {
          number: Math.floor(Math.random() * 1000000000) + 1,
          locationId: location.id,
          clientId: owner.id,
          currency: 'BYN',
          occurredAt: ISSUED_AT,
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
      const issuedAt = options.issuedAt ?? ISSUED_AT;
      const account = await tx.loyaltyAccount.create({
        data: {
          brandId: owner.brandId,
          type: LoyaltyAccountType.ABONEMENT,
          status: options.status ?? LoyaltyAccountStatus.ACTIVE,
          clientId: owner.id,
          serialNumber: serial,
          name: template.name,
          initialAmount: 10 * lines.length,
          balance: 10 * lines.length,
          currency: 'BYN',
          validUntil:
            options.validUntil === undefined
              ? new Date('2031-01-01T00:00:00.000Z')
              : options.validUntil,
          timezone: 'Europe/Minsk',
          soldLocationId: location.id,
          orderId: order.id,
          orderItemId: order.items[0].id,
          issuedAt,
          abonement: {
            create: {
              templateId: template.id,
              counterMode: options.counterMode,
              price: 100,
              startMode: AbonementStartMode.ON_SALE,
              startDeadline: options.startDeadline ?? null,
              validFrom: new Date('2026-12-01T00:00:00.000Z'),
              validityValue: 1,
              validityUnit: ValidityUnit.MONTH,
              freezeMaxTimes: 2,
              freezeMaxDays: 30,
              valueLeft: 0,
            },
          },
        },
      });
      const counters = [];
      for (const [index, line] of lines.entries())
        counters.push(
          await tx.abonementCounter.create({
            data: {
              accountId: account.id,
              templateLineId: line.id,
              title: line.title,
              initialVisits: 10,
              balance: 7,
              visitPrice: 10.5,
              sortOrder: index,
            },
          }),
        );
      return { account, counters };
    };

    let bookings = 0;
    /** A confirmed booking with one item on the counter. */
    const hold = async (
      accountId: string,
      counterId: string,
      serviceId: string,
    ) => {
      bookings += 1;
      const startAt = new Date(START.getTime() + bookings * 3_600_000);
      const endAt = new Date(startAt.getTime() + 3_600_000);
      return tx.booking.create({
        data: {
          number: Math.floor(Math.random() * 1000000000) + 1,
          locationId: location.id,
          clientId: client.id,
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
              serviceId,
              staffId: staff.id,
              sortOrder: 0,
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
              abonementAccountId: accountId,
              abonementCounterId: counterId,
              abonementVisitPrice: 10.5,
            },
          },
        },
      });
    };

    const coverage = new AbonementCoverageService(
      testDb(tx),
      new AbonementReserveQuery(testDb(tx)),
    );
    return {
      brand,
      client,
      massage,
      manicure,
      pedicure,
      standard,
      top,
      sell,
      hold,
      coverage,
    };
  }

  const sorted = (values: readonly string[]) => [...values].sort();

  it('PER_SERVICE: a counter per line covers the services of its line, the template its levels', async () => {
    await inRolledBackTransaction(async (tx) => {
      const w = await world(tx);
      const { account, counters } = await w.sell({
        counterMode: AbonementCounterMode.PER_SERVICE,
        lines: [
          {
            title: 'Hands',
            services: [{ id: w.manicure.id }, { id: w.massage.id }],
          },
          { title: 'Feet', services: [{ id: w.pedicure.id }] },
        ],
        levels: [{ id: w.standard.id }, { id: w.top.id }],
      });
      const entries = await w.coverage.abonementsFor(w.brand.id, w.client.id);
      expect(entries).toHaveLength(1);
      const [entry] = entries;
      expect(entry.accountId).toBe(account.id);
      expect(entry.name).toBe(account.name);
      expect(entry.issuedAtMs).toBe(ISSUED_AT.getTime());
      expect(entry.validUntil).toBe('2031-01-01');
      expect(entry.lastDay).toBe('2031-01-01');
      expect(sorted(entry.levelIds)).toEqual(sorted([w.standard.id, w.top.id]));
      expect(entry.freezes).toEqual([]);
      expect(entry.counters.map((counter) => counter.counterId)).toEqual(
        counters.map((counter) => counter.id),
      );
      const [hands, feet] = entry.counters;
      expect(hands).toMatchObject({
        title: 'Hands',
        total: 10,
        balance: 7,
        reserved: 0,
        visitPrice: 1050,
      });
      expect(sorted(hands.serviceIds)).toEqual(
        sorted([w.manicure.id, w.massage.id]),
      );
      expect(feet.serviceIds).toEqual([w.pedicure.id]);
    });
  });

  it('SHARED: one counter covers every service of its line', async () => {
    await inRolledBackTransaction(async (tx) => {
      const w = await world(tx);
      await w.sell({
        counterMode: AbonementCounterMode.SHARED,
        lines: [
          {
            title: 'Any',
            services: [
              { id: w.massage.id },
              { id: w.manicure.id },
              { id: w.pedicure.id },
            ],
          },
        ],
      });
      const [entry] = await w.coverage.abonementsFor(w.brand.id, w.client.id);
      expect(entry.counters).toHaveLength(1);
      expect(sorted(entry.counters[0].serviceIds)).toEqual(
        sorted([w.massage.id, w.manicure.id, w.pedicure.id]),
      );
      expect(entry.levelIds).toEqual([]);
    });
  });

  it('a removed line, service or level counts only when it was removed after the sale', async () => {
    await inRolledBackTransaction(async (tx) => {
      const w = await world(tx);
      const { counters } = await w.sell({
        counterMode: AbonementCounterMode.PER_SERVICE,
        lines: [
          // Service removed before the sale is out, after the sale it stays.
          {
            title: 'Services',
            services: [
              { id: w.massage.id },
              { id: w.manicure.id, removedAt: BEFORE_SALE },
              { id: w.pedicure.id, removedAt: AFTER_SALE },
            ],
          },
          // The whole line removed before the sale covers nothing, the counter stays.
          {
            title: 'Gone',
            services: [{ id: w.massage.id }],
            removedAt: BEFORE_SALE,
          },
          // The line removed after the sale still covers its services.
          {
            title: 'Late',
            services: [{ id: w.manicure.id }],
            removedAt: AFTER_SALE,
          },
        ],
        levels: [
          { id: w.standard.id, removedAt: BEFORE_SALE },
          { id: w.top.id, removedAt: AFTER_SALE },
        ],
      });
      const [entry] = await w.coverage.abonementsFor(w.brand.id, w.client.id);
      const [services, gone, late] = entry.counters;
      expect(services.counterId).toBe(counters[0].id);
      expect(sorted(services.serviceIds)).toEqual(
        sorted([w.massage.id, w.pedicure.id]),
      );
      expect(gone.serviceIds).toEqual([]);
      expect(late.serviceIds).toEqual([w.manicure.id]);
      expect(entry.levelIds).toEqual([w.top.id]);
    });
  });

  it('reads only ACTIVE abonements of this client and brand, the earlier sale first', async () => {
    await inRolledBackTransaction(async (tx) => {
      const w = await world(tx);
      const lines = [{ title: 'Massage', services: [{ id: w.massage.id }] }];
      const mode = AbonementCounterMode.PER_SERVICE;
      const later = await w.sell({
        counterMode: mode,
        lines,
        issuedAt: new Date('2026-12-03T10:00:00.000Z'),
      });
      const earlier = await w.sell({
        counterMode: mode,
        lines,
        issuedAt: new Date('2026-12-02T10:00:00.000Z'),
      });
      for (const status of [
        LoyaltyAccountStatus.USED,
        LoyaltyAccountStatus.EXPIRED,
        LoyaltyAccountStatus.VOIDED,
      ])
        await w.sell({ counterMode: mode, lines, status });
      const otherClient = await tx.client.create({
        data: {
          brandId: w.brand.id,
          firstName: 'Olga',
          lastName: 'Other',
          phone: '+375290000004',
        },
      });
      await w.sell({ counterMode: mode, lines, forClient: otherClient });
      const otherBrand = await tx.brand.create({
        data: { name: 'abonement-coverage other' },
      });
      const strangerOfBrand = await tx.client.create({
        data: {
          brandId: otherBrand.id,
          firstName: 'Ivan',
          lastName: 'Stranger',
          phone: '+375290000005',
        },
      });
      await w.sell({ counterMode: mode, lines, forClient: strangerOfBrand });

      const entries = await w.coverage.abonementsFor(w.brand.id, w.client.id);
      expect(entries.map((entry) => entry.accountId)).toEqual([
        earlier.account.id,
        later.account.id,
      ]);
      expect(
        (await w.coverage.abonementsFor(w.brand.id, otherClient.id)).map(
          (entry) => entry.accountId,
        ),
      ).toHaveLength(1);
      expect(
        await w.coverage.abonementsFor(otherBrand.id, w.client.id),
      ).toEqual([]);
      expect(
        (await w.coverage.abonementsFor(otherBrand.id, strangerOfBrand.id)).map(
          (entry) => entry.accountId,
        ),
      ).toHaveLength(1);
    });
  });

  it('freezes: the actual end counts, a cancelled freeze is out; the last day of an unstarted term', async () => {
    await inRolledBackTransaction(async (tx) => {
      const w = await world(tx);
      const lines = [{ title: 'Massage', services: [{ id: w.massage.id }] }];
      const mode = AbonementCounterMode.PER_SERVICE;
      const frozen = await w.sell({ counterMode: mode, lines });
      const freeze = (startDate: string, endDate: string, days: number) =>
        tx.abonementFreeze.create({
          data: {
            accountId: frozen.account.id,
            startDate: new Date(`${startDate}T00:00:00.000Z`),
            endDate: new Date(`${endDate}T00:00:00.000Z`),
            days,
            createdByName: 'e2e',
          },
        });
      await freeze('2026-12-10', '2026-12-14', 5);
      // A freeze ended early: its endDate moved back.
      await freeze('2026-12-20', '2026-12-21', 2);
      // A cancelled freeze ends the day before it starts.
      await freeze('2026-12-25', '2026-12-24', 0);

      // The term has not started: the last day is the deadline plus the term minus a day.
      const unstarted = await w.sell({
        counterMode: mode,
        lines,
        validUntil: null,
        startDeadline: new Date('2030-03-01T00:00:00.000Z'),
        issuedAt: new Date('2026-12-04T10:00:00.000Z'),
      });
      // No deadline and no last day: open-ended.
      const open = await w.sell({
        counterMode: mode,
        lines,
        validUntil: null,
        issuedAt: new Date('2026-12-05T10:00:00.000Z'),
      });

      const entries = await w.coverage.abonementsFor(w.brand.id, w.client.id);
      const byId = new Map(entries.map((entry) => [entry.accountId, entry]));
      expect(byId.get(frozen.account.id)?.freezes).toEqual([
        { startDate: '2026-12-10', endDate: '2026-12-14' },
        { startDate: '2026-12-20', endDate: '2026-12-21' },
      ]);
      const notStarted = byId.get(unstarted.account.id);
      expect(notStarted?.validUntil).toBeNull();
      expect(notStarted?.lastDay).toBe('2030-03-31');
      const endless = byId.get(open.account.id);
      expect(endless?.validUntil).toBeNull();
      expect(endless?.lastDay).toBe('9999-12-31');
    });
  });

  it('the reserve of a counter leaves the excluded booking out, in the given transaction', async () => {
    await inRolledBackTransaction(async (tx) => {
      const w = await world(tx);
      const { account, counters } = await w.sell({
        counterMode: AbonementCounterMode.PER_SERVICE,
        lines: [
          { title: 'Massage', services: [{ id: w.massage.id }] },
          { title: 'Manicure', services: [{ id: w.manicure.id }] },
        ],
      });
      const first = await w.hold(account.id, counters[0].id, w.massage.id);
      await w.hold(account.id, counters[0].id, w.massage.id);
      await w.hold(account.id, counters[1].id, w.manicure.id);

      const reserved = async (options: {
        excludeBookingId?: string;
        tx?: typeof tx;
      }) => {
        const [entry] = await w.coverage.abonementsFor(
          w.brand.id,
          w.client.id,
          options,
        );
        return entry.counters.map((counter) => counter.reserved);
      };
      expect(await reserved({})).toEqual([2, 1]);
      expect(await reserved({ tx })).toEqual([2, 1]);
      expect(await reserved({ excludeBookingId: first.id, tx })).toEqual([
        1, 1,
      ]);
    });
  });
});
