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
    liveLinks: vi.fn(
      async () => new Map([['olga', { linkId: 'link', userId: 'olga' }]]),
    ),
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
  const billing = {
    isBrandBlocked: vi.fn(async () => false),
  };
  const reader = {
    bookingList: vi.fn(async (ids: string[]) =>
      ids.map((id) => cardBooking({ id })),
    ),
  };
  const service = new TelegramRequestCardsService(
    cards as never,
    { transaction: (work: (value: object) => unknown) => work(tx) } as never,
    bookings as never,
    access as never,
    billing as never,
    { findById: async () => ({ brandId: 'brand' }) } as never,
    reader as never,
  );
  return { service, cards, bookings, access, billing, reader, tx };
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

  it('409 for a closed business', async () => {
    const { service, billing } = setup();
    billing.isBrandBlocked.mockResolvedValue(true);
    await expect(service.send('loc', DAY, token, NOW)).rejects.toMatchObject({
      status: 409,
      errorCode: 'TELEGRAM_BRAND_CLOSED',
      payload: expect.objectContaining({ brandId: expect.any(String) }),
    });
  });

  it('nothing is closed for an administrator of Klendo', async () => {
    const { service, billing } = setup();
    billing.isBrandBlocked.mockResolvedValue(true);
    const admin: TokenPayloadDto = {
      ...token,
      permissions: { '*': ['*'] },
    };
    await expect(service.send('loc', DAY, admin, NOW)).resolves.toBeDefined();
  });

  it('404 without a connected Telegram', async () => {
    const { service, cards } = setup();
    cards.liveLinks.mockResolvedValue(new Map());
    await expect(service.send('loc', DAY, token, NOW)).rejects.toMatchObject({
      status: 404,
      errorCode: 'TELEGRAM_NOT_CONNECTED',
    });
  });
});
