import { TelegramCardDraft } from '../../telegram/interfaces/telegram-card-draft.interface.js';
import { StaffDailyCardsService } from './staff-daily-cards.service.js';

const MINSK = 'Europe/Minsk';
const WARSAW = 'Europe/Warsaw';
/** 20:15 in Minsk, 18:15 in Warsaw. */
const EVENING = new Date('2026-12-04T17:15:00Z');
/** 22:00 in Minsk, 20:00 in Warsaw. */
const NIGHT = new Date('2026-12-04T19:00:00Z');

function setup(enabled = true) {
  const locations = [
    { id: 'center', brandId: 'brand', timezone: MINSK },
    { id: 'west', brandId: 'brand', timezone: MINSK },
    { id: 'warsaw', brandId: 'brand', timezone: WARSAW },
  ];
  /** What the unique key of TelegramCard keeps. */
  const kept = new Map<string, TelegramCardDraft>();
  const cards = {
    liveLinks: vi.fn(
      async (userIds: string[]) =>
        new Map(
          userIds
            .filter((userId) => userId !== 'offline')
            .map((userId) => [userId, { userId, linkId: `link-${userId}` }]),
        ),
    ),
    create: vi.fn(async (drafts: TelegramCardDraft[]) => {
      const fresh = drafts.filter((draft) => !kept.has(draft.dedupeKey!));
      for (const draft of fresh) kept.set(draft.dedupeKey!, draft);
      return fresh.length;
    }),
  };
  const schedule = {
    effectiveShifts: vi.fn(
      async (
        _locationId: string,
        _from: string,
        _to: string,
        { staffIds }: { staffIds: string[] },
      ) =>
        staffIds
          .filter((staffId) => staffId !== 's-free')
          .map((staffId) => ({ staffId })),
    ),
  };
  const reader = {
    takenCardKeys: vi.fn(
      async (keys: string[]) => new Set(keys.filter((key) => kept.has(key))),
    ),
  };
  const daily = { wanting: vi.fn(async (userIds: string[]) => userIds) };
  const activeTimezones = vi.fn(async () => [MINSK, WARSAW]);
  const service = new StaffDailyCardsService(
    {
      activeTimezones,
      listInTimezones: async (zones: string[]) =>
        locations.filter((item) => zones.includes(item.timezone)),
    } as never,
    schedule as never,
    {
      listInLocation: async () => [
        { id: 's-olga', userId: 'olga' },
        // No shift tomorrow, no Telegram, no account.
        { id: 's-free', userId: 'free' },
        { id: 's-offline', userId: 'offline' },
        { id: 's-room', userId: null },
      ],
    } as never,
    {
      staffNotificationReaders: async () => new Map([['irina', {}]]),
    } as never,
    daily as never,
    cards as never,
    { transaction: (work: (tx: object) => unknown) => work({}) } as never,
    reader as never,
    { enabled } as never,
  );
  return { service, kept, schedule, daily, activeTimezones };
}

describe('StaffDailyCardsService', () => {
  it('20:00: one card a person for the locations of a brand in one zone', async () => {
    const { service, kept, schedule } = setup();
    await expect(service.sendTomorrow(EVENING)).resolves.toBe(1);
    expect([...kept.keys()]).toEqual([
      `link-olga:tomorrow:brand:2026-12-05:${MINSK}`,
    ]);
    expect([...kept.values()][0]).toMatchObject({
      locationId: null,
      silent: false,
      payload: { day: '2026-12-05', timezone: MINSK },
      // Midnight in Minsk: after it «завтра» is another day.
      expiresAt: new Date('2026-12-04T21:00:00Z'),
    });
    expect(schedule.effectiveShifts).toHaveBeenCalledWith(
      'center',
      '2026-12-05',
      '2026-12-05',
      { staffIds: ['s-olga', 's-free'] },
    );
  });

  it('another zone gets its own card at its own 20:00', async () => {
    const { service, kept } = setup();
    await service.sendTomorrow(EVENING);
    await service.sendTomorrow(NIGHT);
    expect([...kept.keys()]).toContain(
      `link-olga:tomorrow:brand:2026-12-05:${WARSAW}`,
    );
  });

  it('the next runs of the hour skip who has the card before the shifts and the access are read', async () => {
    const { service, schedule, daily } = setup();
    await service.sendTomorrow(EVENING);
    await expect(
      service.sendTomorrow(new Date(EVENING.getTime() + 15 * 60_000)),
    ).resolves.toBe(0);
    expect(schedule.effectiveShifts).toHaveBeenLastCalledWith(
      'west',
      '2026-12-05',
      '2026-12-05',
      { staffIds: ['s-free'] },
    );
    expect(daily.wanting).toHaveBeenLastCalledWith(
      [],
      'west',
      'tomorrowSchedule',
    );
    await service.sendDaySummaries(NIGHT);
    daily.wanting.mockClear();
    await expect(service.sendDaySummaries(NIGHT)).resolves.toBe(0);
    expect(daily.wanting.mock.calls.map(([userIds]) => userIds)).toEqual([
      [],
      [],
    ]);
  });

  it('nothing is read while Telegram is off', async () => {
    const { service, activeTimezones } = setup(false);
    await expect(service.sendTomorrow(EVENING)).resolves.toBe(0);
    await expect(service.sendDaySummaries(NIGHT)).resolves.toBe(0);
    expect(activeTimezones).not.toHaveBeenCalled();
  });

  it('22:00: a card for each location', async () => {
    const { service, kept } = setup();
    await expect(service.sendDaySummaries(NIGHT)).resolves.toBe(2);
    expect([...kept.keys()]).toEqual([
      'link-irina:day-summary:center:2026-12-04',
      'link-irina:day-summary:west:2026-12-04',
    ]);
    await expect(service.sendDaySummaries(EVENING)).resolves.toBe(0);
  });

  it('a failure of one location does not stop the others', async () => {
    const { service, kept, schedule } = setup();
    schedule.effectiveShifts.mockRejectedValueOnce(new Error('db'));
    await service.sendTomorrow(EVENING);
    expect(kept.size).toBe(1);
  });
});
