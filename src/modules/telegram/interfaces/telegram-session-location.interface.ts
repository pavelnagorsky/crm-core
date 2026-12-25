/** A location of the current business and what the person may do there. */
export interface TelegramSessionLocation {
  id: string;
  name: string;
  timezone: string;
  /** Calendar day in the location now. */
  today: string;
  can: {
    bookings: 'ALL' | 'OWN' | null;
    closeOwnTime: boolean;
    revenue: boolean;
    clients: boolean;
    book: boolean;
  };
  /** Absolute, without a query. */
  calendarUrl: string;
  staffId: string | null;
}
