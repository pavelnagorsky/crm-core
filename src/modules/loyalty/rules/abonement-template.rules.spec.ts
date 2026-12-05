import { Prisma, ServiceStatus } from '@prisma/client';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { AbonementCounterMode } from '../enums/abonement-counter-mode.enum.js';
import { AbonementStartMode } from '../enums/abonement-start-mode.enum.js';
import { ValidityUnit } from '../enums/validity-unit.enum.js';
import { AbonementTemplateInput } from '../interfaces/abonement-template-input.interface.js';
import { AbonementTemplateWithComposition } from '../interfaces/abonement-template-with-composition.interface.js';
import {
  abonementTemplateData,
  assertCompositionLevels,
  compositionMarks,
  matchTitle,
  planComposition,
  templateSaleCounters,
  templateVisits,
} from './abonement-template.rules.js';

const d = (value: string) => new Prisma.Decimal(value);

const input = (
  over: Partial<AbonementTemplateInput> = {},
): AbonementTemplateInput => ({
  name: ' 10 занятий ',
  price: '450.00',
  counterMode: AbonementCounterMode.PER_SERVICE,
  visits: null,
  lines: [
    { title: 'LPG', visits: 10, serviceIds: ['s1', 's2'] },
    { title: 'Обёртывание', visits: 5, serviceIds: ['s3'] },
  ],
  priceLevelIds: ['lv1'],
  validityValue: 3,
  validityUnit: ValidityUnit.MONTH,
  startMode: AbonementStartMode.ON_SALE,
  startWithinDays: 30,
  freezeMaxTimes: 0,
  freezeMaxDays: 0,
  onSale: true,
  ...over,
});

const error = (fn: () => unknown) => {
  try {
    fn();
  } catch (caught) {
    return caught as { errorCode: string; payload: unknown };
  }
  return null;
};

const service = (
  id: string,
  locationId: string,
  price: string,
  sortOrder = 0,
) => ({
  id,
  title: id,
  locationId,
  status: ServiceStatus.ACTIVE,
  price: d(price),
  sortOrder,
});

function template(
  over: Partial<AbonementTemplateWithComposition> = {},
): AbonementTemplateWithComposition {
  return {
    id: 't1',
    brandId: 'b1',
    name: '15 процедур',
    price: d('450.00'),
    counterMode: AbonementCounterMode.PER_SERVICE,
    visits: null,
    validityValue: 3,
    validityUnit: ValidityUnit.MONTH,
    startMode: AbonementStartMode.ON_SALE,
    startWithinDays: null,
    freezeMaxTimes: 0,
    freezeMaxDays: 0,
    onSale: true,
    createdAt: new Date(),
    updatedAt: new Date(),
    lines: [
      {
        id: 'line1',
        templateId: 't1',
        title: 'LPG',
        visits: 10,
        sortOrder: 0,
        removedAt: null,
        services: [
          {
            lineId: 'line1',
            serviceId: 's1',
            locationId: 'l1',
            removedAt: null,
            service: service('s1', 'l1', '40.00'),
          },
          {
            lineId: 'line1',
            serviceId: 's2',
            locationId: 'l2',
            removedAt: null,
            service: service('s2', 'l2', '60.00', 1),
          },
        ],
      },
      {
        id: 'line2',
        templateId: 't1',
        title: 'Обёртывание',
        visits: 5,
        sortOrder: 1,
        removedAt: null,
        services: [
          {
            lineId: 'line2',
            serviceId: 's3',
            locationId: 'l1',
            removedAt: null,
            service: service('s3', 'l1', '50.00'),
          },
        ],
      },
    ],
    levels: [
      {
        templateId: 't1',
        priceLevelId: 'lv1',
        removedAt: null,
        priceLevel: {
          id: 'lv1',
          name: 'Мастер',
          locationId: 'l1',
          isDefault: true,
          sortOrder: 0,
        },
      },
    ],
    ...over,
  };
}

describe('abonementTemplateData', () => {
  it('PER_SERVICE: trims, drops the template visits and the start days of ON_SALE', () => {
    const data = abonementTemplateData(input({ visits: 7 }));
    expect(data.name).toBe('10 занятий');
    expect(data.visits).toBeNull();
    expect(data.startWithinDays).toBeNull();
    expect(data.lines.map((line) => line.visits)).toEqual([10, 5]);
  });

  it('SHARED: one line named as the template, without its own visits', () => {
    const data = abonementTemplateData(
      input({
        counterMode: AbonementCounterMode.SHARED,
        visits: 8,
        lines: [{ title: 'x', visits: 3, serviceIds: ['s1', 's1'] }],
      }),
    );
    expect(data.visits).toBe(8);
    expect(data.lines).toEqual([
      { id: null, title: '10 занятий', visits: null, serviceIds: ['s1'] },
    ]);
  });

  it('rejects broken bodies with the field', () => {
    const field = (over: Partial<AbonementTemplateInput>) =>
      (
        error(() => abonementTemplateData(input(over)))?.payload as {
          field: string;
        }[]
      )[0].field;
    expect(field({ price: '0.50' })).toBe('price');
    expect(
      field({
        counterMode: AbonementCounterMode.SHARED,
        visits: null,
        lines: [input().lines[0]],
      }),
    ).toBe('visits');
    expect(field({ counterMode: AbonementCounterMode.SHARED, visits: 5 })).toBe(
      'lines',
    );
    expect(
      field({
        lines: [
          { title: 'a', visits: 1, serviceIds: ['s1'] },
          { title: 'b', visits: 1, serviceIds: ['s1'] },
        ],
      }),
    ).toBe('lines.serviceIds');
    expect(
      field({ lines: [{ title: 'a', visits: 201, serviceIds: ['s1'] }] }),
    ).toBe('lines.visits');
    expect(field({ validityValue: 37 })).toBe('validityValue');
    expect(
      field({
        startMode: AbonementStartMode.ON_FIRST_VISIT,
        startWithinDays: null,
      }),
    ).toBe('startWithinDays');
    expect(field({ freezeMaxTimes: 0, freezeMaxDays: 3 })).toBe(
      'freezeMaxDays',
    );
    expect(field({ freezeMaxTimes: 2, freezeMaxDays: 0 })).toBe(
      'freezeMaxDays',
    );
  });
});

describe('planComposition', () => {
  const data = (over: Partial<AbonementTemplateInput> = {}) =>
    abonementTemplateData(input(over));

  it('a new template adds everything', () => {
    const plan = planComposition(null, data(), new Set(), false);
    expect(plan.lines.map((line) => line.id)).toEqual([null, null]);
    expect(plan.removedLines).toEqual([]);
    expect(plan.levelIds).toEqual(['lv1']);
  });

  it('without sales, what the save takes out is deleted', () => {
    const plan = planComposition(
      template(),
      data({
        lines: [{ id: 'line1', title: 'LPG', visits: 10, serviceIds: ['s1'] }],
        priceLevelIds: [],
      }),
      new Set(),
      false,
    );
    expect(plan.removedServices).toEqual([
      { lineId: 'line1', serviceId: 's2', mark: false },
    ]);
    expect(plan.removedLines).toEqual([{ id: 'line2', mark: false }]);
    expect(plan.removedLevels).toEqual([{ priceLevelId: 'lv1', mark: false }]);
    expect(compositionMarks(plan)).toEqual({
      servicesOrLevels: false,
      lineIds: [],
    });
  });

  it('with sales, services and levels are marked; a line only when it has sold counters', () => {
    const plan = planComposition(
      template(),
      data({
        lines: [{ id: 'line1', title: 'LPG', visits: 10, serviceIds: ['s1'] }],
      }),
      new Set(['line2']),
      true,
    );
    expect(plan.removedServices).toEqual([
      { lineId: 'line1', serviceId: 's2', mark: true },
    ]);
    expect(plan.removedLines).toEqual([{ id: 'line2', mark: true }]);
    expect(compositionMarks(plan)).toEqual({
      servicesOrLevels: true,
      lineIds: ['line2'],
    });
  });

  it('a removed row coming back is saved active; rows removed before are left alone', () => {
    const removed = template();
    removed.lines[1].removedAt = new Date('2026-11-01');
    const plan = planComposition(
      removed,
      data({
        lines: [
          { id: 'line2', title: 'Обёртывание', visits: 5, serviceIds: ['s3'] },
        ],
      }),
      new Set(['line1']),
      true,
    );
    expect(plan.lines).toEqual([
      {
        id: 'line2',
        title: 'Обёртывание',
        visits: 5,
        sortOrder: 0,
        serviceIds: ['s3'],
      },
    ]);
    expect(plan.removedLines).toEqual([{ id: 'line1', mark: true }]);
  });

  it('SHARED without a line id keeps the existing line; a foreign id is 400', () => {
    const shared = template({
      counterMode: AbonementCounterMode.SHARED,
      visits: 10,
    });
    shared.lines = [shared.lines[0]];
    const sharedData = data({
      counterMode: AbonementCounterMode.SHARED,
      visits: 10,
      lines: [{ title: '', serviceIds: ['s1', 's2'] }],
    });
    expect(
      planComposition(shared, sharedData, new Set(), true).lines[0].id,
    ).toBe('line1');
    expect(
      error(() =>
        planComposition(
          template(),
          data({
            lines: [{ id: 'other', title: 'a', visits: 1, serviceIds: ['s1'] }],
          }),
          new Set(),
          false,
        ),
      )?.errorCode,
    ).toBe(ErrorCode.VALIDATION_ERROR.code);
  });
});

describe('assertCompositionLevels', () => {
  it('a level outside the composition, then a location without a level', () => {
    expect(
      error(() =>
        assertCompositionLevels(
          new Set(['l1']),
          [{ id: 'lv9', locationId: 'l9' }],
          new Set(['l1', 'l9']),
        ),
      ),
    ).toMatchObject({
      errorCode: ErrorCode.ABONEMENT_LEVEL_OUTSIDE_COMPOSITION.code,
      payload: { priceLevelId: 'lv9' },
    });
    expect(
      error(() =>
        assertCompositionLevels(
          new Set(['l1', 'l2']),
          [{ id: 'lv1', locationId: 'l1' }],
          new Set(['l1', 'l2']),
        ),
      ),
    ).toMatchObject({
      errorCode: ErrorCode.ABONEMENT_LEVEL_MISSING.code,
      payload: { locationId: 'l2' },
    });
    expect(() =>
      assertCompositionLevels(
        new Set(['l1']),
        [{ id: 'lv1', locationId: 'l1' }],
        new Set(['l1']),
      ),
    ).not.toThrow();
  });

  it('a location without levels needs none', () => {
    expect(() =>
      assertCompositionLevels(
        new Set(['l1', 'l2']),
        [{ id: 'lv1', locationId: 'l1' }],
        new Set(['l1']),
      ),
    ).not.toThrow();
  });
});

describe('templateSaleCounters', () => {
  it('PER_SERVICE splits by visits × the regular price at the sale location', () => {
    // l1: LPG 40, wrap 50 -> base 650: 27.69 and 34.61 (floored).
    expect(
      templateSaleCounters(template(), 'l1').map((c) => [
        c.title,
        c.visits,
        c.visitPrice.toFixed(2),
      ]),
    ).toEqual([
      ['LPG', 10, '27.69'],
      ['Обёртывание', 5, '34.61'],
    ]);
    // l2: LPG is 60 there, wrap falls back to its first service.
    expect(
      templateSaleCounters(template(), 'l2')[0].visitPrice.toFixed(2),
    ).toBe('31.76');
  });

  it('SHARED takes the template visits and name, removed lines are not sold', () => {
    const shared = template({
      counterMode: AbonementCounterMode.SHARED,
      visits: 3,
      price: d('100.00'),
    });
    shared.lines[1].removedAt = new Date();
    expect(templateSaleCounters(shared, null)).toEqual([
      {
        templateLineId: 'line1',
        title: '15 процедур',
        visits: 3,
        visitPrice: d('33.33'),
      },
    ]);
    expect(templateVisits(shared)).toBe(3);
    expect(templateVisits(template())).toBe(15);
  });
});

it('matchTitle ignores case and edge spaces', () => {
  expect(matchTitle('  LPG-Массаж ')).toBe(matchTitle('lpg-массаж'));
});
