/** A guest booking as an event of a calendar file. */
export interface BookingCalendarEvent {
  bookingId: string;
  startAt: Date;
  endAt: Date;
  /** Bumps on every change, so a calendar updates the imported event. */
  updatedAt: Date;
  cancelled: boolean;
  salon: string;
  services: readonly string[];
  address: string | null;
  phone: string | null;
  url: string;
}
