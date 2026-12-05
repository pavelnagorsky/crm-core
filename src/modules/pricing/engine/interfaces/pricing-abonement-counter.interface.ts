/** A visit counter of an abonement the client may use (LoyaltyFacade.abonementsFor). */
export interface PricingAbonementCounter {
  counterId: string;
  title: string;
  /** Visits sold on the counter. */
  total: number;
  /** Visits not written off yet. */
  balance: number;
  /** Visits held by live bookings, the priced booking excluded. */
  reserved: number;
  /** Price of one visit, minor units. */
  visitPrice: number;
  /** Services the counter covers (rule «Состав»: removedAt is null or after the sale). */
  serviceIds: readonly string[];
}
