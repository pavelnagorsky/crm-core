import { BookingPricingReadService } from '../../bookings/services/read/booking-pricing-read.service.js';
import { NotFoundException } from '@nestjs/common';
import { Prisma, PromotionLimitPeriod } from '@prisma/client';
import {
  inTransaction,
  testDb,
} from '../../../shared/database/transactions/testing/test-database.js';
import { BonusLevelDiscount } from '../../loyalty/interfaces/bonus-level-discount.interface.js';
import { PromotionChannel } from '../engine/enums/promotion-channel.enum.js';
import { LineDiscountChoice } from '../engine/interfaces/line-discount-choice.interface.js';
import { QuoteContext } from '../engine/interfaces/quote-context.interface.js';
import {
  pricingSnapshot,
  promotionRule,
} from '../engine/testing/pricing-snapshot.factory.js';
import { PricingMode } from '../enums/pricing-mode.enum.js';
import { QuoteSubjectKind } from '../enums/quote-subject-kind.enum.js';
import { QuoteSubject } from '../interfaces/quote-subject.interface.js';
import { PricingFacade } from '../pricing.facade.js';
import { PricingContextService } from './pricing-context.service.js';

const NOW = new Date('2026-11-23T09:00:00.000Z');
const VISIT = new Date('2026-12-10T10:00:00.000Z');

type LimitRow = {
  id: string;
  usageLimitTotal: number | null;
  usageLimitPerClient: number | null;
  usageLimitPeriod: PromotionLimitPeriod | null;
};

/** The SQL text of a tagged $queryRaw call, nested Prisma.sql fragments included. */
const sqlOf = (args: unknown[]) =>
  [
    ...(args[0] as string[]),
    ...args
      .slice(1)
      .map((value) =>
        typeof value === 'object' && value !== null && 'sql' in value
          ? String((value as { sql: unknown }).sql)
          : '',
      ),
  ].join(' ');

/** Parameters of a tagged $queryRaw call (Prisma.join values flattened). */
const valuesOf = (args: unknown[]): unknown[] =>
  args.slice(1).flatMap((value) =>
    typeof value === 'object' &&
    value !== null &&
    'values' in value &&
    !(value instanceof Date)
      ? (value as { values: unknown[] }).values
      : [value],
  );

function setup(
  options: {
    limits?: LimitRow[];
    usage?: { ruleId: string; total: number; perClient: number }[];
    earlierBooking?: boolean;
    earlierSale?: boolean;
    client?: Record<string, unknown> | null;
    edited?: Record<string, unknown> | null;
    levelDiscount?: BonusLevelDiscount | null;
  } = {},
) {
  const calls: unknown[][] = [];
  const db = {
    $queryRaw: vi.fn(async (...args: unknown[]) => {
      calls.push(args);
      return sqlOf(args).includes('WITH uses')
        ? (options.usage ?? [])
        : (options.limits ?? []);
    }),
    booking: {
      findFirst: vi.fn(async () =>
        options.earlierBooking ? { id: 'earlier' } : null,
      ),
      findUnique: vi.fn(async () =>
        options.edited === null
          ? null
          : {
              id: 'booking-1',
              locationId: 'location-1',
              createdAt: NOW,
              deletedAt: null,
              ...options.edited,
            },
      ),
    },
    order: {
      findFirst: vi.fn(async () =>
        options.earlierSale ? { id: 'sale' } : null,
      ),
    },
  };
  const client =
    options.client === undefined
      ? null
      : options.client === null
        ? null
        : {
            id: 'client-1',
            importedAt: null,
            birthDate: null,
            servicesDiscountPercent: null,
            productsDiscountPercent: null,
            ...options.client,
          };
  const clients = {
    findForBooking: vi.fn(async () => client),
    findByPhoneForBooking: vi.fn(async () => client),
  };
  const cache = {
    getOrLoad: vi.fn(
      (_cache: unknown, _key: unknown, load: () => Promise<unknown>) => load(),
    ),
  };
  const service = new PricingContextService(
    testDb(db),
    clients as never,
    {
      abonementsFor: vi.fn().mockResolvedValue([]),
      levelDiscountFor: vi.fn(async () => options.levelDiscount ?? null),
    } as never,
    {
      getBookingSettings: vi.fn(async () => ({
        brandId: 'brand-1',
        timezone: 'Europe/Minsk',
      })),
    } as never,
    cache as never,
    new BookingPricingReadService(testDb(db)),
  );
  limitsOf.set(service, options.limits ?? []);
  const request: ContextRequest = {
    channel: PromotionChannel.ONLINE,
    visitStartAt: VISIT,
    now: NOW,
  };
  return { service, db, clients, calls, request, cache };
}

/** A visit (or with `sale`, a sale) as the old context request described it. */
type ContextRequest = {
  channel: PromotionChannel;
  visitStartAt: Date | null;
  now?: Date;
  bookedAt?: Date;
  clientId?: string | null;
  phone?: string | null;
  promoCode?: string | null;
  choice?: Record<number, LineDiscountChoice>;
  bookingId?: string | null;
  orderId?: string | null;
  sale?: boolean;
  /** STORE in this transaction: the limits are locked and counted in it. */
  tx?: Prisma.TransactionClient;
  /** PREVIEW in the transaction (draft lines): no lock. */
  preview?: boolean;
};

/** Live limited promotions of the snapshot a session of the service reads. */
const limitsOf = new WeakMap<PricingContextService, LimitRow[]>();

/** The context a session of the request builds from the facts the service reads. */
async function build(
  service: PricingContextService,
  request: ContextRequest,
): Promise<QuoteContext> {
  const subject: QuoteSubject = request.sale
    ? {
        kind: QuoteSubjectKind.SALE,
        orderId: request.orderId ?? null,
        clientId: request.clientId ?? null,
        promoCode: request.promoCode ?? null,
        at: request.now ?? new Date(),
      }
    : {
        kind: QuoteSubjectKind.VISIT,
        channel: request.channel,
        visitStartAt: request.visitStartAt,
        clientId: request.clientId,
        phone: request.phone,
        promoCode: request.promoCode,
        choice: request.choice,
        bookingId: request.bookingId,
        bookedAt: request.bookedAt,
        now: request.now,
      };
  const snapshot = pricingSnapshot({
    services: {},
    bundles: [],
    timezone: 'Europe/Minsk',
    rules: (limitsOf.get(service) ?? []).map((row) =>
      promotionRule(row.id, {}, {
        usageLimitTotal: row.usageLimitTotal,
        usageLimitPerClient: row.usageLimitPerClient,
        usageLimitPeriod: row.usageLimitPeriod as never,
      }),
    ),
  });
  const facade = new PricingFacade(
    { load: vi.fn(async () => snapshot) } as never,
    service,
  );
  const mode =
    request.tx && !request.preview ? PricingMode.STORE : PricingMode.PREVIEW;
  const context = async () =>
    (await facade
      .open('location-1', mode, subject, mode === PricingMode.STORE)
      .context())!;
  return request.tx ? inTransaction(request.tx, context) : context();
}

const limited = (id: string, overrides: Partial<LimitRow> = {}): LimitRow => ({
  id,
  usageLimitTotal: null,
  usageLimitPerClient: null,
  usageLimitPeriod: null,
  ...overrides,
});

describe('PricingContextService', () => {
  describe('the clock and the request', () => {
    it('takes the location today, the visit start, the trimmed code and the choice', async () => {
      const { service, request } = setup();
      const context = await build(service, {
        ...request,
        // 23:30 UTC is already the 24th in Minsk.
        now: new Date('2026-11-23T23:30:00.000Z'),
        promoCode: ' AUTUMN ',
        choice: { 0: { mode: 'NONE' as never } },
      });
      expect(context).toMatchObject({
        channel: PromotionChannel.ONLINE,
        today: '2026-11-24',
        visitStartMs: VISIT.getTime(),
        promoCode: 'AUTUMN',
        usage: {},
        choice: { 0: { mode: 'NONE' } },
      });
    });

    it('a booking moved later keeps the day it was booked for the booking period', async () => {
      const { service, request } = setup();
      const context = await build(service, {
        ...request,
        bookedAt: new Date('2026-11-01T08:00:00.000Z'),
      });
      expect(context.today).toBe('2026-11-01');
      expect(context.nowMs).toBe(NOW.getTime());
    });

    it('a sale has no visit start', async () => {
      const { service, request } = setup();
      const context = await build(service, {
        ...request,
        visitStartAt: null,
        sale: true,
        promoCode: '  ',
      });
      expect(context.promoCode).toBeNull();
      expect(context.visitStartMs).toBeNull();
    });
  });

  describe('the client', () => {
    it('no id and no phone: unknown, no discounts', async () => {
      const { service, request, clients } = setup();
      const { client } = await build(service, request);
      expect(client).toEqual({
        known: false,
        isNew: false,
        birthday: null,
        servicesDiscountBp: null,
        productsDiscountBp: null,
        servicesDiscountSource: null,
        productsDiscountSource: null,
        levelName: null,
      });
      expect(clients.findByPhoneForBooking).not.toHaveBeenCalled();
    });

    it('a phone the brand does not know: a new client', async () => {
      const { service, request } = setup({ client: null });
      const { client } = await build(service, {
        ...request,
        phone: '+375291112233',
      });
      expect(client).toMatchObject({ known: true, isNew: true });
    });

    it('reads the birthday and both personal discounts', async () => {
      const { service, request } = setup({
        client: {
          birthDate: new Date('1990-03-01T00:00:00.000Z'),
          servicesDiscountPercent: new Prisma.Decimal('15.50'),
          productsDiscountPercent: new Prisma.Decimal('5.00'),
        },
      });
      const { client } = await build(service, { ...request, clientId: 'client-1' });
      expect(client).toMatchObject({
        birthday: '03-01',
        servicesDiscountBp: 1550,
        productsDiscountBp: 500,
      });
    });

    it.each([
      [
        'the level wins where it is larger, the personal one on a tie',
        { servicesDiscountPercent: new Prisma.Decimal('10.00'), productsDiscountPercent: new Prisma.Decimal('5.00') },
        { levelName: 'VIP', servicesBp: 1500, productsBp: 500 },
        { servicesDiscountBp: 1500, servicesDiscountSource: 'LEVEL', productsDiscountBp: 500, productsDiscountSource: 'PERSONAL', levelName: 'VIP' },
      ],
      [
        'a larger personal discount stays and the level gives no title',
        { servicesDiscountPercent: new Prisma.Decimal('20.00') },
        { levelName: 'VIP', servicesBp: 1000, productsBp: null },
        { servicesDiscountBp: 2000, servicesDiscountSource: 'PERSONAL', productsDiscountBp: null, productsDiscountSource: null, levelName: null },
      ],
      [
        'only the level: products from the level',
        {},
        { levelName: 'Gold', servicesBp: null, productsBp: 700 },
        { servicesDiscountBp: null, servicesDiscountSource: null, productsDiscountBp: 700, productsDiscountSource: 'LEVEL', levelName: 'Gold' },
      ],
    ])('client discount: %s', async (_name, fields, levelDiscount, expected) => {
      const { service, request } = setup({ client: fields, levelDiscount });
      const { client } = await build(service, { ...request, clientId: 'client-1' });
      expect(client).toMatchObject(expected);
    });

    it.each([
      ['booking: without bookings - new', false, {}, false, false, true],
      ['booking: a live booking - returning', false, {}, true, false, false],
      ['booking: an earlier sale does not matter', false, {}, false, true, true],
      ['sale: without bookings and sales - new', true, {}, false, false, true],
      ['sale: a live booking - returning', true, {}, true, false, false],
      ['sale: a confirmed sale - returning', true, {}, false, true, false],
      ['sale: imported - never new', true, { importedAt: NOW }, false, false, false],
    ])('%s', async (_name, sale, fields, earlierBooking, earlierSale, isNew) => {
      const { service, request } = setup({
        client: fields,
        earlierBooking,
        earlierSale,
      });
      const { client } = await build(service, {
        ...request,
        clientId: 'client-1',
        sale,
        visitStartAt: sale ? null : VISIT,
      });
      expect(client.isNew).toBe(isNew);
    });

    it('a sale does not count its own order as an earlier sale', async () => {
      const { service, request, db } = setup({ client: {} });
      await build(service, {
        ...request,
        clientId: 'client-1',
        sale: true,
        orderId: 'order-1',
        visitStartAt: null,
      });
      expect(db.order.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            clientId: 'client-1',
            status: 'ACTIVE',
            id: { not: 'order-1' },
            items: {
              some: { type: 'PRODUCT', status: 'CONFIRMED' },
            },
          }),
        }),
      );
    });

    it('the edited booking must be a live booking of the location', async () => {
      const { service, request } = setup({ edited: { deletedAt: NOW } });
      await expect(
        build(service, { ...request, bookingId: 'booking-1' }),
      ).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  describe('promotion uses', () => {
    it('counts nothing when no promotion has a limit', async () => {
      const { service, request, calls } = setup();
      const { usage } = await build(service, request);
      expect(usage).toEqual({});
      // The limited promotions come from the snapshot outside a transaction.
      expect(calls).toHaveLength(0);
    });

    it('one query counts visits (items and product lines) and sales, excluding drafts and voided sales', async () => {
      const { service, request, calls } = setup({
        limits: [limited('a', { usageLimitTotal: 5 })],
        usage: [{ ruleId: 'a', total: 3, perClient: 1 }],
        client: {},
      });
      const { usage } = await build(service, { ...request, clientId: 'client-1' });
      expect(usage).toEqual({ a: { total: 3, perClient: 1 } });
      const sql = sqlOf(calls[0]);
      expect(sql).toContain('"BookingItemPriceAdjustment"');
      expect(sql).toContain('"OrderItemPriceAdjustment"');
      expect(sql).toContain('oi."status" = \'CONFIRMED\'');
      expect(sql).toContain('o."status" = \'ACTIVE\'');
      expect(sql).toContain('COUNT(DISTINCT u."unit")');
      // A visit order counts as its booking: one use for its items and product lines.
      expect(sql).toContain("'B:' || o.\"bookingId\"");
    });

    it('leaves out the own booking and order', async () => {
      const { service, request, calls } = setup({
        limits: [limited('a', { usageLimitTotal: 5 })],
      });
      await build(service, { ...request, bookingId: 'booking-1' });
      expect(valuesOf(calls[0])).toContain('B:booking-1');
      await build(service, {
        ...request,
        sale: true,
        visitStartAt: null,
        orderId: 'order-1',
      });
      expect(valuesOf(calls[1])).toContain('O:order-1');
    });

    it('an unknown client has no uses of its own', async () => {
      const { service, request } = setup({
        limits: [limited('a', { usageLimitPerClient: 1, usageLimitPeriod: 'MONTH' })],
        usage: [{ ruleId: 'a', total: 2, perClient: 2 }],
      });
      const { usage } = await build(service, request);
      expect(usage).toEqual({ a: { total: 2, perClient: 0 } });
    });

    it('locks the limited promotions only when storing in a transaction', async () => {
      const limits = [limited('a', { usageLimitTotal: 5 })];
      const outside = setup({ limits });
      await build(outside.service, outside.request);
      expect(outside.calls.map(sqlOf).join()).not.toMatch(/FOR .*UPDATE/);
      const inside = setup({ limits });
      await build(inside.service, {
        ...inside.request,
        tx: inside.db as never,
      });
      expect(sqlOf(inside.calls[0])).toContain('FOR NO KEY UPDATE');
      expect(sqlOf(inside.calls[1])).toContain('WITH uses');
    });

    it('reads without a lock in a transaction that prices drafts only', async () => {
      const { service, request, db, calls } = setup({
        limits: [limited('a', { usageLimitTotal: 5 })],
      });
      await build(service, { ...request, tx: db as never, preview: true });
      expect(calls).toHaveLength(1);
      expect(sqlOf(calls[0])).toContain('WITH uses');
      expect(sqlOf(calls[0])).not.toMatch(/FOR .*UPDATE/);
    });

    it('a preview takes the uses from the 30-second cache', async () => {
      const { service, request, cache } = setup({
        limits: [limited('a', { usageLimitTotal: 5 })],
      });
      await build(service, request);
      expect(cache.getOrLoad).toHaveBeenCalledOnce();
    });

    it('lockLimits locks the limited promotions of the location', async () => {
      const { service, db, calls } = setup();
      await inTransaction(db, () => service.lockLimits('location-1'));
      expect(sqlOf(calls[0])).toContain('FOR NO KEY UPDATE');
      expect(valuesOf(calls[0])).toContain('location-1');
    });
  });

  describe('assertLimitsHeld', () => {
    it.each([
      ['room left', { usageLimitTotal: 2 }, { total: 1, perClient: 0 }, null],
      ['total reached', { usageLimitTotal: 1 }, { total: 1, perClient: 0 }, 'LIMIT_REACHED'],
      [
        'client limit reached',
        { usageLimitPerClient: 1, usageLimitPeriod: 'ALL_TIME' as const },
        { total: 1, perClient: 1 },
        'CLIENT_LIMIT_REACHED',
      ],
    ])('%s', async (_name, limits, counted, reason) => {
      const { service, db } = setup({
        limits: [limited('a', limits)],
        usage: [{ ruleId: 'a', ...counted }],
      });
      const check = inTransaction(db, () =>
        service.assertLimitsHeld(
          'location-1',
          ['a', null],
          'client-1',
          VISIT,
          null,
          'order-1',
        ),
      );
      if (reason === null) await expect(check).resolves.toBeUndefined();
      else
        await expect(check).rejects.toMatchObject({
          errorCode: 'PROMOTION_NOT_APPLICABLE',
          payload: expect.objectContaining({ ruleId: 'a', reason }),
        });
    });

    it('does nothing when no line uses a promotion', async () => {
      const { service, db } = setup();
      await inTransaction(db, () =>
        service.assertLimitsHeld('location-1', [null], null, VISIT),
      );
      expect(db.$queryRaw).not.toHaveBeenCalled();
    });
  });
});
