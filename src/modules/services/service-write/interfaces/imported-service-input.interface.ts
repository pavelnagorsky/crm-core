import { ServiceDuration } from '../../interfaces/service-duration.interface.js';

/** A service created from a price file. */
export interface ImportedServiceInput extends ServiceDuration {
  title: string;
  description: string | null;
  /** For a RANGE service the price of an hour. */
  price: string;
  /** An existing or new category by name; null means no category. */
  categoryName: string | null;
}
