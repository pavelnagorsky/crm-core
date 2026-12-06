import { keysetWhere } from './keyset-where.js';

describe('keysetWhere', () => {
  it('walks a plain order after the cursor values', () => {
    expect(
      keysetWhere(
        [{ startAt: 'asc' }, { id: 'asc' }],
        { id: 'b-1', startAt: new Date('2026-01-01T00:00:00Z') },
      ),
    ).toEqual({
      OR: [
        { startAt: { gt: new Date('2026-01-01T00:00:00Z') } },
        {
          AND: [
            { startAt: new Date('2026-01-01T00:00:00Z') },
            { id: { gt: 'b-1' } },
          ],
        },
      ],
    });
  });

  it('compares descending fields with lt', () => {
    expect(
      keysetWhere(
        [{ lastName: 'desc' }, { firstName: 'desc' }, { id: 'desc' }],
        { id: 'c', lastName: 'Иванова', firstName: 'Анна' },
      ),
    ).toEqual({
      OR: [
        { lastName: { lt: 'Иванова' } },
        { AND: [{ lastName: 'Иванова' }, { firstName: { lt: 'Анна' } }] },
        {
          AND: [
            { lastName: 'Иванова' },
            { firstName: 'Анна' },
            { id: { lt: 'c' } },
          ],
        },
      ],
    });
  });

  it('keeps rows with NULL after a value when nulls go last', () => {
    const orderBy = [
      { trafficSource: { sort: 'asc', nulls: 'last' } },
      { id: 'asc' },
    ];
    expect(keysetWhere(orderBy, { id: 'x', trafficSource: 'VK' })).toEqual({
      OR: [
        { OR: [{ trafficSource: { gt: 'VK' } }, { trafficSource: null }] },
        { AND: [{ trafficSource: 'VK' }, { id: { gt: 'x' } }] },
      ],
    });
    expect(keysetWhere(orderBy, { id: 'x', trafficSource: null })).toEqual({
      OR: [{ AND: [{ trafficSource: null }, { id: { gt: 'x' } }] }],
    });
  });

  it('puts every value after NULL when nulls go first', () => {
    const orderBy = [
      { phone: { sort: 'desc', nulls: 'first' } },
      { id: 'desc' },
    ];
    expect(keysetWhere(orderBy, { id: 'x', phone: null })).toEqual({
      OR: [
        { phone: { not: null } },
        { AND: [{ phone: null }, { id: { lt: 'x' } }] },
      ],
    });
    expect(keysetWhere(orderBy, { id: 'x', phone: '+375' })).toEqual({
      OR: [
        { phone: { lt: '+375' } },
        { AND: [{ phone: '+375' }, { id: { lt: 'x' } }] },
      ],
    });
  });

  it('compares enum fields by their Postgres order', () => {
    const labels = ['PENDING', 'CONFIRMED', 'CANCELLED'];
    expect(
      keysetWhere([{ status: 'asc' }, { id: 'asc' }], { id: 'x', status: 'CONFIRMED' }, {
        status: labels,
      }),
    ).toEqual({
      OR: [
        { status: { in: ['CANCELLED'] } },
        { AND: [{ status: 'CONFIRMED' }, { id: { gt: 'x' } }] },
      ],
    });
    expect(
      keysetWhere([{ status: 'desc' }, { id: 'desc' }], { id: 'x', status: 'CONFIRMED' }, {
        status: labels,
      }),
    ).toEqual({
      OR: [
        { status: { in: ['PENDING'] } },
        { AND: [{ status: 'CONFIRMED' }, { id: { lt: 'x' } }] },
      ],
    });
  });

  it('refuses a NULL in a field whose order does not set nulls', () => {
    expect(() =>
      keysetWhere([{ roleTitle: 'asc' }, { id: 'asc' }], { id: 'x', roleTitle: null }),
    ).toThrow('roleTitle');
  });
});
