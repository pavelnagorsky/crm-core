/** A booking as the coalescing compares it. */
export interface StaffNoticeState {
  /** Not cancelled and not deleted. */
  live: boolean;
  startAt: Date;
  endAt: Date;
  staffUserIds: string[];
  serviceIds: string[];
}
