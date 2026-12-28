import { BookingClientNoticeType } from '@prisma/client';
import { addMinutes } from 'date-fns';
import { ClientNoticeChannel } from '../../client-notifications/enums/client-notice-channel.enum.js';
import { PendingNotice } from '../../client-notifications/interfaces/pending-notice.interface.js';
import { dateTimeText } from '../../../shared/time/date-text.js';

const NOTICE_WORDS: Readonly<Record<BookingClientNoticeType, string>> = {
  [BookingClientNoticeType.CREATED]: 'о записи',
  [BookingClientNoticeType.WAITLIST_ENROLLED]: 'о записи',
  [BookingClientNoticeType.RESCHEDULED]: 'о переносе',
  [BookingClientNoticeType.CANCELLED]: 'об отмене',
  [BookingClientNoticeType.STAFF_CHANGED]: 'о смене сотрудника',
};

export const NO_NOTICE = 'Клиенту уведомление не уйдёт.';

/** A usual one goes two minutes after the change; a later one waits for the morning, so its time is named. */
const SOON_MINUTES = 5;

/** The bot or SMS carries a change; the email is named only when neither does. */
export function channelText(channel: ClientNoticeChannel | null): string {
  switch (channel) {
    case ClientNoticeChannel.TELEGRAM:
      return 'в Telegram-боте салона';
    case ClientNoticeChannel.SMS:
      return 'по SMS';
    case null:
      return 'письмом';
  }
}

/**
 * Whether the client hears of a change, as the cabinet tells it after the same change: «Клиент получит уведомление о
 * переносе через пару минут.»
 */
export function clientNoticeText(
  notice: PendingNotice | null,
  timezone: string,
  now: Date,
): string {
  if (!notice || (!notice.channel && !notice.email)) return NO_NOTICE;
  const when =
    notice.sendAt < addMinutes(now, SOON_MINUTES)
      ? 'через пару минут'
      : dateTimeText(notice.sendAt, timezone, now);
  return `Клиент получит уведомление ${NOTICE_WORDS[notice.type]} ${when}: ${channelText(notice.channel)}.`;
}
