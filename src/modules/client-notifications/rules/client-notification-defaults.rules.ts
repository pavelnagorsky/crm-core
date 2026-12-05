import { ClientNotificationsRow } from '../interfaces/client-notifications-row.interface.js';

/** What a location without a saved row gets: the schema defaults. */
export function defaultClientNotifications(
  locationId: string,
): ClientNotificationsRow {
  return {
    locationId,
    emailStaffCreated: true,
    emailStaffRescheduled: true,
    emailStaffCancelled: true,
    smsSelfBooked: false,
    smsSelfRescheduled: false,
    smsRequestConfirmed: false,
    smsStaffCreated: false,
    smsStaffRescheduled: false,
    smsStaffCancelled: false,
    smsReviewRequest: false,
    textSelfBooked: null,
    textSelfRescheduled: null,
    textRequestConfirmed: null,
    textStaffCreated: null,
    textStaffRescheduled: null,
    textStaffCancelled: null,
    textReminder: null,
    textReviewRequest: null,
    smsCertificateRedeemed: false,
    smsCertificateExpiring: false,
    emailCertificateRedeemed: true,
    emailCertificateExpiring: true,
    textCertificateLink: null,
    textCertificateRedeemed: null,
    textCertificateExpiring: null,
    smsAbonementExpiring: false,
    emailAbonementExpiring: true,
    textAbonementExpiring: null,
  };
}
