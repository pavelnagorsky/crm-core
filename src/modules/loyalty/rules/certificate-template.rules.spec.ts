import { Prisma } from '@prisma/client';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { CertificateAmountType } from '../enums/certificate-amount-type.enum.js';
import { ValidityUnit } from '../enums/validity-unit.enum.js';
import { CertificateTemplateInput } from '../interfaces/certificate-template-input.interface.js';
import {
  certificateSaleAmount,
  certificateTemplateData,
} from './certificate-template.rules.js';

const base: CertificateTemplateInput = {
  name: ' Подарок ',
  amountType: CertificateAmountType.FIXED,
  amount: '100.00',
  minAmount: '10.00',
  maxAmount: '20.00',
  validityValue: 6,
  validityUnit: ValidityUnit.MONTH,
  forServices: true,
  forProducts: false,
  allLocations: true,
  locationIds: ['l1'],
  terms: ' Предъявите код ',
  onSale: true,
};

function failure(input: CertificateTemplateInput) {
  try {
    certificateTemplateData(input);
  } catch (error) {
    if (!(error instanceof AppException)) throw error;
    return { code: error.errorCode, payload: error.payload };
  }
  return null;
}

const field = (input: CertificateTemplateInput) =>
  (failure(input)?.payload as { field: string }[] | undefined)?.[0]?.field;

describe('certificateTemplateData', () => {
  it('keeps a FIXED amount, drops the range and the locations of all locations', () => {
    const data = certificateTemplateData(base);
    expect(data.name).toBe('Подарок');
    expect(data.terms).toBe('Предъявите код');
    expect(data.amount?.toFixed(2)).toBe('100.00');
    expect(data.minAmount).toBeNull();
    expect(data.maxAmount).toBeNull();
    expect(data.locationIds).toEqual([]);
  });

  it('keeps a RANGE and drops the fixed amount', () => {
    const data = certificateTemplateData({
      ...base,
      amountType: CertificateAmountType.RANGE,
    });
    expect(data.amount).toBeNull();
    expect(data.minAmount?.toFixed(2)).toBe('10.00');
    expect(data.maxAmount?.toFixed(2)).toBe('20.00');
  });

  it('checks the amounts', () => {
    expect(field({ ...base, amount: null })).toBe('amount');
    expect(field({ ...base, amount: '0.99' })).toBe('amount');
    expect(field({ ...base, amount: '100000.01' })).toBe('amount');
    expect(failure({ ...base, amount: '100000.00' })).toBeNull();
    const range = { ...base, amountType: CertificateAmountType.RANGE };
    expect(field({ ...range, minAmount: undefined })).toBe('minAmount');
    expect(field({ ...range, maxAmount: '10.00' })).toBe('maxAmount');
    expect(field({ ...range, maxAmount: '9.00' })).toBe('maxAmount');
    expect(field({ ...range, maxAmount: '100001.00' })).toBe('maxAmount');
    expect(failure({ ...range, maxAmount: null })).toBeNull();
    expect(
      certificateTemplateData({ ...range, maxAmount: undefined }).maxAmount,
    ).toBeNull();
  });

  it('checks the validity per unit', () => {
    const { DAY, MONTH } = ValidityUnit;
    expect(
      failure({ ...base, validityUnit: MONTH, validityValue: 36 }),
    ).toBeNull();
    expect(field({ ...base, validityUnit: MONTH, validityValue: 37 })).toBe(
      'validityValue',
    );
    expect(
      failure({ ...base, validityUnit: DAY, validityValue: 1095 }),
    ).toBeNull();
    expect(field({ ...base, validityUnit: DAY, validityValue: 1096 })).toBe(
      'validityValue',
    );
    expect(field({ ...base, validityValue: 0 })).toBe('validityValue');
  });

  it('needs services, products or both', () => {
    expect(
      failure({ ...base, forServices: false, forProducts: false })?.code,
    ).toBe('CERTIFICATE_SCOPE_EMPTY');
    expect(
      failure({ ...base, forServices: false, forProducts: true }),
    ).toBeNull();
  });

  it('needs at least one location without allLocations, without repeats', () => {
    expect(field({ ...base, allLocations: false, locationIds: [] })).toBe(
      'locationIds',
    );
    expect(field({ ...base, allLocations: false, locationIds: null })).toBe(
      'locationIds',
    );
    expect(
      certificateTemplateData({
        ...base,
        allLocations: false,
        locationIds: ['l1', 'l2', 'l1'],
      }).locationIds,
    ).toEqual(['l1', 'l2']);
  });

  it('rejects blank name and terms', () => {
    expect(field({ ...base, name: '  ' })).toBe('name');
    expect(field({ ...base, terms: '' })).toBe('terms');
  });
});

describe('certificateSaleAmount', () => {
  const d = (value: string) => new Prisma.Decimal(value);
  const range = {
    amountType: CertificateAmountType.RANGE,
    amount: null,
    minAmount: d('10.00'),
    maxAmount: d('50.00'),
  };

  it('takes the FIXED amount and ignores the chosen one', () => {
    expect(
      certificateSaleAmount(
        {
          ...range,
          amountType: CertificateAmountType.FIXED,
          amount: d('30.00'),
        },
        '99.00',
      ).toFixed(2),
    ).toBe('30.00');
  });

  it('takes a RANGE amount within the bounds', () => {
    expect(certificateSaleAmount(range, '10.00').toFixed(2)).toBe('10.00');
    expect(certificateSaleAmount(range, '50.00').toFixed(2)).toBe('50.00');
    expect(() => certificateSaleAmount(range, '9.99')).toThrow(AppException);
    expect(() => certificateSaleAmount(range, '50.01')).toThrow(AppException);
    expect(() => certificateSaleAmount(range, null)).toThrow(AppException);
  });

  it('caps a RANGE without maxAmount at the platform maximum', () => {
    const open = { ...range, maxAmount: null };
    expect(certificateSaleAmount(open, '100000.00').toFixed(2)).toBe(
      '100000.00',
    );
    expect(() => certificateSaleAmount(open, '9.99')).toThrow(AppException);
    expect(() => certificateSaleAmount(open, '100000.01')).toThrow(
      AppException,
    );
  });
});
