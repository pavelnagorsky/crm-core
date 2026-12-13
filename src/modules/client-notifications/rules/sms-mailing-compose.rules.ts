import {
  SMS_RENDERED_MAX_LENGTH,
  SMS_SERVICE_NAME_RESERVE,
} from '../constants/sms-text.constants.js';
import { MailingSmsDraft } from '../interfaces/mailing-sms-draft.interface.js';
import { NewSmsMessage } from '../interfaces/new-sms-message.interface.js';
import { renderSmsText } from './sms-text.rules.js';

/** A service title longer than the reserve is cut to it, the last character being «…». */
export function mailingServiceName(title: string): string {
  const trimmed = title.trim();
  return trimmed.length > SMS_SERVICE_NAME_RESERVE
    ? `${trimmed.slice(0, SMS_SERVICE_NAME_RESERVE - 1).trimEnd()}…`
    : trimmed;
}

/**
 * A mailing SMS rendered with the values of the moment (docs/mailings-api.md, section 4). An empty
 * link drops the colon or the dot that led to it, as in the SMS about bonuses.
 */
export function composeMailingSms(draft: MailingSmsDraft): NewSmsMessage {
  const { input } = draft;
  const rendered = renderSmsText(input.template, {
    salon: draft.salon,
    clientName: input.values.clientName.trim(),
    service: mailingServiceName(input.values.service),
    staff: input.values.staff.trim(),
    link: draft.link,
  }).trim();
  const text = (
    draft.link === '' ? rendered.replace(/[:.\s]+$/, '') : rendered
  ).slice(0, SMS_RENDERED_MAX_LENGTH);
  return {
    locationId: input.locationId,
    bookingId: null,
    clientId: input.clientId,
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
