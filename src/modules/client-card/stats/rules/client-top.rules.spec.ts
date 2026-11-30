import { Prisma } from '@prisma/client';
import { ClientTopSource } from '../interfaces/client-top-source.interface.js';
import { topItems } from './client-top.rules.js';

const dec = (value: string) => new Prisma.Decimal(value);
const currencies = new Map([
  ['here', 'BYN'],
  ['also-here', 'BYN'],
  ['abroad', 'EUR'],
]);

const row = (overrides: Partial<ClientTopSource> = {}): ClientTopSource => ({
  id: 'service-1',
  title: 'Haircut',
  unit: null,
  locationId: 'here',
  count: dec('1'),
  amount: dec('40'),
  lastAt: new Date('2026-11-01T10:00:00Z'),
  ...overrides,
});

describe('topItems', () => {
  it('merges one entity across locations of the same currency', () => {
    const [item] = topItems(
      [
        row(),
        row({
          locationId: 'also-here',
          count: dec('2'),
          amount: dec('70'),
          title: 'Haircut new',
          lastAt: new Date('2026-11-05T10:00:00Z'),
        }),
      ],
      currencies,
    );
    expect(item).toMatchObject({
      id: 'service-1',
      title: 'Haircut new',
      currency: 'BYN',
    });
    expect(item.count.toString()).toBe('3');
    expect(item.amount.toString()).toBe('110');
  });

  it('keeps a currency apart from the same entity in another one', () => {
    const items = topItems(
      [row(), row({ locationId: 'abroad', amount: dec('50') })],
      currencies,
    );
    expect(
      items.map((item) => [item.currency, item.amount.toString()]),
    ).toEqual([
      ['EUR', '50'],
      ['BYN', '40'],
    ]);
  });

  it('sorts by money, then count, and keeps at most the limit', () => {
    const rows = Array.from({ length: 7 }, (_, index) =>
      row({
        id: `service-${index}`,
        title: `Service ${index}`,
        amount: dec(String(10 + index)),
      }),
    );
    const items = topItems(rows, currencies);
    expect(items).toHaveLength(5);
    expect(items.map((item) => item.id)).toEqual([
      'service-6',
      'service-5',
      'service-4',
      'service-3',
      'service-2',
    ]);
    const tie = topItems(
      [
        row({ id: 'a', title: 'A', amount: dec('10'), count: dec('1') }),
        row({ id: 'b', title: 'B', amount: dec('10'), count: dec('3') }),
      ],
      currencies,
    );
    expect(tie.map((item) => item.id)).toEqual(['b', 'a']);
  });

  it('groups rows without an id by title and drops unknown locations', () => {
    const items = topItems(
      [
        row({ id: null, title: 'Gift', amount: dec('5') }),
        row({ id: null, title: 'Gift', amount: dec('6') }),
        row({ locationId: 'closed' }),
      ],
      currencies,
    );
    expect(items).toHaveLength(1);
    expect(items[0].amount.toString()).toBe('11');
  });
});
