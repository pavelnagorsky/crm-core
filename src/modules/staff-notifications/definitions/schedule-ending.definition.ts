import { StaffNotificationKind, StaffNotificationTopic } from '@prisma/client';
import { StaffScheduleEnding } from '../../staff/events/staff.events.js';
import type { EndingSchedule } from '../../staff/interfaces/ending-schedule.interface.js';
import { staffScheduleEndingEmail } from '../emails/staff-schedule-ending.email.js';
import { StaffNotificationLinkType } from '../enums/staff-notification-link-type.enum.js';
import { StaffNotificationViewer } from '../interfaces/staff-notification-viewer.interface.js';
import { defineStaffNotification } from './define-staff-notification.js';
import { locationSource } from './staff-notification-sources.js';

/** Masters of the row: all for those who change the schedule, else the reader's own line. */
function linesFor(
  staff: readonly EndingSchedule[],
  viewer: StaffNotificationViewer,
): EndingSchedule[] {
  return staff
    .filter((line) => viewer.whole || line.userId === viewer.userId)
    .sort(
      (a, b) =>
        a.lastShiftDay.localeCompare(b.lastShiftDay) ||
        a.name.localeCompare(b.name, 'ru'),
    );
}

/**
 * At 10:00 of the location, masters whose last shift is 7 days ahead with nothing after it: those
 * who change the schedule hear about all of them, a master about their own schedule only.
 */
export const scheduleEnding = defineStaffNotification({
  name: 'schedule-ending',
  on: [StaffScheduleEnding],
  when: (event) => event.data.staff.length > 0,
  kind: StaffNotificationKind.SCHEDULE_ENDING,
  topic: StaffNotificationTopic.SCHEDULE_ENDING,
  source: (event) => locationSource(event.locationId),
  audience: {
    byAccess: (access) => access.staffSchedule,
    own: (_source, event) =>
      event.data.staff.flatMap((line) => line.userId ?? []),
  },
  data: (_source, event, viewer) => {
    const lines = linesFor(event.data.staff, viewer);
    if (!lines.length) return null;
    return {
      kind: StaffNotificationKind.SCHEDULE_ENDING,
      staff: lines.map(({ name, lastShiftDay }) => ({ name, lastShiftDay })),
      own: !viewer.whole,
    };
  },
  // One master: their «График» tab; several: the staff list.
  link: ({ locationId }, event, viewer) => {
    const lines = linesFor(event.data.staff, viewer);
    return {
      type: StaffNotificationLinkType.STAFF_SCHEDULE,
      locationId,
      staffId: lines.length === 1 ? lines[0].staffId : null,
    };
  },
  email: staffScheduleEndingEmail,
});
