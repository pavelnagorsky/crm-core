import { ShownPhone } from '../../clients/finder/interfaces/shown-phone.interface.js';

/** What the typed text found. */
export interface TeamBotFound {
  clients: {
    id: string;
    name: string;
    phone: ShownPhone;
    /** «2026-11-12» in the time of the first location of the person; null: no visits. */
    lastVisit: string | null;
  }[];
  /** With those not shown. */
  totalClients: number;
  staff: { id: string; name: string; locationId: string }[];
}
