import {
  CalendarBlockCreated,
  CalendarBlockDeleted,
} from '../../calendar/events/calendar-block.events.js';
import { StaffNotificationViewer } from '../interfaces/staff-notification-viewer.interface.js';
import { staffNotificationText } from '../texts/staff-notification.text.js';
import { timeClosed } from './time-closed.definition.js';

const event = (type: string, staffId: string | null = 'olga') =>
  ({
    type,
    locationId: 'loc',
    actor: { id: 'olga-user' },
    data: {
      eventId: 'block',
      staffId,
      occurrenceDate: null,
      startAt: '2026-12-05T11:00:00.000Z',
      endAt: '2026-12-05T15:00:00.000Z',
      repeating: false,
    },
  }) as never;

const reader = {
  ownTime: vi.fn(async (): Promise<object | null> => ({
    staffName: 'Ольга',
    timezone: 'Europe/Minsk',
  })),
  visitsInside: vi.fn(async () => 2),
};

async function seen(message: never) {
  const composed = await timeClosed.compose(message, reader as never);
  return composed?.content({
    userId: 'maria',
    whole: true,
  } as StaffNotificationViewer);
}

const text = async (type: string) =>
  staffNotificationText((await seen(event(type)))!.data, {
    timezone: 'Europe/Minsk',
    now: new Date('2026-12-01T09:00:00Z'),
    place: null,
  } as never);

describe('timeClosed', () => {
  beforeEach(() => vi.clearAllMocks());

  it('a master closed their own time: the day, the hours and the visits inside', async () => {
    await expect(text(CalendarBlockCreated.type)).resolves.toMatchObject({
      title: 'Время закрыто',
      lines: ['Ольга · 5 декабря, 14:00-18:00', 'В это время 2 записи'],
    });
    await expect(seen(event(CalendarBlockCreated.type))).resolves.toMatchObject(
      { link: { day: '2026-12-05' } },
    );
  });

  it('opened again: no visits are counted', async () => {
    await expect(text(CalendarBlockDeleted.type)).resolves.toMatchObject({
      title: 'Время открыто',
      lines: ['Ольга · 5 декабря, 14:00-18:00'],
    });
    expect(reader.visitsInside).not.toHaveBeenCalled();
  });

  it('nothing for a block of the whole location or of another person', async () => {
    expect(timeClosed.applies(event(CalendarBlockCreated.type, null))).toBe(
      false,
    );
    reader.ownTime.mockResolvedValueOnce(null);
    await expect(
      seen(event(CalendarBlockCreated.type)),
    ).resolves.toBeUndefined();
  });

  it('goes to those who manage the closed time, not to the author', () => {
    expect(timeClosed.reach.byAccess!({ manageBlocks: true } as never)).toBe(
      true,
    );
    expect(timeClosed.reach.byAccess!({ manageBlocks: false } as never)).toBe(
      false,
    );
    expect(timeClosed.notifyActor).toBe(false);
  });
});
