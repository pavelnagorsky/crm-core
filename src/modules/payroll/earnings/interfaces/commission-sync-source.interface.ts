import { CommissionSourceLine } from './commission-source-line.interface.js';

/**
 * The lines of one source, a visit or an order, to sync. `scope` finds the rows the source wrote
 * before: a line that is no longer among `lines` goes to 0.
 */
export interface CommissionSyncSource {
  locationId: string;
  currency: string;
  timezone: string;
  scope: { bookingId: string } | { orderId: string };
  lines: CommissionSourceLine[];
}
