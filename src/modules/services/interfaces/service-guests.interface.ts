import { StaffKind } from '@prisma/client';

/** The guest fields of a service (docs/resources-rental-tech.md, sections 2 and 6). */
export interface ServiceGuests {
  performerKind: StaffKind;
  /** Resource only: guests on one resource; null - one guest. */
  peopleMax: number | null;
  /** Guests the price covers; null - all up to peopleMax. */
  peopleIncluded: number | null;
  /** Price of a guest above peopleIncluded; a plain number so the rule stays pure. */
  extraPersonPrice: number | null;
  maxPartySize: number | null;
}
