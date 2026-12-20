export interface ServiceCreatedPayload {
  title: string;
  price: string;
  durationMinutes: number;
  currency: string;
  categoryName?: string;
  imageName?: string;
  /** Up to how many people at once; absent for one. */
  maxPartySize?: number;
  /** Seats of a class; absent for an individual service. */
  groupSeats?: number;
  /** An hourly service: the price is per hour, the length goes on this grid. */
  hourly?: { min: number; max: number; step: number };
}
