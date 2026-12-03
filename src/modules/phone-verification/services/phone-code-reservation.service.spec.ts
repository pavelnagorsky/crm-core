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
});
