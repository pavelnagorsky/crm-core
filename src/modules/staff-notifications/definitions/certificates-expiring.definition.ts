import { StaffNotificationKind, StaffNotificationTopic } from '@prisma/client';
import { CertificatesExpiring } from '../../loyalty-certificates/events/loyalty-certificates.events.js';
import { staffCertificatesExpiringEmail } from '../emails/staff-certificates-expiring.email.js';
import { StaffNotificationLinkType } from '../enums/staff-notification-link-type.enum.js';
import { defineStaffNotification } from './define-staff-notification.js';
import { locationSource } from './staff-notification-sources.js';

/**
 * Certificates sold by the location expire in 14 days, when their clients are reminded: who sees
 * the certificates of the location.
 */
export const certificatesExpiring = defineStaffNotification({
  name: 'certificates-expiring',
  on: [CertificatesExpiring],
  when: (event) => event.data.count > 0,
  kind: StaffNotificationKind.CERTIFICATES_EXPIRING,
  topic: StaffNotificationTopic.CERTIFICATES,
  source: (event) => locationSource(event.locationId),
  audience: { byAccess: (access) => access.loyalty },
  data: (_source, event) => ({
    kind: StaffNotificationKind.CERTIFICATES_EXPIRING,
    count: event.data.count,
    balance: event.data.balance,
    currency: event.data.currency,
    until: event.data.until,
  }),
  link: ({ locationId }) => ({
    type: StaffNotificationLinkType.CERTIFICATES_EXPIRING,
    locationId,
  }),
  email: staffCertificatesExpiringEmail,
});
