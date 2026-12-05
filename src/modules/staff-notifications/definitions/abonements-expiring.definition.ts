import { StaffNotificationKind, StaffNotificationTopic } from '@prisma/client';
import { AbonementsExpiring } from '../../loyalty-abonements/events/abonement.events.js';
import { staffAbonementsExpiringEmail } from '../emails/staff-abonements-expiring.email.js';
import { StaffNotificationLinkType } from '../enums/staff-notification-link-type.enum.js';
import { defineStaffNotification } from './define-staff-notification.js';
import { locationSource } from './staff-notification-sources.js';

/**
 * Abonements sold by the location expire in 14 days, when their clients are reminded: who sees
 * the loyalty of the location. Same topic as the certificates.
 */
export const abonementsExpiring = defineStaffNotification({
  name: 'abonements-expiring',
  on: [AbonementsExpiring],
  when: (event) => event.data.count > 0,
  kind: StaffNotificationKind.ABONEMENTS_EXPIRING,
  topic: StaffNotificationTopic.CERTIFICATES,
  source: (event) => locationSource(event.locationId),
  audience: { byAccess: (access) => access.loyalty },
  data: (_source, event) => ({
    kind: StaffNotificationKind.ABONEMENTS_EXPIRING,
    count: event.data.count,
    visits: event.data.visits,
    until: event.data.until,
  }),
  link: ({ locationId }) => ({
    type: StaffNotificationLinkType.ABONEMENTS_EXPIRING,
    locationId,
  }),
  email: staffAbonementsExpiringEmail,
});
