import {
  inTransaction,
  testDb,
} from '../../../shared/database/transactions/testing/test-database.js';
import { PhoneCodePurpose } from '../enums/phone-code-purpose.enum.js';
import { PhoneVerificationState } from '../enums/phone-verification-state.enum.js';
import { PhoneCodeReservationService } from './phone-code-reservation.service.js';
import { PhoneCodeService } from './phone-code.service.js';

function setup() {
  const codes = {
    generate: vi.fn().mockReturnValue('4829'),
    hash: vi.fn().mockReturnValue('hash'),
  };
  const tx = {
    $executeRaw: vi.fn(),
    verifiedPhone: { findUnique: vi.fn() },
    phoneVerification: {
      findFirst: vi.fn().mockResolvedValue(null),
      upsert: vi.fn().mockResolvedValue({}),
      update: vi.fn().mockResolvedValue({}),
      create: vi.fn().mockResolvedValue({ id: 'unavailable-1' }),
    },
    phoneCodeSms: {
      findFirst: vi.fn().mockResolvedValue(null),
      count: vi.fn().mockResolvedValue(0),
      create: vi.fn().mockResolvedValue({ id: 'sms-1' }),
    },
  };
  const service = new PhoneCodeReservationService(
    codes as unknown as PhoneCodeService,
    testDb(),
  );
  return { service, tx };
}

const input = {
  locationId: 'location-1',
  phone: '+375291112233',
  ip: '203.0.113.7',
  purpose: PhoneCodePurpose.BOOKING,
};

describe('PhoneCodeReservationService', () => {
  it('sends a code to a phone nobody has confirmed', async () => {
    const { service, tx } = setup();

    const { result, sms } = await inTransaction(tx, () =>
      service.reserve(input),
    );

    expect(result.state).toBe(PhoneVerificationState.CODE_SENT);
    expect(sms?.code).toBe('4829');
  });

  it('sends a code to a phone that is already confirmed: it opens its certificates in a new browser', async () => {
    const { service, tx } = setup();
    tx.verifiedPhone.findUnique.mockResolvedValue({
      phone: input.phone,
      verifiedAt: new Date(),
      lastUsedAt: new Date(),
    });

    const { result, sms } = await inTransaction(tx, () =>
      service.reserve(input),
    );

    expect(result.state).toBe(PhoneVerificationState.CODE_SENT);
    expect(result.verificationId).toEqual(expect.any(String));
    expect(sms).not.toBeNull();
    expect(tx.phoneCodeSms.create).toHaveBeenCalledOnce();
  });

  it('keeps the SMS limits for a confirmed phone', async () => {
    const { service, tx } = setup();
    tx.verifiedPhone.findUnique.mockResolvedValue({
      phone: input.phone,
      verifiedAt: new Date(),
      lastUsedAt: new Date(),
    });
    // Three SMS to this phone in the last hour: the hourly limit is used up.
    tx.phoneCodeSms.count.mockResolvedValue(3);

    const { result, sms } = await inTransaction(tx, () =>
      service.reserve(input),
    );

    expect(result.state).toBe(PhoneVerificationState.UNAVAILABLE);
    expect(sms).toBeNull();
  });

  it.each([
    [PhoneCodePurpose.BOOKING, 400, PhoneVerificationState.CODE_SENT],
    [PhoneCodePurpose.BOOKING, 500, PhoneVerificationState.UNAVAILABLE],
    [PhoneCodePurpose.GUEST_PAGE, 399, PhoneVerificationState.CODE_SENT],
    [PhoneCodePurpose.GUEST_PAGE, 400, PhoneVerificationState.UNAVAILABLE],
  ])(
    'leaves the end of the platform day to bookings: %s after %i SMS',
    async (purpose, sent, state) => {
      const { service, tx } = setup();
      tx.phoneCodeSms.count.mockResolvedValueOnce(sent);

      const { result } = await inTransaction(tx, () =>
        service.reserve({ ...input, purpose }),
      );

      expect(result.state).toBe(state);
    },
  );

  it.each([
    [PhoneCodePurpose.BOOKING, true],
    [PhoneCodePurpose.GUEST_PAGE, false],
  ])(
    'opens a request without a code only for a booking: %s',
    async (purpose, isOpen) => {
      const { service, tx } = setup();
      tx.phoneCodeSms.count.mockResolvedValue(10_000);

      const { result } = await inTransaction(tx, () =>
        service.reserve({ ...input, purpose }),
      );

      expect(result.canRequestWithoutCodeAt !== null).toBe(isOpen);
      const [[{ data }]] = tx.phoneVerification.create.mock.calls;
      expect(data.requestAllowedAt !== null).toBe(isOpen);
    },
  );

  it.each(Object.values(PhoneCodePurpose))(
    'counts the day of a location apart for %s',
    async (purpose) => {
      const { service, tx } = setup();
      tx.phoneCodeSms.count.mockImplementation(
        async ({
          where,
        }: {
          where: { locationId?: string; purpose?: string };
        }) => (where.locationId && where.purpose !== purpose ? 100 : 0),
      );

      const { sms } = await inTransaction(tx, () =>
        service.reserve({ ...input, purpose }),
      );

      expect(sms).not.toBeNull();
      expect(tx.phoneCodeSms.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ purpose }),
      });
    },
  );

  it.each([
    ['works', 60_000, 0, PhoneVerificationState.CODE_SENT],
    ['has expired', -60_000, 0, PhoneVerificationState.UNAVAILABLE],
    ['has no tries left', 60_000, 5, PhoneVerificationState.UNAVAILABLE],
  ])(
    'signs in without a new SMS only by a code that works: the code %s',
    async (_, expiresIn, attempts, state) => {
      const { service, tx } = setup();
      tx.phoneCodeSms.count.mockResolvedValue(3);
      tx.phoneVerification.findFirst.mockResolvedValue({
        id: 'verification-1',
        expiresAt: new Date(Date.now() + expiresIn),
        attempts,
      });

      const { result, sms } = await inTransaction(tx, () =>
        service.reserve({
          ...input,
          verificationId: 'verification-1',
          purpose: PhoneCodePurpose.GUEST_PAGE,
        }),
      );

      expect(result.state).toBe(state);
      expect(sms).toBeNull();
    },
  );

  it('shows the live code again without an SMS when a reloaded page asks within the pause', async () => {
    const { service, tx } = setup();
    const sentAt = new Date(Date.now() - 20_000);
    const expiresAt = new Date(Date.now() + 9 * 60_000);
    tx.phoneCodeSms.findFirst.mockResolvedValue({ createdAt: sentAt });
    tx.phoneVerification.findFirst.mockResolvedValue({
      id: 'live-1',
      expiresAt,
      requestAllowedAt: null,
    });

    const { result, sms } = await inTransaction(tx, () =>
      service.reserve(input),
    );

    expect(result.state).toBe(PhoneVerificationState.CODE_SENT);
    expect(result.verificationId).toBe('live-1');
    expect(result.expiresAt).toBe(expiresAt);
    expect(result.resendAt?.getTime()).toBeGreaterThan(Date.now());
    expect(sms).toBeNull();
    expect(tx.phoneCodeSms.create).not.toHaveBeenCalled();
  });

  it('answers «too early» within the pause when the phone has no live code at this location', async () => {
    const { service, tx } = setup();
    tx.phoneCodeSms.findFirst.mockResolvedValue({
      createdAt: new Date(Date.now() - 20_000),
    });

    await expect(
      inTransaction(tx, () => service.reserve(input)),
    ).rejects.toMatchObject({
      errorCode: 'PHONE_CODE_TOO_EARLY',
    });
    expect(tx.phoneCodeSms.create).not.toHaveBeenCalled();
  });
});
