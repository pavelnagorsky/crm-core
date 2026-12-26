import { BookingClientNoticeType } from '@prisma/client';
import { ClientNoticeChannel } from '../../client-notifications/enums/client-notice-channel.enum.js';
import { clientNoticeText } from './client-notice-text.js';

const NOW = new Date('2026-12-22T12:00:00Z');
const text = (
  sendAt: string,
  channel: ClientNoticeChannel | null = ClientNoticeChannel.SMS,
  email = false,
) =>
  clientNoticeText(
    {
      type: BookingClientNoticeType.CREATED,
      sendAt: new Date(sendAt),
      channel,
      email,
    },
    'Europe/Minsk',
    NOW,
  );

it('names the time only of a notice that waits: a card is pressed minutes after it was made', () => {
  expect(text('2026-12-22T12:02:00Z')).toContain('о записи через пару минут:');
  expect(text('2026-12-23T06:00:00Z')).toContain('о записи 23 декабря, 09:00:');
  expect(clientNoticeText(null, 'Europe/Minsk', NOW)).toBe(
    'Клиенту уведомление не уйдёт.',
  );
});

it('names the way the notice goes', () => {
  const soon = '2026-12-22T12:02:00Z';
  expect(text(soon, ClientNoticeChannel.TELEGRAM)).toMatch(
    /: в Telegram-боте салона\.$/,
  );
  expect(text(soon, ClientNoticeChannel.SMS)).toMatch(/: по SMS\.$/);
  expect(text(soon, null, true)).toMatch(/: письмом\.$/);
  expect(text(soon, null)).toBe('Клиенту уведомление не уйдёт.');
});
