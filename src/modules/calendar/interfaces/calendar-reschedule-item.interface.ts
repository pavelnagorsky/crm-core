export interface CalendarRescheduleItem {
  /** The booking item: the visit does not block its own move. */
  id: string;
  serviceId: string;
  staffId: string;
  startAt: Date;
  endAt: Date;
}
