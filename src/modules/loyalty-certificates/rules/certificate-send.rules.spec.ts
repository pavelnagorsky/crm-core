import { LoyaltyAccountStatus } from '@prisma/client';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { assertSendable, assertSendContacts } from './certificate-send.rules.js';

const account = (status: LoyaltyAccountStatus, validUntil = '2026-12-31') => ({
  status,
  validUntil: new Date(`${validUntil}T00:00:00Z`),
});

const code = (call: () => void): string => {
  try {
    call();
  } catch (error) {
    if (error instanceof AppException) return error.errorCode;
    throw error;
  }
  return 'none';
};

describe('assertSendContacts', () => {
  it('needs a phone or an email', () => {
    expect(code(() => assertSendContacts({}))).toBe('VALIDATION_ERROR');
    expect(code(() => assertSendContacts({ phone: ' ', email: null }))).toContain(
      'VALIDATION_ERROR',
    );
    expect(code(() => assertSendContacts({ phone: '+375291112233' }))).toBe('none');
    expect(code(() => assertSendContacts({ email: 'a@b.by' }))).toBe('none');
  });
});

describe('assertSendable', () => {
  const today = '2026-11-20';

  it('an ACTIVE certificate can be sent, also on its last day', () => {
    expect(
      code(() => assertSendable(account(LoyaltyAccountStatus.ACTIVE), today)),
    ).toBe('none');
    expect(
      code(() =>
        assertSendable(account(LoyaltyAccountStatus.ACTIVE, '2026-11-20'), today),
      ),
    ).toBe('none');
  });

  it('VOIDED, EXPIRED and USED are not sent, each with its code', () => {
    expect(
      code(() => assertSendable(account(LoyaltyAccountStatus.VOIDED), today)),
    ).toBe('CERTIFICATE_VOIDED');
    expect(
      code(() => assertSendable(account(LoyaltyAccountStatus.EXPIRED), today)),
    ).toBe('CERTIFICATE_EXPIRED');
    expect(
      code(() => assertSendable(account(LoyaltyAccountStatus.USED), today)),
    ).toBe('CERTIFICATE_NOT_USABLE');
  });

  it('an ACTIVE one past its last day (the job has not run yet) counts as expired', () => {
    const text = code(() =>
      assertSendable(account(LoyaltyAccountStatus.ACTIVE, '2026-11-19'), today),
    );
    expect(text).toBe('CERTIFICATE_EXPIRED');
  });
});
