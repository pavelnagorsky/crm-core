export interface ServiceCreatedPayload {
  title: string;
  price: string;
  durationMinutes: number;
  currency: string;
  categoryName?: string;
  imageName?: string;
  /** Up to how many people at once; absent for one. */
  maxPartySize?: number;
}
