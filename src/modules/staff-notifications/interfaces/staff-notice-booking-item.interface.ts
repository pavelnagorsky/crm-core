export interface StaffNoticeBookingItem {
  staffId: string;
  staffName: string;
  /** The account of the staff member; null when they have none. */
  staffUserId: string | null;
  serviceId: string;
  serviceTitle: string;
}
