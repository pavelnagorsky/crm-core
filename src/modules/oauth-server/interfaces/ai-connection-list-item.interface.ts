import { AiConnection } from '@prisma/client';

/** A connection of a list with the names it shows. */
export interface AiConnectionListItem {
  connection: AiConnection;
  user: { id: string; name: string; email: string | null };
  locations: { id: string; name: string }[];
  /** Covers every active location of the brand: «Все филиалы». */
  allLocations: boolean;
  /** PLATFORM: when the nightly cleanup stops it, the earlier of 30 idle days and its end of life. */
  disconnectsAt: Date | null;
}
