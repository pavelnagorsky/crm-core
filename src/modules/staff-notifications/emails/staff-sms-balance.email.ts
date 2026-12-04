import { StaffNotificationKind } from '@prisma/client';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { StaffSmsBalanceNotification } from '../../notifications/messages/staff-sms-balance.notification.js';
import { STAFF_SMS_BALANCE_CURRENCY } from '../constants/staff-notification-summary.constants.js';
import { StaffNotificationEmail } from '../interfaces/staff-notification-email.type.js';
import { crmUrl } from '../rules/staff-notification-email.rules.js';

/** «SMS хватит примерно на 5 дней»: what is left and the way to the SMS settings. */
export const staffSmsBalanceEmail: StaffNotificationEmail = (context) => {
  const { data } = context;
  if (data.kind !== StaffNotificationKind.SMS_BALANCE_LOW) return null;
  const balance =
    data.smsLeft !== null
      ? `${data.smsLeft} SMS`
      : data.moneyLeft !== null
        ? MoneyUtils.formatCurrency(data.moneyLeft, STAFF_SMS_BALANCE_CURRENCY)
        : null;
  return new StaffSmsBalanceNotification({
    recipientEmail: context.recipientEmail,
    recipientFirstName: context.recipientFirstName,
    locationId: context.locationId,
    locationName: context.locationName,
    variant: data.daysLeft >= 1 ? 'DAYS' : 'SOON',
    daysLeft: data.daysLeft,
    balance,
    settingsUrl: crmUrl(
      `/app/locations/${context.locationId}/notifications`,
      context.frontendDomain,
    ),
  });
};
