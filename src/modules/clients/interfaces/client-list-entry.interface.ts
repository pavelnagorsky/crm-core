import { Client, ClientActivity, ClientSpend } from '@prisma/client';
import { ClientActivitySegment } from '../enums/client-activity-segment.enum.js';

/** A client of the list with the read model behind its columns. */
export interface ClientListEntry {
  client: Client;
  /** Null until the read model has the client (a new client without bookings). */
  activity: ClientActivity | null;
  /** What the client spent in the requested currency; null without one or with nothing. */
  spend: ClientSpend | null;
  segment: ClientActivitySegment;
  /** The value of the order column, for the export walk. */
  sortKey: unknown;
}
