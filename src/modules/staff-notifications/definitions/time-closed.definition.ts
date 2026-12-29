import { StaffNotificationKind, StaffNotificationTopic } from '@prisma/client';
import {
  CalendarBlockCreated,
  CalendarBlockDeleted,
} from '../../calendar/events/calendar-block.events.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { staffTimeClosedEmail } from '../emails/staff-time-closed.email.js';
import { StaffNotificationLinkType } from '../enums/staff-notification-link-type.enum.js';
import { defineStaffNotification } from './define-staff-notification.js';

/**
 * A master closed or opened their own time: the author acts on their own staff card. Those who manage the closed time
 * of the location hear of it, never the author.
 */
export const timeClosed = defineStaffNotification({
  name: 'time-closed',
  on: [CalendarBlockCreated, CalendarBlockDeleted],
  when: (event) => !!event.actor.id && event.data.staffId !== null,
  kind: StaffNotificationKind.TIME_CLOSED,
  topic: StaffNotificationTopic.TIME_CLOSED,
  source: async (event, reader) => {
    const { locationId } = event;
    const { staffId, startAt, endAt } = event.data;
    if (!locationId || !staffId) return null;
    const own = await reader.ownTime(locationId, staffId, event.actor.id!);
    if (!own) return null;
    const closed = event.type === CalendarBlockCreated.type;
    return {
      locationId,
      bookingId: null,
      reviewId: null,
      ...own,
      closed,
      bookingCount: closed
        ? await reader.visitsInside(
            locationId,
            staffId,
            new Date(startAt),
            new Date(endAt),
          )
        : 0,
    };
  },
  audience: { byAccess: (access) => access.manageBlocks },
  data: ({ staffName, closed, bookingCount }, { data }) => ({
    kind: StaffNotificationKind.TIME_CLOSED,
    closed,
    staffName,
    startAt: data.startAt,
    endAt: data.endAt,
    repeating: data.repeating,
    bookingCount,
  }),
  link: ({ locationId, timezone }, { data }) => ({
    type: StaffNotificationLinkType.CALENDAR_DAY,
    locationId,
    day: TimeUtils.zonedDateStr(new Date(data.startAt), timezone),
  }),
  email: staffTimeClosedEmail,
});
