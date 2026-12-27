import {
  ago,
  businessRow,
  NOW,
  subscriptionOf,
} from '../testing/business-row.js';
import { lostBusinesses } from './lost-businesses.js';

const lost = (over: object, profile: object | null = null, deletedAt?: Date) =>
  lostBusinesses(
    [
      businessRow('a', {
        ...subscriptionOf(over),
        profile,
        deletedAt: deletedAt ?? null,
      }),
    ],
    { from: ago(30) },
    NOW,
  );
const paidUntil = (days: number) => ({
  paidUntil: ago(days),
  moneyPaidUntil: ago(days),
  accessEndsAt: ago(days),
});

describe('lostBusinesses', () => {
  it.each([
    ['never paid, 13 days', { accessEndsAt: ago(13) }, []],
    ['never paid, 14 days', { accessEndsAt: ago(14) }, ['NOT_BOUGHT']],
    ['never paid, before the period', { accessEndsAt: ago(45) }, []],
    ['paid, 13 days', paidUntil(13), []],
    ['paid, 14 days', paidUntil(14), ['NOT_RENEWED']],
    ['paid, before the period', paidUntil(45), []],
    ['pays', paidUntil(-5), []],
  ])('%s', (_, over, losses) => {
    expect(lost(over).map(({ loss }) => loss)).toEqual(losses);
  });

  it('takes the mark «Не продлевает», but not before the access is over', () => {
    expect(lost(paidUntil(5), { notRenewingAt: ago(9) })).toMatchObject([
      { loss: 'NOT_RENEWED', lostAt: ago(5) },
    ]);
    expect(lost(paidUntil(5), { notRenewingAt: ago(2) })).toMatchObject([
      { lostAt: ago(2) },
    ]);
    expect(lost(paidUntil(-5), { notRenewingAt: ago(2) })).toEqual([]);
  });

  it('leaves out who was deleted before', () => {
    expect(lost(paidUntil(20), null, ago(10))).toEqual([]);
    expect(lost(paidUntil(20), null, ago(1))).toHaveLength(1);
  });

  it('puts the latest first', () => {
    const rows = [20, 15].map((days) =>
      businessRow(String(days), subscriptionOf(paidUntil(days))),
    );
    expect(
      lostBusinesses(rows, { from: ago(30) }, NOW).map(
        ({ brandId }) => brandId,
      ),
    ).toEqual(['15', '20']);
  });
});
