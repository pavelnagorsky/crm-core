export interface PageOpening {
  /** Our page the payer comes back to. */
  returnUrl: string;
  payerEmail: string | null;
}
