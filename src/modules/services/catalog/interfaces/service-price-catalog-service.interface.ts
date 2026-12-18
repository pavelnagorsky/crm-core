import { Prisma, ServiceStatus } from '@prisma/client';
import { ServiceDuration } from '../../interfaces/service-duration.interface.js';

/** A service of the price catalog, in any status. */
export interface ServicePriceCatalogService extends ServiceDuration {
  id: string;
  title: string;
  description: string | null;
  price: Prisma.Decimal;
  categoryId: string | null;
  sortOrder: number;
  status: ServiceStatus;
}
