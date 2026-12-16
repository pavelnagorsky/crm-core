import { BookingPage } from '@prisma/client';

/** A page as the audit sees it: its columns and the names of its locations. */
export interface BookingPageAuditSnapshot {
  page: BookingPage;
  locationNames: string | null;
}
