import { testDb } from '../../../shared/database/transactions/testing/test-database.js';
import { AuditActorRole } from '../../audit/enums/audit-actor-role.enum.js';
import { RecordingPublisher } from '../../domain-events/testing/recording-publisher.js';
import {
  BookingClientLate,
  BookingLateAnswered,
} from '../events/booking-lateness.events.js';
import { BookingLatenessService } from './booking-lateness.service.js';

const NOW = new Date('2026-12-30T09:00:00Z');
const START = new Date('2026-12-30T10:00:00Z');

function setup(
  told: object | null = null,
  answered: object[] = [],
  isExpected = true,
) {
  const bookingLateness = {
    findUnique: vi.fn(async () => told),
    upsert: vi.fn(),
    updateManyAndReturn: vi.fn(async () => answered),
  };
  const db = {
    bookingLateness,
    $executeRaw: vi.fn(),
    $queryRaw: vi.fn(),
    $transaction: (act: (tx: object) => unknown) => act(db),
  };
  const events = new RecordingPublisher();
  const service = new BookingLatenessService(testDb(db), events.publisher, {
    holdExpected: vi.fn(async () => isExpected),
  } as never);
  return { service, events, bookingLateness };
}

const booking = { id: 'b1', locationId: 'loc', startAt: START };
const client = { name: 'Анна', role: AuditActorRole.CLIENT };
const olga = { id: 'olga', name: 'Ольга', role: AuditActorRole.STAFF };
const tell = (service: BookingLatenessService, minutes: number) =>
  service.tell(booking, { minutes, chatId: 'chat' }, client, NOW);

describe('BookingLatenessService', () => {
  it('tells the salon once about the same minutes', async () => {
    const first = setup();
    await tell(first.service, 20);
    first.events.expectPublished(BookingClientLate, {
      bookingId: 'b1',
      minutes: 20,
      startAt: START.toISOString(),
    });
    const again = setup({ minutes: 20, startAt: START });
    await tell(again.service, 20);
    expect(again.bookingLateness.upsert).not.toHaveBeenCalled();
    expect(again.events.published).toEqual([]);
  });

  it.each([
    ['other minutes', { minutes: 10, startAt: START, timesTold: 1 }],
    ['the visit moved since', { minutes: 20, startAt: NOW }],
  ])('asks again: %s', async (_, told) => {
    const { service, events, bookingLateness } = setup(told);
    await tell(service, 20);
    expect(bookingLateness.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        update: expect.objectContaining({ answeredAt: null }),
      }),
    );
    expect(events.published).toHaveLength(1);
  });

  it('does not disturb the salon without end', async () => {
    const { service, events } = setup({
      minutes: 10,
      startAt: START,
      timesTold: 3,
    });
    await expect(tell(service, 20)).resolves.toBe('TOO_OFTEN');
    expect(events.published).toEqual([]);
    // Another start is another visit for the team.
    const moved = setup({ minutes: 10, startAt: NOW, timesTold: 3 });
    await expect(tell(moved.service, 20)).resolves.toBe('TOLD');
  });

  it('says nothing about a visit moved or closed at the same moment', async () => {
    const { service, events } = setup(null, [{ minutes: 20 }], false);
    await expect(tell(service, 20)).resolves.toBe('NOT_EXPECTED');
    await expect(service.answer(booking, 20, olga, NOW)).resolves.toBe(false);
    expect(events.published).toEqual([]);
  });

  it('is answered by the first press only, for the start the client meant', async () => {
    const first = setup(null, [{ chatId: 'chat', minutes: 20 }]);
    await expect(first.service.answer(booking, 20, olga, NOW)).resolves.toBe(
      true,
    );
    first.events.expectPublished(BookingLateAnswered, {
      bookingId: 'b1',
      chatId: 'chat',
      minutes: 20,
    });
    expect(first.bookingLateness.updateManyAndReturn).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          bookingId: 'b1',
          startAt: START,
          // Not the minutes the client has said since the card was drawn.
          minutes: 20,
          answeredAt: null,
        },
      }),
    );
    const second = setup();
    await expect(second.service.answer(booking, 20, olga, NOW)).resolves.toBe(
      false,
    );
    expect(second.events.published).toEqual([]);
  });
});
