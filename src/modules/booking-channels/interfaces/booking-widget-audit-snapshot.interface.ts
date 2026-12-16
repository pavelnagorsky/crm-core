import { BookingWidget } from '@prisma/client';

/** A widget as the audit sees it: its columns and the names of its locations. */
export interface BookingWidgetAuditSnapshot {
  widget: BookingWidget;
  locationNames: string | null;
}
