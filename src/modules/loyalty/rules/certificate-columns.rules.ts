import { CertificateColumns } from '../interfaces/certificate-columns.interface.js';

/**
 * The certificate columns of an account with their types narrowed. The database guarantees them
 * for type CERTIFICATE (`LoyaltyAccount_certificate_check`); an abonement here is a bug.
 */
export function certificateColumns(account: {
  id?: string;
  validUntil: Date | null;
  forServices: boolean | null;
  forProducts: boolean | null;
  allLocations: boolean | null;
  terms: string | null;
}): CertificateColumns {
  const { validUntil, forServices, forProducts, allLocations, terms } = account;
  if (
    validUntil === null ||
    forServices === null ||
    forProducts === null ||
    allLocations === null ||
    terms === null
  )
    throw new Error(`Account ${account.id ?? ''} is not a certificate`);
  return { validUntil, forServices, forProducts, allLocations, terms };
}

/** The last valid day of a certificate (always set, see `certificateColumns`). */
export function certificateValidUntilOf(account: {
  id?: string;
  validUntil: Date | null;
}): Date {
  if (!account.validUntil)
    throw new Error(`Account ${account.id ?? ''} has no last valid day`);
  return account.validUntil;
}
