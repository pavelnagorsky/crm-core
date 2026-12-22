import { BookingClientNoticeType } from '@prisma/client';
import { PendingNotice } from '../../client-notifications/interfaces/pending-notice.interface.js';
import { dateTimeText } from './date-text.js';

const NOTICE_WORDS: Readonly<Record<BookingClientNoticeType, string>> = {
  [BookingClientNoticeType.CREATED]: 'о записи',
  [BookingClientNoticeType.WAITLIST_ENROLLED]: 'о записи',
  [BookingClientNoticeType.RESCHEDULED]: 'о переносе',
  [BookingClientNoticeType.CANCELLED]: 'об отмене',
  [BookingClientNoticeType.STAFF_CHANGED]: 'о смене сотрудника',
};

/**
 * Whether the client hears of a change, as the cabinet tells it after the same change: «Клиент получит уведомление о
 * переносе 22 декабря, 15:02.» The channels are those switched on in the location.
 */
export function clientNoticeText(
  notice: PendingNotice | null,
  timezone: string,
  now: Date,
): string {
  if (!notice) return 'Клиенту уведомление не уйдёт.';
  return `Клиент получит уведомление ${NOTICE_WORDS[notice.type]} ${dateTimeText(notice.sendAt, timezone, now)}: письмо или SMS, как настроено в филиале.`;
}
