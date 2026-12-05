/** The abonement that pays for a line. */
export interface LineAbonement {
  accountId: string;
  counterId: string;
  name: string;
  /** Price of one visit of the counter, minor units. */
  visitPrice: number;
  /** Free visits of the counter after this line. */
  remaining: number;
  /** Visits sold on the counter. */
  total: number;
  validUntil: string | null;
}
