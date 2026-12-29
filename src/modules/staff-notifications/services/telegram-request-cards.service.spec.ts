import { ForbiddenException } from '@nestjs/common';
import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';
import { TelegramCardDraft } from '../../telegram/interfaces/telegram-card-draft.interface.js';
import { cardBooking, NOW } from '../testing/card-booking.js';
import { TelegramRequestCardsService } from './telegram-request-cards.service.js';

const token = { sub: 'olga' } as TokenPayloadDto;
const DAY = '2026-12-04';

function setup() {
  const tx = {};
  const cards = {
    create: vi.fn(async (drafts: TelegramCardDraft[]) => drafts.length),
  };
  const bookings = {
    search: vi.fn(async () => ({
      items: [
        // Its time has passed: nothing to answer.
        { id: 'past', startAt: new Date('2026-12-04T09:00:00Z') },
        { id: 'b1', startAt: new Date('2026-12-04T12:00:00Z') },
        { id: 'b2', startAt: new Date('2026-12-04T13:00:00Z') },
      ],
    })),
  };
  const access = {
    createStaffId: vi.fn(async (): Promise<string | undefined> => 's-olga'),
  };
  const chat = {
    linkId: vi.fn(async () => 'link'),
  };
  const reader = {
    countRequests: vi.fn(
      async () =>
        new Map([
          ['loc', 2],
          ['busy', 70],
        ]),
    ),
    bookingList: vi.fn(async (ids: string[]) =>
      ids.map((id) => cardBooking({ id })),
    ),
  };
  const service = new TelegramRequestCardsService(
    cards as never,
    { transaction: (work: (value: object) => unknown) => work(tx) } as never,
    bookings as never,
    access as never,
    chat as never,
    { findById: async () => ({ brandId: 'brand' }) } as never,
    reader as never,
  );
  return { service, cards, bookings, access, reader, tx };
}

describe('TelegramRequestCardsService', () => {
  it('a new card for each open request the person may answer', async () => {
    const { service, cards, bookings, reader, tx } = setup();
    await expect(service.send('loc', DAY, token, NOW)).resolves.toBe(2);
    // One read for all of them.
    expect(reader.bookingList.mock.calls).toEqual([[['b1', 'b2']]]);
    expect(bookings.search).toHaveBeenCalledWith(
      'loc',
      expect.objectContaining({ startDateFrom: DAY, startDateTo: DAY }),
      's-olga',
    );
    expect(cards.create).toHaveBeenCalledWith(
      [
        expect.objectContaining({
          linkId: 'link',
          brandId: 'brand',
          bookingId: 'b1',
          // Pressed again: a new message below, not a repeat to skip.
          dedupeKey: null,
          silent: false,
          payload: expect.objectContaining({
            notificationId: null,
            onRequest: true,
          }),
        }),
        expect.objectContaining({ bookingId: 'b2' }),
      ],
      tx,
    );
  });

  it('403 without the right to answer', async () => {
    const { service, access, cards } = setup();
    access.createStaffId.mockRejectedValue(new ForbiddenException());
    await expect(service.send('loc', DAY, token, NOW)).rejects.toMatchObject({
      status: 403,
    });
    expect(cards.create).not.toHaveBeenCalled();
  });

  it('counts by locations, own ones of a master, no more than are sent', async () => {
    const { service, reader } = setup();
    await expect(service.count(['loc', 'busy'], token, NOW)).resolves.toEqual(
      new Map([
        ['loc', 2],
        ['busy', 50],
      ]),
    );
    expect(reader.countRequests).toHaveBeenCalledExactlyOnceWith(
      [
        { locationId: 'loc', staffId: 's-olga' },
        { locationId: 'busy', staffId: 's-olga' },
      ],
      NOW,
    );
  });

  it('a location without a working profile of the person does not hide the others', async () => {
    const { service, access, reader } = setup();
    access.createStaffId.mockRejectedValueOnce(new ForbiddenException());
    await service.count(['left', 'loc'], token, NOW);
    expect(reader.countRequests).toHaveBeenCalledExactlyOnceWith(
      [{ locationId: 'loc', staffId: 's-olga' }],
      NOW,
    );
  });

  it('sends those of all days ahead', async () => {
    const { service, bookings } = setup();
    await expect(service.send('loc', null, token, NOW)).resolves.toBe(2);
    expect(bookings.search).toHaveBeenCalledWith(
      'loc',
      expect.objectContaining({ startFrom: NOW.toISOString() }),
      's-olga',
    );
  });
});
