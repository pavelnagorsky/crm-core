/** A service or a bundle as the model knows it. */
export interface SalonService {
  /** «s3f2a», «b17c0». */
  ref: string;
  id: string;
  isBundle: boolean;
  /** Classes by a schedule. */
  isGroup: boolean;
  title: string;
  category: string | null;
  description: string | null;
  price: string;
  /** Null: the person chooses the length, or a bundle. */
  minutes: number | null;
  /** Booked by the hour. */
  hourly: { min: number; max: number; step: number } | null;
}
