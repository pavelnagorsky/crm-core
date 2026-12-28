/** Whose phone was confirmed, in which brand, and on which site the code was typed. */
export interface PhoneTokenRequest {
  phone: string;
  brandId: string;
  /** The Origin header of the request; undefined without one. */
  origin: string | undefined;
}
