export interface CalendarSlotItem {
  serviceId: string;
  /** Stage of the line (docs/booking-stages-api.md). */
  stage: number;
  durationMinutes: number;
}
