/** The counter of a booking item paid by an abonement (bookingItemAbonementSelect). */
export interface BookingItemAbonementCounter {
  title: string;
  initialVisits: number;
  balance: number;
  account: { name: string; validUntil: Date | null };
}
