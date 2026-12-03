import { SMS_RENDERED_MAX_LENGTH } from '../constants/sms-text.constants.js';
import { CertificateSmsDraft } from '../interfaces/certificate-sms-draft.interface.js';
import { NewSmsMessage } from '../interfaces/new-sms-message.interface.js';
import { renderSmsText } from './sms-text.rules.js';

/** The SMS about a certificate, rendered with the values of the moment. */
export function composeCertificateSms(draft: CertificateSmsDraft): NewSmsMessage {
  const { input, values } = draft;
  const text = renderSmsText(draft.template, {
    salon: draft.salon,
    amount: values.amount,
    balance: values.balance,
    validUntil: values.validUntil,
    code: values.code,
    link: values.link,
  })
    .trim()
    .slice(0, SMS_RENDERED_MAX_LENGTH);
  return {
    locationId: input.locationId,
    bookingId: null,
    accountId: input.accountId,
    phone: input.phone,
    clientName: input.clientName,
    kind: input.kind,
    reminderKey: null,
    text,
    provider: draft.provider,
    sender: draft.sender,
    sendAt: draft.sendAt,
  };
}
