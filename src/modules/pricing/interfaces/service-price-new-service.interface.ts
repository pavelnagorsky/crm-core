import { ServiceDuration } from '../../services/interfaces/service-duration.interface.js';

/** A service the file creates; for an hourly one the price is per hour. */
export interface ServicePriceNewService extends ServiceDuration {
  row: number;
  categoryName: string | null;
  categoryWillBeCreated: boolean;
  title: string;
  price: string;
  description: string | null;
  /** Only the filled level columns. */
  levelPrices: { levelId: string; levelName: string; price: string }[];
}
