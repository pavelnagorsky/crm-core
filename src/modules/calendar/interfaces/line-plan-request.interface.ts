import { StaffKind } from '@prisma/client';

/** What `planLines` lays out (docs/booking-party-api.md). */
export interface LinePlanRequest {
  /** The selected services in order, or the bundle items. */
  services: readonly {
    id: string;
    performerKind: StaffKind;
    maxPartySize: number | null;
    /** Guests on one resource (docs/resources-rental-tech.md, 6); null - one. */
    peopleMax: number | null;
  }[];
  /** A bundle selection: its number of people and whether its services go together. */
  bundle: { people: number | null; together: boolean } | null;
  /** People the request asks for; missing means one (a bundle: its own number). */
  partySize?: number;
  /** The cabinet: no online limits. */
  cabinet: boolean;
}
