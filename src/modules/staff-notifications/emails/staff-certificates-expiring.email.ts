import { StaffNotificationKind } from '@prisma/client';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { StaffCertificatesExpiringNotification } from '../../notifications/messages/staff-certificates-expiring.notification.js';
import { StaffNotificationEmail } from '../interfaces/staff-notification-email.type.js';
import {
  crmUrl,
  shortDayLabel,
} from '../rules/staff-notification-email.rules.js';

/** «Сертификаты истекают»: how many, the balance on them, until when; the way to the certificates. */
export const staffCertificatesExpiringEmail: StaffNotificationEmail = (
  context,
) => {
  const { data } = context;
  if (data.kind !== StaffNotificationKind.CERTIFICATES_EXPIRING) return null;
  return new StaffCertificatesExpiringNotification({
    recipientEmail: context.recipientEmail,
    recipientFirstName: context.recipientFirstName,
    locationId: context.locationId,
    locationName: context.locationName,
    variant: data.count > 1 ? 'MANY' : 'ONE',
    count: data.count,
    balance: MoneyUtils.formatCurrency(data.balance, data.currency),
    untilLabel: shortDayLabel(data.until),
    certificatesUrl: crmUrl(
      `/app/brands/${context.brandId}/loyalty?status=EXPIRING`,
      context.frontendDomain,
    ),
  });
};
