import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { StaffWeekSummaryNotification } from '../../notifications/messages/staff-week-summary.notification.js';
import { weekSummaryLocation } from '../testing/week-summary-location.js';
import { WeekSummaryService } from './week-summary.service.js';

const MINSK = 'Europe/Minsk';
/** 9:15 on Monday in Minsk. */
const MORNING = new Date('2026-12-21T06:15:00Z');

function setup() {
  const locations = [
    { id: 'center', brandId: 'studio', timezone: MINSK, name: 'Центр' },
    { id: 'north', brandId: 'studio', timezone: MINSK, name: 'Север' },
    { id: 'solo', brandId: 'solo', timezone: MINSK, name: 'Соло' },
  ];
  /** Who has the letter on and sees the analytics, by location. */
  const wanting: Record<string, string[]> = {
    center: ['owner', 'manager', 'noemail'],
    north: ['owner'],
    solo: ['solo-owner'],
  };
  const blocked = new Set<string>();
  const finished = new Set<string>();
  const sent: { to: string; data: Record<string, unknown> }[] = [];
  const read = vi.fn(async ({ id, name }: { id: string; name: string }) =>
    weekSummaryLocation({ locationId: id, name }),
  );
  const service = new WeekSummaryService(
    {
      activeTimezones: async () => [MINSK],
      listInTimezones: async () => locations,
      listByBrand: async (brandId: string) =>
        locations.filter((item) => item.brandId === brandId),
    } as never,
    { findName: async (id: string) => `Бренд ${id}` } as never,
    {
      state: async (id: string) => ({ view: { isBlocked: blocked.has(id) } }),
    } as never,
    {
      staffNotificationReaders: async (id: string) =>
        new Map([...wanting[id], 'master'].map((userId) => [userId, {}])),
    } as never,
    {
      wanting: async (userIds: string[], id: string, message: string) => {
        expect(message).toBe('weekSummary');
        return userIds.filter((userId) => wanting[id].includes(userId));
      },
    } as never,
    {
      findAccessParticipants: async (ids: string[]) =>
        ids.map((id) => ({
          id,
          email: id === 'noemail' ? null : `${id}@example.test`,
        })),
    } as never,
    { read } as never,
    {
      done: async (ids: string[]) =>
        new Set(ids.filter((id) => finished.has(id))),
      finish: async (
        id: string,
        _monday: string,
        work: (tx: object) => Promise<void>,
      ) => {
        if (finished.has(id)) return false;
        await work({});
        finished.add(id);
        return true;
      },
    } as never,
    {
      enqueue: async (letter: StaffWeekSummaryNotification) => {
        sent.push(letter.toEmail() as never);
      },
    } as never,
    { get: () => ({ domain: 'https://klendo.by' }) } as never,
  );
  return { service, sent, read, wanting, blocked, finished };
}

describe('WeekSummaryService', () => {
  it('one letter a person and a brand, about the locations they see', async () => {
    const { service, sent, read } = setup();
    await expect(service.send(MORNING)).resolves.toBe(3);
    expect(
      sent.map(({ to, data }) => [to, data.locationCount, data.locationName]),
    ).toEqual([
      ['owner@example.test', 2, null],
      ['manager@example.test', 1, 'Центр'],
      ['solo-owner@example.test', 1, null],
    ]);
    expect(sent[0].data.periodLabel).toBe('14-20 декабря');
    // Each location is read once for everyone.
    expect(read).toHaveBeenCalledTimes(3);
    expect(read).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'center' }),
      '2026-12-21',
    );
  });

  it('the next run sends and reads nothing', async () => {
    const { service, sent, read } = setup();
    await service.send(MORNING);
    await expect(
      service.send(new Date(MORNING.getTime() + 15 * 60_000)),
    ).resolves.toBe(0);
    expect(sent).toHaveLength(3);
    expect(read).toHaveBeenCalledTimes(3);
  });

  it('a location switched off is neither in the letter nor read', async () => {
    const { service, sent, read, wanting } = setup();
    wanting.north = [];
    await service.send(MORNING);
    expect(sent[0].data).toMatchObject({
      locationCount: 1,
      locationName: 'Центр',
    });
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('an empty week sends nothing and is done', async () => {
    const { service, sent, read, finished } = setup();
    read.mockImplementation(async ({ id, name }) =>
      weekSummaryLocation({
        locationId: id,
        name,
        visits: 0,
        revenue: MoneyUtils.decimal(0),
      }),
    );
    await expect(service.send(MORNING)).resolves.toBe(0);
    expect(sent).toEqual([]);
    expect(finished.size).toBe(2);
  });

  it('a brand closed for non-payment waits: paid the same day, it gets the letter', async () => {
    const { service, sent, blocked } = setup();
    blocked.add('studio');
    await expect(service.send(MORNING)).resolves.toBe(1);
    blocked.clear();
    await expect(service.send(MORNING)).resolves.toBe(2);
    expect(sent).toHaveLength(3);
  });

  it('a failed brand does not stop the others and is tried again', async () => {
    const { service, read } = setup();
    read.mockRejectedValueOnce(new Error('timeout'));
    await expect(service.send(MORNING)).resolves.toBe(1);
    await expect(service.send(MORNING)).resolves.toBe(2);
  });

  it('is silent before 9:00', async () => {
    const { service } = setup();
    await expect(
      service.send(new Date('2026-12-21T05:45:00Z')),
    ).resolves.toBe(0);
  });
});
