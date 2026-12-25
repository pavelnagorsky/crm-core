import { BookingClientNoticeType } from '@prisma/client';
import { clientNoticeText } from './client-notice-text.js';

const NOW = new Date('2026-12-22T12:00:00Z');
const text = (sendAt: string | null) =>
  clientNoticeText(
    sendAt
      ? { type: BookingClientNoticeType.CREATED, sendAt: new Date(sendAt) }
      : null,
    'Europe/Minsk',
    NOW,
  );

it('names the time only of a notice that waits: a card is pressed minutes after it was made', () => {
  expect(text('2026-12-22T12:02:00Z')).toContain('о записи через пару минут:');
  expect(text('2026-12-23T06:00:00Z')).toContain('о записи 23 декабря, 09:00:');
  expect(text(null)).toBe('Клиенту уведомление не уйдёт.');
});
