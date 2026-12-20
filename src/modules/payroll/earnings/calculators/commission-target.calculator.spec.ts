import {
  CommissionBase,
  EarningChangeReason,
  Prisma,
  StaffEarningType,
} from '@prisma/client';
import { CompensationPlanWithRates } from '../../compensation/interfaces/compensation-plan-with-rates.interface.js';
import { CommissionSourceLine } from '../interfaces/commission-source-line.interface.js';
import { CommissionTargetCalculator } from './commission-target.calculator.js';
import { EarningCalculator } from './earning.calculator.js';

const d = (value: string) => new Prisma.Decimal(value);

function plan(
  overrides: Partial<CompensationPlanWithRates> = {},
): CompensationPlanWithRates {
  return {
    id: 'plan-1',
    commissionBase: CommissionBase.CHARGED,
    serviceCommissionPercent: d('40'),
    productCommissionPercent: d('10'),
    loyaltySaleCommissionPercent: d('5'),
    serviceRates: [],
    ...overrides,
  } as CompensationPlanWithRates;
}

function line(overrides: Partial<CommissionSourceLine>): CommissionSourceLine {
  return {
    lineKey: 'booking-item:item-1',
    type: StaffEarningType.SERVICE_COMMISSION,
    staffId: 'anna',
    active: true,
    originalOn: new Date('2026-11-28'),
    correctionReason: EarningChangeReason.VISIT_EDITED,
    description: 'Стрижка',
    refs: {},
    ...overrides,
  };
}

const service = (prices: Partial<CommissionSourceLine> = {}) =>
  line({
    serviceId: 'service-1',
    listPrice: d('100.00'),
    chargedPrice: d('80.00'),
    customPrice: null,
    ...prices,
  });

const product = (fields: Partial<CommissionSourceLine> = {}) =>
  line({
    lineKey: 'order-item:item-1',
    type: StaffEarningType.PRODUCT_COMMISSION,
    lineTotal: d('90.00'),
    listLineTotal: d('100.00'),
    quantity: d('3'),
    returnedQuantity: d('0'),
    returnedLineTotal: d('0'),
    ...fields,
  });

const loyalty = (fields: Partial<CommissionSourceLine> = {}) =>
  line({
    lineKey: 'order-item:item-1',
    type: StaffEarningType.LOYALTY_SALE_COMMISSION,
    price: d('200.00'),
    refundedAmount: d('0'),
    ...fields,
  });

describe('CommissionTargetCalculator', () => {
  const calculator = new CommissionTargetCalculator(new EarningCalculator());

  describe('the bonus-paid part (docs/loyalty-stage2-api.md, section 13)', () => {
    // Haircut 60.00 (Anna, 40%) and manicure 40.00 (Olga, 30%), 20 bonuses: shares 12.00 and 8.00.
    const haircut = service({ chargedPrice: d('60.00'), listPrice: d('60.00'), bonusPart: d('12.00') });
    const manicure = service({
      staffId: 'olga',
      chargedPrice: d('40.00'),
      listPrice: d('40.00'),
      bonusPart: d('8.00'),
    });

    it('excluded by the plan: the percent of the base without the share', () => {
      expect(calculator.target(haircut, plan({ excludeBonusPaidPart: true }))).toMatchObject({
        amount: d('19.20'),
        base: d('48.00'),
        bonusPaidAmount: d('12.00'),
      });
      expect(
        calculator.target(
          manicure,
          plan({ excludeBonusPaidPart: true, serviceCommissionPercent: d('30') }),
        ),
      ).toMatchObject({ amount: d('9.60'), base: d('32.00'), bonusPaidAmount: d('8.00') });
    });

    it('by default the bonus part does not touch the master', () => {
      expect(calculator.target(haircut, plan())).toMatchObject({
        amount: d('24.00'),
        base: d('60.00'),
        bonusPaidAmount: null,
      });
    });

    it('comes off a LIST base too and never takes the base below 0', () => {
      expect(
        calculator.target(
          service({ bonusPart: d('20.00') }),
          plan({ excludeBonusPaidPart: true, commissionBase: CommissionBase.LIST }),
        ),
      ).toMatchObject({ base: d('80.00'), amount: d('32.00') });
      expect(
        calculator.target(
          service({ bonusPart: d('500.00') }),
          plan({ excludeBonusPaidPart: true }),
        ),
      ).toMatchObject({ base: d('0'), amount: d('0'), bonusPaidAmount: d('80.00') });
    });

    it('a product line loses the commission of its share after returns', () => {
      expect(
        calculator.target(
          product({ bonusPart: d('30.00') }),
          plan({ excludeBonusPaidPart: true }),
        ),
      ).toMatchObject({ amount: d('6.00'), base: d('60.00'), bonusPaidAmount: d('30.00') });
    });
  });

  describe('rates of a group session (docs/companies-groups-tech.md, 7.3)', () => {
    const rates = plan({
      groupSessionRate: d('40.00'),
      groupAttendeeRate: d('5.00'),
    });
    const session = line({ type: StaffEarningType.GROUP_SESSION_RATE });
    const attendees = line({
      type: StaffEarningType.GROUP_ATTENDEE_RATE,
      attendees: 7,
    });

    it('pays for the session once and for every person who came', () => {
      expect(calculator.target(session, rates)).toMatchObject({
        amount: d('40.00'),
        rateAmount: d('40.00'),
        quantity: d('1'),
        base: null,
        ratePercent: null,
      });
      expect(calculator.target(attendees, rates)).toMatchObject({
        amount: d('35.00'),
        rateAmount: d('5.00'),
        quantity: d('7'),
      });
    });

    it('keeps the rate the line already earns at', () => {
      expect(calculator.target(attendees, rates, d('3.00'))).toMatchObject({
        amount: d('21.00'),
        rateAmount: d('3.00'),
      });
    });

    it('earns nothing on an empty rate', () => {
      const empty = plan({ groupSessionRate: null, groupAttendeeRate: null });
      expect(calculator.target(session, empty)).toBeNull();
      expect(calculator.target(attendees, empty)).toBeNull();
    });
  });

  it('earns nothing for an inactive line, a line without a master or without a plan', () => {
    expect(calculator.target(service({ active: false }), plan())).toBeNull();
    expect(calculator.target(service({ staffId: null }), plan())).toBeNull();
    expect(calculator.target(service(), null)).toBeNull();
    expect(
      calculator.target(service(), plan({ serviceCommissionPercent: null })),
    ).toBeNull();
  });

  it.each([
    [CommissionBase.CHARGED, null, '80.00', '32.00'],
    [CommissionBase.LIST, null, '100.00', '40.00'],
    [CommissionBase.CHARGED, '60.00', '60.00', '24.00'],
    [CommissionBase.LIST, '60.00', '100.00', '40.00'],
    [CommissionBase.LIST, '130.00', '130.00', '52.00'],
  ])(
    'takes a visit commission from the right price (plan %s, own price %s)',
    (commissionBase, customPrice, base, amount) => {
      const target = calculator.target(
        service({ customPrice: customPrice ? d(customPrice) : null }),
        plan({ commissionBase }),
      );
      expect(target?.base?.toFixed(2)).toBe(base);
      expect(target?.amount.toFixed(2)).toBe(amount);
      expect(target?.planId).toBe('plan-1');
    },
  );

  it('takes a visit paid by an abonement from the visit price, or from the list price with LIST', () => {
    const visit = service({
      listPrice: d('40.00'),
      chargedPrice: d('40.00'),
      abonementVisitPrice: d('27.69'),
    });
    expect(calculator.target(visit, plan())?.amount.toFixed(2)).toBe('11.08');
    expect(
      calculator
        .target(visit, plan({ commissionBase: CommissionBase.LIST }))
        ?.amount.toFixed(2),
    ).toBe('16.00');
  });

  it('uses the rate of the service when the plan has one', () => {
    const target = calculator.target(
      service(),
      plan({
        serviceRates: [
          { serviceId: 'service-1', commissionPercent: d('50') },
        ] as CompensationPlanWithRates['serviceRates'],
      }),
    );
    expect(target?.amount.toFixed(2)).toBe('40.00');
  });

  it('keeps the rate the line already earns at over the plan of today (B12)', () => {
    expect(
      calculator.target(service(), plan(), d('30'))?.amount.toFixed(2),
    ).toBe('24.00');
    expect(
      calculator
        .target(product(), plan({ productCommissionPercent: null }), d('8'))
        ?.amount.toFixed(2),
    ).toBe('7.20');
  });

  it('takes back the returned money of a product line with the CHARGED base', () => {
    const target = calculator.target(
      product({ returnedQuantity: d('1'), returnedLineTotal: d('30.00') }),
      plan(),
    );
    expect(target?.amount.toFixed(2)).toBe('6.00');
    expect(target?.base?.toFixed(2)).toBe('60.00');
  });

  it('takes back the same share of a LIST base as of the quantity', () => {
    const lines = [d('1'), d('2')].map((returnedQuantity) =>
      calculator.target(
        product({ returnedQuantity }),
        plan({ commissionBase: CommissionBase.LIST }),
      ),
    );
    // 10% of 100.00 less 10% of 33.33, then of 66.67.
    expect(lines.map((target) => target?.amount.toFixed(2))).toEqual([
      '6.67',
      '3.33',
    ]);
  });

  it('earns nothing for a product line returned in full', () => {
    const target = calculator.target(
      product({ returnedQuantity: d('3'), returnedLineTotal: d('90.00') }),
      plan({ commissionBase: CommissionBase.LIST }),
    );
    expect(target?.amount.toFixed(2)).toBe('0.00');
  });

  it('takes back commission x refunded / price of a sold certificate or abonement', () => {
    expect(calculator.target(loyalty(), plan())?.amount.toFixed(2)).toBe(
      '10.00',
    );
    expect(
      calculator
        .target(loyalty({ refundedAmount: d('50.00') }), plan())
        ?.amount.toFixed(2),
    ).toBe('7.50');
    expect(
      calculator
        .target(loyalty({ refundedAmount: d('200.00') }), plan())
        ?.amount.toFixed(2),
    ).toBe('0.00');
  });
});
