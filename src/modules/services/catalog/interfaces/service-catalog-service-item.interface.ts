import { StaffKind } from '@prisma/client';
import { ServiceDuration } from '../../interfaces/service-duration.interface.js';
import { ServiceCatalogKind } from '../../enums/service-catalog-kind.enum.js';
import { ServiceCatalogEntry } from './service-catalog-entry.interface.js';

export interface ServiceCatalogServiceItem
  extends ServiceCatalogEntry, ServiceDuration {
  kind: ServiceCatalogKind.SERVICE;
  bufferMinutes: number;
  hasNoStaff: boolean;
  repeatIntervalDays: number | null;
  maxPartySize: number | null;
  performerKind: StaffKind;
}
