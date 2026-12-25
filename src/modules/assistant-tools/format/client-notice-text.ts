import { BookingClientNoticeType } from '@prisma/client';
import { addMinutes } from 'date-fns';
import { PendingNotice } from '../../client-notifications/interfaces/pending-notice.interface.js';
import { dateTimeText } from '../../../shared/time/date-text.js';

const NOTICE_WORDS: Readonly<Record<BookingClientNoticeType, string>> = {
  [BookingClientNoticeType.CREATED]: 'о записи',
  [BookingClientNoticeType.WAITLIST_ENROLLED]: 'о записи',
  [BookingClientNoticeType.RESCHEDULED]: 'о переносе',
  [BookingClientNoticeType.CANCELLED]: 'об отмене',
  [BookingClientNoticeType.STAFF_CHANGED]: 'о смене сотрудника',
};

/** A usual one goes two minutes after the change; a later one waits for the morning, so its time is named. */
const SOON_MINUTES = 5;

/**
 * Whether the client hears of a change, as the cabinet tells it after the same change: «Клиент получит уведомление о
 * переносе через пару минут.» The channels are those switched on in the location.
 */
export function clientNoticeText(
  notice: PendingNotice | null,
  timezone: string,
  now: Date,
): string {
  if (!notice) return 'Клиенту уведомление не уйдёт.';
  const when =
    notice.sendAt < addMinutes(now, SOON_MINUTES)
      ? 'через пару минут'
      : dateTimeText(notice.sendAt, timezone, now);
  return `Клиент получит уведомление ${NOTICE_WORDS[notice.type]} ${when}: письмо или SMS, как настроено в филиале.`;
}
