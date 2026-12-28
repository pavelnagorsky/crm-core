import { ServiceStatus } from '@prisma/client';
import { AbonementPublicRow } from '../constants/abonement-public.include.js';
import { publicAbonement } from './public-abonement.rules.js';

const day = (value: string) => new Date(`${value}T00:00:00.000Z`);
const TODAY = '2026-12-04';

type Line = NonNullable<
  AbonementPublicRow['counters'][number]['templateLine']
>;

function line(overrides: Partial<Line> = {}, services: Line['services'] = []): Line {
  return {
    removedAt: null,
    services: services.length
      ? services
      : [service('loc-1', 'Массаж спины')],
    ...overrides,
  };
}

function service(
  locationId: string,
  title: string,
  overrides: Partial<Line['services'][number]> = {},
): Line['services'][number] {
  return {
    locationId,
    removedAt: null,
    service: { title, status: ServiceStatus.ACTIVE },
    ...overrides,
  };
}

function row(overrides: Partial<AbonementPublicRow> = {}): AbonementPublicRow {
  return {
    name: 'Массаж спины x10',
    issuedAt: new Date('2026-11-01T09:00:00.000Z'),
    validUntil: day('2027-05-24'),
    timezone: 'Europe/Minsk',
    abonement: { startDeadline: null },
    freezes: [],
    counters: [
      { id: 'c1', initialVisits: 10, balance: 8, templateLine: line() },
    ],
    ...overrides,
  } as unknown as AbonementPublicRow;
}

describe('publicAbonement', () => {
  it('shows the free visits, the last day and the services of the location', () => {
    expect(publicAbonement(row(), ['loc-1'], new Map([['c1', 3]]), TODAY)).toEqual({
      name: 'Массаж спины x10',
      remaining: 5,
      reserved: 3,
      total: 10,
      validUntil: '2027-05-24',
      frozenUntil: null,
      services: ['Массаж спины'],
      locationIds: ['loc-1'],
    });
  });

  it('is hidden at a location none of its services is at', () => {
    expect(publicAbonement(row(), ['loc-2'], new Map(), TODAY)).toBeNull();
  });

  it('sums only the counters that work at the location', () => {
    const listed = publicAbonement(
      row({
        counters: [
          { id: 'c1', initialVisits: 10, balance: 8, templateLine: line() },
          {
            id: 'c2',
            initialVisits: 5,
            balance: 5,
            templateLine: line({}, [service('loc-2', 'Обёртывание')]),
          },
        ] as AbonementPublicRow['counters'],
      }),
      ['loc-1'],
      new Map(),
      TODAY,
    );
    expect(listed).toMatchObject({ remaining: 8, total: 10 });
    expect(listed?.services).toEqual(['Массаж спины']);
  });

  it('joins the counters of several locations and says where it works', () => {
    const listed = publicAbonement(
      row({
        counters: [
          { id: 'c1', initialVisits: 10, balance: 8, templateLine: line() },
          {
            id: 'c2',
            initialVisits: 5,
            balance: 5,
            templateLine: line({}, [service('loc-2', 'Обёртывание')]),
          },
        ] as AbonementPublicRow['counters'],
      }),
      ['loc-3', 'loc-2', 'loc-1'],
      new Map([['c2', 1]]),
      TODAY,
    );
    expect(listed).toMatchObject({
      remaining: 12,
      reserved: 1,
      total: 15,
      services: ['Массаж спины', 'Обёртывание'],
      locationIds: ['loc-2', 'loc-1'],
    });
  });

  it('covers a service removed from the template after the sale, not before it', () => {
    const lines = (removedAt: Date) =>
      row({
        counters: [
          {
            id: 'c1',
            initialVisits: 10,
            balance: 8,
            templateLine: line({}, [
              service('loc-1', 'Массаж спины', { removedAt }),
            ]),
          },
        ] as AbonementPublicRow['counters'],
      });
    expect(
      publicAbonement(lines(new Date('2026-11-20T00:00:00.000Z')), ['loc-1'], new Map(), TODAY),
    ).not.toBeNull();
    expect(
      publicAbonement(lines(new Date('2026-10-20T00:00:00.000Z')), ['loc-1'], new Map(), TODAY),
    ).toBeNull();
  });

  it('skips an inactive service and a line removed before the sale', () => {
    const inactive = row({
      counters: [
        {
          id: 'c1',
          initialVisits: 10,
          balance: 8,
          templateLine: line({}, [
            service('loc-1', 'Массаж спины', {
              service: { title: 'Массаж спины', status: ServiceStatus.INACTIVE },
            }),
          ]),
        },
      ] as AbonementPublicRow['counters'],
    });
    expect(publicAbonement(inactive, ['loc-1'], new Map(), TODAY)).toBeNull();
    const removedLine = row({
      counters: [
        {
          id: 'c1',
          initialVisits: 10,
          balance: 8,
          templateLine: line({ removedAt: new Date('2026-10-01T00:00:00.000Z') }),
        },
      ] as AbonementPublicRow['counters'],
    });
    expect(publicAbonement(removedLine, ['loc-1'], new Map(), TODAY)).toBeNull();
  });

  it('never goes below zero when more visits are held than left', () => {
    expect(
      publicAbonement(row(), ['loc-1'], new Map([['c1', 12]]), TODAY)?.remaining,
    ).toBe(0);
  });

  it('shows the last day of the freeze that covers today', () => {
    const listed = publicAbonement(
      row({
        freezes: [
          { startDate: day('2026-12-01'), endDate: day('2026-12-10') },
          { startDate: day('2026-12-20'), endDate: day('2026-12-25') },
        ] as AbonementPublicRow['freezes'],
      }),
      ['loc-1'],
      new Map(),
      TODAY,
    );
    expect(listed?.frozenUntil).toBe('2026-12-10');
  });

  it('has no last day while the term has not started, and drops it after the start deadline', () => {
    const notStarted = row({
      validUntil: null,
      abonement: { startDeadline: day('2026-12-30') },
    } as Partial<AbonementPublicRow>);
    expect(publicAbonement(notStarted, ['loc-1'], new Map(), TODAY)?.validUntil).toBeNull();
    const late = row({
      validUntil: null,
      abonement: { startDeadline: day('2026-12-01') },
    } as Partial<AbonementPublicRow>);
    expect(publicAbonement(late, ['loc-1'], new Map(), TODAY)).toBeNull();
  });

  it('is hidden once its last day has passed', () => {
    expect(
      publicAbonement(row({ validUntil: day('2026-12-03') }), ['loc-1'], new Map(), TODAY),
    ).toBeNull();
    expect(
      publicAbonement(row({ validUntil: day('2026-12-04') }), ['loc-1'], new Map(), TODAY),
    ).not.toBeNull();
  });
});
