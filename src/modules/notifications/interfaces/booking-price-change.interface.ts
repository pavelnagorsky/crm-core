/** A move changed what the client pays for the services: both totals as shown, "60 BYN", "60,50 BYN". */
export interface BookingPriceChange {
  price: string;
  previousPrice: string;
}
