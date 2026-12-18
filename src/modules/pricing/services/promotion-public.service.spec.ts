import {
  PriceRuleKind,
  PriceRuleTargetType,
  PromotionChannel,
} from '@prisma/client';
import { priceRuleRecord } from '../testing/price-rule-record.factory.js';
import { PromotionPublicService } from './promotion-public.service.js';

// Monday 23 November 2026; the online window ends on 6 December.
const TODAY = '2026-11-23';
const WINDOW_END = '2026-12-06';
const day = (value: string) => new Date(`${value}T00:00:00.000Z`);

const promotion = (
  id: string,
  over: Parameters<typeof priceRuleRecord>[0] = {},
) =>
  priceRuleRecord({
    id,
    name: `Internal ${id}`,
    kind: PriceRuleKind.PROMOTION,
    value: '15.00',
    ...over,
    promotion: { publicName: `Акция ${id}`, ...over.promotion },
  });

describe('PromotionPublicService', () => {
  const reads = { listLivePromotions: vi.fn() };
  const catalog = { nameTargets: vi.fn() };
  const locations = { getBookingSettings: vi.fn(), getTerms: vi.fn() };
  const staff = { listInLocation: vi.fn() };
  const context = { isUsedUp: vi.fn() };
  const service = new PromotionPublicService(
    reads as never,
    catalog as never,
    locations as never,
    staff as never,
    context as never,
  );

  beforeEach(() => {
    vi.resetAllMocks();
    locations.getBookingSettings.mockResolvedValue({
      timezone: 'Europe/Minsk',
      currency: 'BYN',
    });
    catalog.nameTargets.mockImplementation(async (_location, targets) =>
      targets.map((target: { type: string; id: string }) => ({
        ...target,
        name: target.id === 'nails' ? 'Маникюр' : null,
      })),
    );
    staff.listInLocation.mockResolvedValue([]);
    locations.getTerms.mockResolvedValue({
      person: { plural: 'мастера' },
      resource: { plural: 'столы' },
    });
    context.isUsedUp.mockResolvedValue(false);
  });

  it('lists the promotions clients may see in the online window', async () => {
    reads.listLivePromotions.mockResolvedValue([
      promotion('shown', {
        appliesToAllServices: false,
        targets: [[PriceRuleTargetType.SERVICE, 'nails']],
      }),
      promotion('hidden', { promotion: { showAsPromotion: false } }),
      promotion('coded', { promotion: { promoCode: 'AUTUMN' } }),
      promotion('admin', { promotion: { channels: [PromotionChannel.ADMIN] } }),
      promotion('later', { visitFrom: '2026-12-10' }),
      promotion('soon', { visitFrom: '2026-12-01' }),
      promotion('over', { visitTo: '2026-11-20' }),
      promotion('booking-over', { promotion: { bookingTo: day('2026-11-22') } }),
      promotion('booking-later', {
        promotion: { bookingFrom: day('2026-12-07') },
      }),
    ]);
    const { promotions: views } = await service.listForBookingSetup('location', TODAY, WINDOW_END);
    expect(views.map((view) => view.id)).toEqual(['shown', 'soon']);
    expect(views[0]).toMatchObject({
      publicName: 'Акция shown',
      requiresCode: false,
      appliesToAllServices: false,
      targets: [{ type: 'SERVICE', id: 'nails', excluded: false }],
      conditions: [
        'Скидка 15% на «Маникюр»',
        'Скидки не суммируются, применим самую выгодную',
      ],
    });
  });

  it('finds a promotion with a code for its link without the code', async () => {
    reads.listLivePromotions.mockResolvedValue([
      promotion('coded', { promotion: { promoCode: 'AUTUMN' } }),
    ]);
    const view = await service.findPublic('location', 'coded', TODAY);
    expect(view.requiresCode).toBe(true);
    expect(JSON.stringify(view)).not.toContain('AUTUMN');
  });

  it.each([
    ['AUTUMN', true],
    [' autumn ', true],
    ['SPRING', false],
    ['  ', null],
    [undefined, null],
  ])('checks the code %s of the link', async (code, codeMatches) => {
    reads.listLivePromotions.mockResolvedValue([
      promotion('coded', { promotion: { promoCode: 'AUTUMN' } }),
    ]);
    expect(
      await service.findPublic('location', 'coded', TODAY, code),
    ).toMatchObject({ codeMatches, usedUp: false, online: true });
  });

  it('says a used up and an administrator-only promotion', async () => {
    context.isUsedUp.mockResolvedValue(true);
    reads.listLivePromotions.mockResolvedValue([
      promotion('p', { promotion: { channels: [PromotionChannel.ADMIN] } }),
    ]);
    expect(
      await service.findPublic('location', 'p', TODAY, 'AUTUMN'),
    ).toMatchObject({ codeMatches: null, usedUp: true, online: false });
  });

  it.each([
    ['live', {}, {}, true],
    ['not shown as a promotion', { showAsPromotion: false }, {}, true],
    ['no code', { promoCode: null }, {}, false],
    ['administrator only', { channels: [PromotionChannel.ADMIN] }, {}, false],
    ['over', {}, { visitTo: '2026-11-20' }, false],
    ['after the window', {}, { visitFrom: '2026-12-10' }, false],
    [
      'only products',
      {},
      { appliesToAllServices: false, appliesToAllProducts: true },
      false,
    ],
  ])('asks for a code: %s', async (_name, fields, over, expected) => {
    reads.listLivePromotions.mockResolvedValue([
      promotion('p', {
        ...over,
        promotion: { promoCode: 'AUTUMN', ...fields },
      }),
    ]);
    const { hasPromoCodes } = await service.listForBookingSetup(
      'location',
      TODAY,
      WINDOW_END,
    );
    expect(hasPromoCodes).toBe(expected);
  });

  it.each([
    ['missing (archived, disabled or another location)', []],
    ['over', [promotion('p', { visitTo: '2026-11-01' })]],
  ])('answers 404 PROMOTION_NOT_FOUND when %s', async (_name, rules) => {
    reads.listLivePromotions.mockResolvedValue(rules);
    await expect(
      service.findPublic('location', 'p', TODAY),
    ).rejects.toMatchObject({ errorCode: 'PROMOTION_NOT_FOUND', status: 404 });
  });

  it('keeps a promotion only on products out of the public list and its link (docs/pricing-stage7-api.md)', async () => {
    const productsOnly = promotion('p', {
      appliesToAllServices: false,
      appliesToAllProducts: true,
    });
    const mixed = promotion('mixed', {
      appliesToAllServices: false,
      appliesToAllProducts: true,
      targets: [[PriceRuleTargetType.SERVICE, 'nails']],
    });
    reads.listLivePromotions.mockResolvedValue([productsOnly, mixed]);
    const { promotions: views } = await service.listForBookingSetup('location', TODAY, WINDOW_END);
    expect(views.map((view) => view.id)).toEqual(['mixed']);
    expect(views[0].conditions).toEqual([
      'Скидка 15% на все товары и на «Маникюр»',
      'Скидки не суммируются, применим самую выгодную',
    ]);
    await expect(
      service.findPublic('location', 'p', TODAY),
    ).rejects.toMatchObject({ errorCode: 'PROMOTION_NOT_FOUND', status: 404 });
  });

  it('takes today in the location zone', async () => {
    // 22:30 UTC is already the next day in Minsk.
    expect(
      await service.locationToday('location', new Date('2026-11-23T22:30:00Z')),
    ).toBe('2026-11-24');
  });
});
