import { AiNoticeKind, StaffNotificationKind } from '@prisma/client';
import { StaffNotificationTextContext } from '../interfaces/staff-notification-text-context.interface.js';
import { aiNoticeText } from './ai-notice.text.js';

const context = {
  timezone: 'Europe/Minsk',
  now: new Date('2026-12-24T09:00:00Z'),
  place: 'Локон',
} as StaffNotificationTextContext;

function text(notice: AiNoticeKind, used: number, renewsOn: string | null) {
  const { title, lines } = aiNoticeText(
    {
      kind: StaffNotificationKind.AI_NOTICE,
      notice,
      requests: { used, limit: 1_000, renewsOn },
    },
    context,
  );
  return [title, ...lines].map((line) => line.replace(/\s/g, ' '));
}

describe('aiNoticeText', () => {
  it('how many requests are used and when they are renewed', () => {
    expect(text(AiNoticeKind.REQUESTS_LOW, 800, '2027-01-01')).toEqual([
      'Запросы к ИИ заканчиваются',
      'Использовано 800 из 1 000',
      'Запросы обновятся 1 января 2027',
      'Нужно больше - напишите нам',
    ]);
    expect(text(AiNoticeKind.REQUESTS_OVER, 1_000, '2027-01-01')).toEqual([
      'Запросы к ИИ закончились',
      'Запросы обновятся 1 января 2027',
      'Нужно больше - напишите нам',
      'Остальное в боте работает',
    ]);
  });

  it('a trial gets more with the plan', () => {
    expect(text(AiNoticeKind.REQUESTS_OVER, 1_000, null)).toEqual([
      'Пробные запросы к ИИ закончились',
      'После оплаты тарифа запросов станет больше',
      'Остальное в боте работает',
    ]);
  });
});
