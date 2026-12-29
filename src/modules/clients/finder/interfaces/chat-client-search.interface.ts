import { Location } from '@prisma/client';
import { ShownPhone } from './shown-phone.interface.js';

/** What a text typed in the chat found among clients. */
export interface ChatClientSearch {
  clients: {
    id: string;
    name: string;
    phone: ShownPhone;
    /** «2026-11-12» in the time of the first location of the person; null: no visits. */
    lastVisit: string | null;
  }[];
  /** With those not shown. */
  totalClients: number;
  /** Where the person works. */
  locations: Location[];
}
