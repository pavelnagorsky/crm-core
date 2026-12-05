import { BookingStatus } from '@prisma/client';
import { AbonementSyncItem } from './abonement-sync-item.interface.js';
import { AbonementSyncLine } from './abonement-sync-line.interface.js';

/** A booking with its items on abonements and the VISIT lines of its items, for the visit sync. */
export interface AbonementBookingState {
  id: string;
  brandId: string;
  locationId: string;
  status: BookingStatus;
  deleted: boolean;
  items: AbonementSyncItem[];
  lines: (AbonementSyncLine & { counterId: string | null })[];
  /** Every abonement the items are on or the lines were written to. */
  accountIds: string[];
}
