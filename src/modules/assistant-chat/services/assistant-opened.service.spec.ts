import { AssistantOpenedService } from './assistant-opened.service.js';

const NOW = new Date('2026-12-24T10:00:00Z');
const opened = {
  at: new Date('2026-12-24T09:57:00Z'),
  brandId: 'b',
  locationId: 'l',
  bookingId: null as string | null,
  clientId: null as string | null,
  day: null as string | null,
};

const line = (
  last: object | null,
  record: string | null = 'Анна [id]',
  answeredAt: Date | null = null,
) =>
  new AssistantOpenedService(
    { lastOpened: () => Promise.resolve(last) } as never,
    {
      booking: () => Promise.resolve(record),
      client: () => Promise.resolve(record),
    } as never,
  ).line('b', { user: { sub: 'u' }, now: NOW } as never, answeredAt);

describe('AssistantOpenedService', () => {
  it.each([
    [{ bookingId: 'x' }, 'запись Анна [id] [location_id=l]'],
    [{ clientId: 'c' }, 'клиент Анна [id]'],
    [{ day: '2026-12-25' }, 'день 2026-12-25 [location_id=l]'],
  ])('%j', async (patch, words) => {
    expect(await line({ ...opened, ...patch })).toBe(
      `Последнее, что человек открыл здесь кнопкой, 3 мин назад: ${words}`,
    );
  });

  it('tells whether it was opened after the last answer', async () => {
    const day = { ...opened, day: '2026-12-25' };
    const [before, after] = ['09:50', '09:58'].map(
      (time) => new Date(`2026-12-24T${time}:00Z`),
    );
    expect(await line(day, null, before)).toContain('после твоего ответа');
    expect(await line(day, null, after)).not.toContain('после твоего ответа');
  });

  it('says nothing of another business and of what is gone', async () => {
    expect(await line(null)).toBeNull();
    expect(await line({ ...opened, brandId: 'x', day: 'd' })).toBeNull();
    expect(await line({ ...opened, bookingId: 'x' }, null)).toBeNull();
    expect(await line({ ...opened, clientId: 'x' }, null)).toBeNull();
  });
});
