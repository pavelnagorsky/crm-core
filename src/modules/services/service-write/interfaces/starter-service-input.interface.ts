import { StaffKind } from '@prisma/client';
import { ServiceDuration } from '../../interfaces/service-duration.interface.js';

export interface StarterServiceInput extends ServiceDuration {
  categoryId: string;
  title: string;
  /** For an hourly service the price of an hour. */
  price: string;
  performerKind: StaffKind;
  sortOrder: number;
}
