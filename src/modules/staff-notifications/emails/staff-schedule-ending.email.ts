import { StaffNotificationKind } from '@prisma/client';
import { StaffScheduleEndingNotification } from '../../notifications/messages/staff-schedule-ending.notification.js';
import { STAFF_SCHEDULE_EMAIL_NAMES } from '../constants/staff-notification-summary.constants.js';
import { StaffNotificationLinkType } from '../enums/staff-notification-link-type.enum.js';
import { StaffNotificationEmail } from '../interfaces/staff-notification-email.type.js';
import {
  crmUrl,
  namesLine,
  shortDayLabel,
} from '../rules/staff-notification-email.rules.js';

/**
 * «Заканчивается график»: the masters with their last shift; the button opens the «График» tab of
 * one master or the staff list.
 */
export const staffScheduleEndingEmail: StaffNotificationEmail = (context) => {
  const { data, link } = context;
  if (
    data.kind !== StaffNotificationKind.SCHEDULE_ENDING ||
    link.type !== StaffNotificationLinkType.STAFF_SCHEDULE ||
    !data.staff.length
  )
    return null;
  const staffPath = `/app/locations/${context.locationId}/staff`;
  return new StaffScheduleEndingNotification({
    recipientEmail: context.recipientEmail,
    recipientFirstName: context.recipientFirstName,
    locationId: context.locationId,
    locationName: context.locationName,
    variant: data.own ? 'OWN' : data.staff.length > 1 ? 'MANY' : 'ONE',
    ...namesLine(
      data.staff.map((line) => line.name),
      STAFF_SCHEDULE_EMAIL_NAMES,
    ),
    dayLabel: shortDayLabel(data.staff[0].lastShiftDay),
    staff: data.staff.map((line) => ({
      name: line.name,
      dayLabel: shortDayLabel(line.lastShiftDay),
    })),
    scheduleUrl: crmUrl(
      link.staffId ? `${staffPath}/${link.staffId}?tab=shifts` : staffPath,
      context.frontendDomain,
    ),
  });
};
