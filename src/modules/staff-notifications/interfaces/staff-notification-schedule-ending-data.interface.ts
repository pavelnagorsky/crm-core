import { StaffNotificationKind } from '@prisma/client';
import { StaffNoticeScheduleLine } from './staff-notice-schedule-line.interface.js';

/** Masters whose last shift is 7 days ahead with nothing after it. */
export interface StaffNotificationScheduleEndingData {
  kind: typeof StaffNotificationKind.SCHEDULE_ENDING;
  /** By the day, then by name. */
  staff: StaffNoticeScheduleLine[];
  /** The row is about the reader's own schedule only. */
  own: boolean;
}
