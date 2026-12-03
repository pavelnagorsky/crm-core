/** Signed content of a phone token: the confirmed phone and the expiry in epoch milliseconds. */
export interface PhoneTokenPayload {
  phone: string;
  exp: number;
}
