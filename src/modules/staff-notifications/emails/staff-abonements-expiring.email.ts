import { StaffNotificationKind } from '@prisma/client';
import { StaffAbonementsExpiringNotification } from '../../notifications/messages/staff-abonements-expiring.notification.js';
import { StaffNotificationEmail } from '../interfaces/staff-notification-email.type.js';
import {
  crmUrl,
  shortDayLabel,
} from '../rules/staff-notification-email.rules.js';

/** «Абонементы истекают»: how many, the visits left, until when; the way to the abonements. */
export const staffAbonementsExpiringEmail: StaffNotificationEmail = (
  context,
) => {
  const { data } = context;
  if (data.kind !== StaffNotificationKind.ABONEMENTS_EXPIRING) return null;
  return new StaffAbonementsExpiringNotification({
    recipientEmail: context.recipientEmail,
    recipientFirstName: context.recipientFirstName,
    locationId: context.locationId,
    locationName: context.locationName,
    variant: data.count > 1 ? 'MANY' : 'ONE',
    count: data.count,
    visits: data.visits,
    untilLabel: shortDayLabel(data.until),
    abonementsUrl: crmUrl(
      `/app/brands/${context.brandId}/loyalty?tab=abonements&status=EXPIRING`,
      context.frontendDomain,
    ),
  });
};
