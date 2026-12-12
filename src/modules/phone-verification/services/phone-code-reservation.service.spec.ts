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
  );
  return { service, tx };
}

const input = {
  locationId: 'location-1',
  phone: '+375291112233',
  ip: '203.0.113.7',
};

describe('PhoneCodeReservationService', () => {
  it('sends a code to a phone nobody has confirmed', async () => {
    const { service, tx } = setup();

    const { result, sms } = await service.reserve(input, tx as never);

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

    const { result, sms } = await service.reserve(input, tx as never);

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

    const { result, sms } = await service.reserve(input, tx as never);

    expect(result.state).toBe(PhoneVerificationState.UNAVAILABLE);
    expect(sms).toBeNull();
  });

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

    const { result, sms } = await service.reserve(input, tx as never);

    expect(result.state).toBe(PhoneVerificationState.CODE_SENT);
    expect(result.verificationId).toBe('live-1');
    expect(result.expiresAt).toBe(expiresAt);
    expect(result.resendAt?.getTime()).toBeGreaterThan(Date.now());
    expect(sms).toBeNull();
    expect(tx.phoneCodeSms.create).not.toHaveBeenCalled();
  });

  it('answers «too early» within the pause when the phone has no live code at this location', async () => {
    const { service, tx } = setup();
    tx.phoneCodeSms.findFirst.mockResolvedValue({ createdAt: new Date(Date.now() - 20_000) });

    await expect(service.reserve(input, tx as never)).rejects.toMatchObject({
      errorCode: 'PHONE_CODE_TOO_EARLY',
    });
    expect(tx.phoneCodeSms.create).not.toHaveBeenCalled();
  });
});
