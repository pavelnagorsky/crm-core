import { SMS_RENDERED_MAX_LENGTH } from '../constants/sms-text.constants.js';
import { BonusSmsDraft } from '../interfaces/bonus-sms-draft.interface.js';
import { NewSmsMessage } from '../interfaces/new-sms-message.interface.js';
import { renderSmsText } from './sms-text.rules.js';

/**
 * The SMS about bonuses or a level, rendered with the values of the moment. A location without a
 * booking page gives an empty link: the text loses the colon or the dot that led to it.
 */
export function composeBonusSms(draft: BonusSmsDraft): NewSmsMessage {
  const { input } = draft;
  const rendered = renderSmsText(draft.template, {
    salon: draft.salon,
    ...input.values,
  }).trim();
  const text = (
    input.values.link === '' ? rendered.replace(/[:.\s]+$/, '') : rendered
  ).slice(0, SMS_RENDERED_MAX_LENGTH);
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
