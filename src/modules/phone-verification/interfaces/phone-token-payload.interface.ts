/**
 * Signed content of a phone token: the confirmed phone, the brand it opens (null: every brand) and
 * the expiry in epoch milliseconds.
 */
export interface PhoneTokenPayload {
  phone: string;
  brandId: string | null;
  exp: number;
}
