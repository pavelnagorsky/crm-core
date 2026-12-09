/** Warnings of a staff card in the list, by location week. Only active staff can have them. */
export interface StaffListFlags {
  noShiftsThisWeek: boolean;
  /** Day of the last shift when the schedule ends within 7 days, else null. */
  scheduleEndsOn: string | null;
}
