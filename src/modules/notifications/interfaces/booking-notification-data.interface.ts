export interface BookingNotificationData {
  id: string;
  locationId: string;
  clientEmail: string;
  clientFirstName: string;
  clientLastName: string;
  serviceTitle: string;
  /** «Мастер», «Тренер»: the location's word for people. */
  staffLabel: string;
  staffName: string;
  startAt: Date;
  endAt: Date;
  timezone: string;
}
