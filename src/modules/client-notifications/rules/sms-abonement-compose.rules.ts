import { SmsMessageKind } from '@prisma/client';
import { SMS_RENDERED_MAX_LENGTH } from '../constants/sms-text.constants.js';
import { AbonementSmsDraft } from '../interfaces/abonement-sms-draft.interface.js';
import { NewSmsMessage } from '../interfaces/new-sms-message.interface.js';
import { renderSmsText } from './sms-text.rules.js';

/**
 * The SMS about an abonement, rendered with the values of the moment. A location without a
 * booking page gives an empty link: the text loses the colon that led to it.
 */
export function composeAbonementSms(draft: AbonementSmsDraft): NewSmsMessage {
  const { input, values } = draft;
  const rendered = renderSmsText(draft.template, {
    salon: draft.salon,
    name: values.name,
    visits: values.visits,
    validUntil: values.validUntil,
    link: values.link,
  }).trim();
  const text = (
    values.link ? rendered : rendered.replace(/[:\s]+$/, '')
  ).slice(0, SMS_RENDERED_MAX_LENGTH);
  return {
    locationId: input.locationId,
    bookingId: null,
    accountId: input.accountId,
    phone: input.phone,
    clientName: input.clientName,
    kind: SmsMessageKind.ABONEMENT_EXPIRING,
    reminderKey: null,
    text,
    provider: draft.provider,
    sender: draft.sender,
    sendAt: draft.sendAt,
  };
}
