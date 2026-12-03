import { Prisma } from '@prisma/client';
import { LoyaltyAccountStatus } from '../enums/loyalty-account-status.enum.js';
import { PublicCertificateStatus } from '../enums/public-certificate-status.enum.js';
import { LoyaltyAccountWithLocations } from '../interfaces/loyalty-account-with-locations.interface.js';
import { publicCertificateStatus } from './public-certificate-status.rules.js';

function account(
  overrides: Partial<LoyaltyAccountWithLocations> = {},
): LoyaltyAccountWithLocations {
  return {
    status: LoyaltyAccountStatus.ACTIVE,
    balance: new Prisma.Decimal('40.00'),
    validUntil: new Date('2026-12-10T00:00:00Z'),
    allLocations: false,
    locations: [{ locationId: 'here' }],
    ...overrides,
  } as LoyaltyAccountWithLocations;
}

const today = '2026-12-03';

describe('publicCertificateStatus', () => {
  it('is ACTIVE for a certificate with a balance that is valid here', () => {
    expect(publicCertificateStatus(account(), 'here', today)).toBe(
      PublicCertificateStatus.ACTIVE,
    );
  });

  it('is ACTIVE on the last day itself', () => {
    expect(publicCertificateStatus(account(), 'here', '2026-12-10')).toBe(
      PublicCertificateStatus.ACTIVE,
    );
  });

  it('is ACTIVE at any location of an all-locations certificate', () => {
    expect(
      publicCertificateStatus(
        account({ allLocations: true, locations: [] }),
        'elsewhere',
        today,
      ),
    ).toBe(PublicCertificateStatus.ACTIVE);
  });

  it('is WRONG_LOCATION where the certificate does not work', () => {
    expect(publicCertificateStatus(account(), 'elsewhere', today)).toBe(
      PublicCertificateStatus.WRONG_LOCATION,
    );
  });

  it('is VOIDED for a voided certificate, before anything else', () => {
    expect(
      publicCertificateStatus(
        account({ status: LoyaltyAccountStatus.VOIDED }),
        'elsewhere',
        '2030-01-01',
      ),
    ).toBe(PublicCertificateStatus.VOIDED);
  });

  it('is EXPIRED the day after the last day, even before the hourly job runs', () => {
    expect(publicCertificateStatus(account(), 'here', '2026-12-11')).toBe(
      PublicCertificateStatus.EXPIRED,
    );
  });

  it('is EXPIRED for an expired account', () => {
    expect(
      publicCertificateStatus(
        account({ status: LoyaltyAccountStatus.EXPIRED }),
        'here',
        today,
      ),
    ).toBe(PublicCertificateStatus.EXPIRED);
  });

  it('is USED for a spent certificate', () => {
    expect(
      publicCertificateStatus(
        account({
          status: LoyaltyAccountStatus.USED,
          balance: new Prisma.Decimal(0),
        }),
        'here',
        today,
      ),
    ).toBe(PublicCertificateStatus.USED);
  });

  it('is USED for a zero balance whose status has not caught up', () => {
    expect(
      publicCertificateStatus(
        account({ balance: new Prisma.Decimal(0) }),
        'here',
        today,
      ),
    ).toBe(PublicCertificateStatus.USED);
  });

  it('says EXPIRED rather than WRONG_LOCATION for an expired certificate elsewhere', () => {
    expect(publicCertificateStatus(account(), 'elsewhere', '2027-01-01')).toBe(
      PublicCertificateStatus.EXPIRED,
    );
  });
});
