import { SmsMessageKind, SmsProviderKind } from '@prisma/client';
import { SMS_RENDERED_MAX_LENGTH } from '../constants/sms-text.constants.js';
import { NewSmsMessage } from '../interfaces/new-sms-message.interface.js';
import { SeriesNoticeClient } from '../interfaces/series-notice-client.interface.js';
import { SeriesNotice } from '../interfaces/series-notice.interface.js';
import { seriesDaysShort, seriesTermShort } from './series-schedule.rules.js';
import { smsClientName } from './sms-compose.rules.js';
import {
  renderSmsText,
  smsDateTime,
  smsReason,
  smsServiceName,
  tidySmsText,
} from './sms-text.rules.js';

/** The kinds about sessions that will not take place for the client: no last day to name. */
const WITHOUT_TERM: readonly SmsMessageKind[] = [
  SmsMessageKind.SERIES_ENDED,
  SmsMessageKind.SERIES_LEFT,
];

/**
 * The SMS about a series. A location without a booking page gives an empty link: the words that
 * lead to it go too.
 */
export function composeSeriesSms(draft: {
  notice: SeriesNotice;
  client: SeriesNoticeClient;
  phone: string;
  template: string;
  salon: string;
  timezone: string;
  link: string;
  provider: SmsProviderKind;
  sender: string | null;
  sendAt: Date;
}): NewSmsMessage {
  const { notice, client } = draft;
  const from = smsDateTime(notice.fromStartAt, draft.timezone).date;
  const template = draft.link
    ? draft.template
    : draft.template.replace(/[^.!?}]*\{link\}/g, '');
  const rendered = renderSmsText(template, {
    salon: draft.salon,
    service: smsServiceName(notice.serviceTitle),
    days: seriesDaysShort(notice.weekdays),
    time: notice.time,
    date: WITHOUT_TERM.includes(notice.kind)
      ? from
      : seriesTermShort(from, notice.endsOn),
    staff: notice.staffName.trim(),
    reason: smsReason(notice.reason),
    link: draft.link,
  });
  return {
    locationId: notice.locationId,
    bookingId: null,
    clientId: client.id,
    phone: draft.phone,
    clientName: smsClientName(client.firstName, client.lastName),
    kind: notice.kind,
    reminderKey: null,
    text: tidySmsText(rendered).slice(0, SMS_RENDERED_MAX_LENGTH),
    provider: draft.provider,
    sender: draft.sender,
    sendAt: draft.sendAt,
  };
}
