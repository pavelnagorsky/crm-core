export interface PublicBookingPageListEntry {
  slug: string;
  /** The location of a network page address (`/b/{slug}/{locationSlug}`); null for a page itself. */
  locationSlug: string | null;
  updatedAt: Date;
}
