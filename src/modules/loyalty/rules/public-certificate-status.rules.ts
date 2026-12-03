import { CertificateUnusableReason } from '../enums/certificate-unusable-reason.enum.js';
import { PublicCertificateStatus } from '../enums/public-certificate-status.enum.js';
import { LoyaltyAccountWithLocations } from '../interfaces/loyalty-account-with-locations.interface.js';
import { certificateUnusableReason } from './certificate-eligibility.rules.js';

/** Payload `status` of CERTIFICATE_NOT_USABLE for a code that is not a certificate of the brand. */
export const CERTIFICATE_UNKNOWN_STATUS = 'NOT_FOUND';

/**
 * The status of a found certificate at a location on `today` ("YYYY-MM-DD" in its zone):
 * voided, expired (also by date, before the hourly job runs), used up, valid elsewhere, or
 * ACTIVE. Only ACTIVE may be named in an online booking.
 */
export function publicCertificateStatus(
  account: LoyaltyAccountWithLocations,
  locationId: string,
  today: string,
): PublicCertificateStatus {
  const reason = certificateUnusableReason(account, locationId, today);
  switch (reason) {
    case null:
    case CertificateUnusableReason.WRONG_SCOPE:
      return PublicCertificateStatus.ACTIVE;
    case CertificateUnusableReason.VOIDED:
      return PublicCertificateStatus.VOIDED;
    case CertificateUnusableReason.EXPIRED:
      return PublicCertificateStatus.EXPIRED;
    case CertificateUnusableReason.USED:
      return PublicCertificateStatus.USED;
    case CertificateUnusableReason.WRONG_LOCATION:
      return PublicCertificateStatus.WRONG_LOCATION;
  }
}
