import { StaffKind } from '@prisma/client';
import { ServiceDuration } from '../../interfaces/service-duration.interface.js';

export interface StarterServiceInput extends ServiceDuration {
  categoryId: string;
  title: string;
  /** For an hourly service the price of an hour. */
  price: string;
  performerKind: StaffKind;
  peopleMax: number | null;
  peopleIncluded: number | null;
  /** Price of a guest above peopleIncluded (an hour for a hourly service). */
  extraPersonPrice: string | null;
  sortOrder: number;
}
