import { AiFeature, AiNoticeKind } from '@prisma/client';
import {
  inTransaction,
  testDb,
} from '../../../shared/database/transactions/testing/test-database.js';
import { AiAddonTerms } from '../../billing/interfaces/ai-addon-terms.interface.js';
import {
  aiAddon,
  aiMonth,
  aiTerms,
} from '../../billing/testing/ai-addon.fixtures.js';
import { minsk } from '../../billing/testing/payment.fixtures.js';
import { ClientAiRefusal } from '../enums/client-ai-refusal.enum.js';
import { ClientDialogPerson } from '../interfaces/client-dialog-person.interface.js';
import { AiAllowanceService } from './ai-allowance.service.js';
import { AiNoticesService } from './ai-notices.service.js';
import { ClientAiAllowanceService } from './client-ai-allowance.service.js';
import { ClientGuestUseService } from './client-guest-use.service.js';

const NOW = new Date('2027-01-05T14:00:00+03:00');
const TODAY = '2027-01-05';
const known: ClientDialogPerson = { isGuest: false, guestCapOff: false };
const guest: ClientDialogPerson = { isGuest: true, guestCapOff: false };
const month = aiMonth('2026-12-10', '2027-01-10');
const trial = () =>
  aiAddon({
    trialStartedAt: minsk('2026-12-30'),
    trialEndsAt: minsk('2027-01-13'),
  });

type Where = { period: string; used?: { lt?: number; gt?: number } };

/** A counter table: every statement is atomic, as in the database. */
function counters(rows: Map<string, number>) {
  const update = ({
    where: { period, used },
    data,
  }: {
    where: Where;
    data: { used: { increment?: number; decrement?: number } };
  }) => {
    const value = rows.get(period);
    if (
      value === undefined ||
      (used?.lt !== undefined && value >= used.lt) ||
      (used?.gt !== undefined && value <= used.gt)
    )
      return [];
    const next =
      value + (data.used.increment ?? 0) - (data.used.decrement ?? 0);
    rows.set(period, next);
    return [{ used: next }];
  };
  return {
    createMany: async ({ data: [{ period }] }: { data: Where[] }) => {
      if (!rows.has(period)) rows.set(period, 0);
    },
    updateManyAndReturn: async (args: Parameters<typeof update>[0]) =>
      update(args),
    updateMany: async (args: Parameters<typeof update>[0]) => ({
      count: update(args).length,
    }),
    findUnique: async ({
      where: { brandId_feature_period },
    }: {
      where: { brandId_feature_period: Where };
    }) => {
      const used = rows.get(brandId_feature_period.period);
      return used === undefined ? null : { used };
    },
    findMany: async ({
      where: { period },
    }: {
      where: { period: { in: string[] } };
    }) =>
      period.in
        .filter((key) => rows.has(key))
        .map((key) => ({ period: key, used: rows.get(key)! })),
  };
}

function setup(
  overrides: Partial<AiAddonTerms> = { months: [month] },
  {
    used = {} as Record<string, number>,
    guests = {} as Record<string, number>,
    enabled = true,
    over = false,
  } = {},
) {
  let terms = aiTerms(overrides);
  const packs = new Map(Object.entries(used));
  const guestRows = new Map(Object.entries(guests));
  const db = {
    aiAllowanceUse: counters(packs),
    clientBotGuestUse: counters(guestRows),
    aiNotice: { createMany: async () => ({ count: 1 }) },
  };
  const billing = {
    addonTerms: vi.fn(async () => terms),
    lockAddonTerms: vi.fn(async () => terms),
    endAddonTrial: vi.fn(async (_: unknown, __: unknown, now: Date) => {
      terms = { ...terms, addon: { ...terms.addon!, trialEndsAt: now } };
    }),
  };
  const isOver = vi.fn(async () => over);
  const publish = vi.fn();
  const allowance = new AiAllowanceService(
    testDb(db),
    billing as never,
    {} as never,
    {} as never,
    {} as never,
  );
  const service = new ClientAiAllowanceService(
    billing as never,
    { enabled } as never,
    allowance,
    new ClientGuestUseService(testDb(db)),
    { isOver } as never,
    new AiNoticesService({ publish } as never, testDb(db)),
  );
  return {
    db,
    service,
    packs,
    guestRows,
    billing,
    isOver,
    take: (person = known) =>
      inTransaction(db, () => service.takeDialog('brand-1', person, NOW)),
    giveBack: (period: string, isGuest: boolean) =>
      inTransaction(db, () =>
        service.returnDialog('brand-1', { period, isGuest, startedAt: NOW }),
      ),
    notices: () => publish.mock.calls.map(([, { data }]) => data),
  };
}

const refusals = (taken: { refusal: ClientAiRefusal | null }[]) =>
  taken.map(({ refusal }) => refusal).filter(Boolean);

describe('ClientAiAllowanceService', () => {
  it('counts a dialogue of the paid month without the lock of the subscription', async () => {
    const { take, packs, guestRows, billing, isOver } = setup();
    await expect(take()).resolves.toEqual({ period: month.id, refusal: null });
    expect(packs.get(month.id)).toBe(1);
    expect(guestRows.size).toBe(0);
    expect(billing.lockAddonTerms).not.toHaveBeenCalled();
    expect(isOver).toHaveBeenCalledWith(
      AiFeature.CLIENT_BOOKING,
      expect.objectContaining({ hasPaid: true }),
      NOW,
    );
  });

  it.each([
    [
      'a closed business',
      { months: [month], isClosed: true },
      {},
      ClientAiRefusal.BRAND_CLOSED,
    ],
    [
      'switched off by Klendo',
      { months: [month], addon: aiAddon({ disabledAt: NOW }) },
      {},
      ClientAiRefusal.OFF,
    ],
    [
      'no service of the AI',
      { months: [month] },
      { enabled: false },
      ClientAiRefusal.OFF,
    ],
    ['nothing is paid', {}, {}, ClientAiRefusal.OFF],
    [
      'the ceiling',
      { months: [month] },
      { over: true },
      ClientAiRefusal.PAUSED,
    ],
    [
      'all are used',
      { months: [month] },
      { used: { [month.id]: 150 } },
      ClientAiRefusal.OVER,
    ],
  ])('refused, nothing is counted: %s', async (_, terms, options, refusal) => {
    const { service, take, packs, guestRows } = setup(terms, options);
    const before = [...packs.values()];
    await expect(take(guest)).resolves.toEqual({ period: null, refusal });
    await expect(service.clientAccess('brand-1', guest, NOW)).resolves.toBe(
      refusal,
    );
    expect([...packs.values()].filter(Boolean)).toEqual(before);
    expect([...guestRows.values()].filter(Boolean)).toEqual([]);
  });

  it('the last dialogue goes to one of many', async () => {
    const { take, packs, notices } = setup(undefined, {
      used: { [month.id]: 148 },
    });
    const taken = await Promise.all(Array.from({ length: 10 }, () => take()));
    expect(refusals(taken)).toEqual(Array(8).fill(ClientAiRefusal.OVER));
    expect(packs.get(month.id)).toBe(150);
    expect(notices().at(-1)).toEqual({
      feature: AiFeature.CLIENT_BOOKING,
      kind: AiNoticeKind.REQUESTS_OVER,
      requests: { used: 150, limit: 150, renewsOn: '2027-01-10' },
    });
  });

  describe('a trial', () => {
    it('is counted under the lock of the subscription, half of the ceiling', async () => {
      const { take, billing, isOver, packs } = setup({ addon: trial() });
      await expect(take()).resolves.toEqual({ period: 'trial', refusal: null });
      expect(packs.get('trial')).toBe(1);
      expect(billing.lockAddonTerms).toHaveBeenCalled();
      expect(isOver).toHaveBeenCalledWith(
        AiFeature.CLIENT_BOOKING,
        expect.objectContaining({ hasPaid: false }),
        NOW,
      );
    });

    it('its last dialogue ends it', async () => {
      const { take, billing, notices } = setup(
        { addon: trial() },
        { used: { trial: 49 } },
      );
      await take();
      expect(billing.endAddonTrial).toHaveBeenCalledTimes(1);
      expect(notices()).toMatchObject([
        { kind: AiNoticeKind.REQUESTS_OVER, requests: { renewsOn: null } },
      ]);
      await expect(take()).resolves.toEqual({
        period: null,
        refusal: ClientAiRefusal.OFF,
      });
    });

    it('paid months follow: nobody is worried', async () => {
      const { take, billing, notices } = setup(
        { addon: trial(), months: [aiMonth('2027-01-13', '2027-02-13')] },
        { used: { trial: 49 } },
      );
      await take();
      expect(billing.endAddonTrial).toHaveBeenCalledTimes(1);
      expect(notices()).toEqual([]);
    });
  });

  describe('people without a phone', () => {
    it.each([
      ['a day', { [TODAY]: 28 }],
      ['a period', { [month.id]: 73 }],
    ])('share a part of %s, the rest is for the others', async (_, guests) => {
      const { service, take, packs, guestRows } = setup(undefined, { guests });
      const before = new Map(guestRows);
      const taken = await Promise.all(
        Array.from({ length: 5 }, () => take(guest)),
      );
      expect(refusals(taken)).toEqual(
        Array(3).fill(ClientAiRefusal.GUEST_LIMIT),
      );
      // A refusal leaves every counter as it was.
      expect(packs.get(month.id)).toBe(2);
      for (const key of [TODAY, month.id])
        expect(guestRows.get(key)).toBe((before.get(key) ?? 0) + 2);
      await expect(service.clientAccess('brand-1', guest, NOW)).resolves.toBe(
        ClientAiRefusal.GUEST_LIMIT,
      );
      await expect(take()).resolves.toMatchObject({ refusal: null });
    });

    it('a lifted limit still counts them', async () => {
      const { take, guestRows } = setup(undefined, { guests: { [TODAY]: 30 } });
      await expect(
        take({ isGuest: true, guestCapOff: true }),
      ).resolves.toMatchObject({ refusal: null });
      expect(guestRows.get(TODAY)).toBe(31);
    });

    it('a dialogue given back frees all the counters', async () => {
      const { take, giveBack, packs, guestRows } = setup();
      const { period } = await take(guest);
      await giveBack(period!, true);
      expect(packs.get(month.id)).toBe(0);
      expect([guestRows.get(TODAY), guestRows.get(month.id)]).toEqual([0, 0]);
    });
  });

  it.each([
    ['a used up pack', { months: [month] }, {}, null],
    ['a term that is over', {}, {}, null],
    ['a closed business', { isClosed: true }, {}, ClientAiRefusal.BRAND_CLOSED],
    [
      'switched off by Klendo',
      { addon: aiAddon({ disabledAt: NOW }) },
      {},
      ClientAiRefusal.OFF,
    ],
    ['the double ceiling', {}, { over: true }, ClientAiRefusal.PAUSED],
  ])('a dialogue that goes on, %s: %s', async (_, terms, options, stop) => {
    const { service, db } = setup(terms, {
      used: { [month.id]: 150 },
      ...options,
    });
    await expect(
      inTransaction(db, () => service.dialogStop('brand-1', NOW)),
    ).resolves.toBe(stop);
  });
});
