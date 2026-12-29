import {
  BookingStatus,
  StaffKind,
  StaffNotificationKind,
} from '@prisma/client';
import { cardRow } from '../../telegram/testing/telegram-rows.js';
import { TelegramCardKind } from '../../telegram/enums/telegram-card-kind.enum.js';
import { StaffBookingCardAction } from '../interfaces/staff-booking-card-action.type.js';
import { StaffNoticeCardBooking } from '../interfaces/staff-notice-card-booking.interface.js';
import { bookingLink } from '../rules/staff-notification-data.rules.js';
import { cardBooking, cardBookingItem, NOW } from '../testing/card-booking.js';
import { TelegramCardDetailsService } from './telegram-card-details.service.js';

const olga = { id: 's-olga', name: 'Ольга' };
const maria = { id: 's-maria', name: 'Мария' };

function setup(
  booking: StaffNoticeCardBooking | null = cardBooking(),
  actions: StaffBookingCardAction[] = ['confirm', 'move', 'cancel'],
) {
  const card = cardRow({
    brandId: 'brand',
    locationId: 'loc',
    bookingId: 'b1',
    payload: {
      notificationId: 'n1',
      link: { ...bookingLink('loc', 'b1') },
      data: { kind: StaffNotificationKind.BOOKING_REQUESTED },
    },
  });
  const cards = {
    findOwn: vi.fn(async (): Promise<typeof card | null> => card),
  };
  const access = {
    viewer: vi.fn(async (): Promise<object | null> => ({ bookings: 'ALL' })),
    seesBooking: vi.fn(() => true),
    actions: vi.fn(async () => actions),
  };
  const opened = {
    reader: vi.fn(async (): Promise<object | null> => ({ sub: 'maria' })),
    actions: vi.fn(async () => ['noShow']),
  };
  const bookings = {
    findByIdInLocation: vi.fn(async () => ({})),
    moveTargets: vi.fn(async () => [maria, olga]),
  };
  const service = new TelegramCardDetailsService(
    cards as never,
    access as never,
    opened as never,
    bookings as never,
    { cardBooking: async () => booking } as never,
    {
      find: async () => ({
        id: 'loc',
        name: 'Центр',
        timezone: 'Europe/Minsk',
      }),
    } as never,
    { get: () => ({ domain: 'https://app.example.com' }) } as never,
  );
  return { service, cards, access, opened, bookings, card };
}

describe('TelegramCardDetailsService', () => {
  it('everything the buttons need in the time of the location', async () => {
    await expect(setup().service.find('card-1', 'maria', NOW)).resolves.toEqual(
      {
        id: 'card-1',
        brandId: 'brand',
        location: {
          id: 'loc',
          name: 'Центр',
          timezone: 'Europe/Minsk',
          today: '2026-12-04',
        },
        url: 'https://app.example.com/app/locations/loc/bookings/b1?notification=n1',
        booking: {
          id: 'b1',
          version: 7,
          client: 'Анна К.',
          service: 'Маникюр с покрытием, 1 ч 30 мин',
          day: '2026-12-05',
          time: '14:00',
          endTime: '15:30',
          staff: { ...olga, kind: StaffKind.PERSON },
          moveTo: [maria, olga],
          completed: false,
          actions: ['confirm', 'move', 'cancel'],
        },
        fromStaffId: null,
      },
    );
  });

  it('the current master is not in moveTo when the move would refuse them', async () => {
    const { service, bookings } = setup();
    bookings.moveTargets.mockResolvedValue([maria]);
    const { booking } = await service.find('card-1', 'maria', NOW);
    expect(booking!.moveTo).toEqual([maria]);
  });

  it('nothing to move: no targets are read', async () => {
    const { service, bookings } = setup(
      cardBooking({ status: BookingStatus.CONFIRMED }),
      [],
    );
    const { booking } = await service.find('card-1', 'maria', NOW);
    expect(booking).toMatchObject({ moveTo: [], actions: [] });
    expect(bookings.moveTargets).not.toHaveBeenCalled();
  });

  it('several masters: no single one to name', async () => {
    const { service } = setup(
      cardBooking({
        items: [cardBookingItem, { ...cardBookingItem, staffId: 's-dmitry' }],
      }),
      ['confirm', 'cancel'],
    );
    const { booking } = await service.find('card-1', 'maria', NOW);
    expect(booking).toMatchObject({ staff: null, moveTo: [] });
  });

  it('no booking when it is deleted or not seen any more', async () => {
    const deleted = setup(cardBooking({ deleted: true }));
    await expect(
      deleted.service.find('card-1', 'maria', NOW),
    ).resolves.toMatchObject({ booking: null });
    const { service, access } = setup();
    access.viewer.mockResolvedValue(null);
    await expect(service.find('card-1', 'maria', NOW)).resolves.toMatchObject({
      booking: null,
      url: null,
    });
  });

  it('an opened booking has the rights of the cabinet, not of a notification', async () => {
    const { service, cards, card, access, opened } = setup(
      cardBooking({ status: BookingStatus.COMPLETED }),
    );
    cards.findOwn.mockResolvedValue({
      ...card,
      kind: TelegramCardKind.BOOKING,
      payload: { clientId: null },
    });
    await expect(service.find('card-1', 'maria', NOW)).resolves.toMatchObject({
      url: null,
      booking: { completed: true, actions: ['noShow'] },
    });
    expect(access.viewer).not.toHaveBeenCalled();
    opened.reader.mockResolvedValue(null);
    await expect(service.find('card-1', 'maria', NOW)).resolves.toMatchObject({
      booking: null,
    });
  });

  it('a daily message has no booking and no page', async () => {
    const { service, cards, card, access } = setup();
    cards.findOwn.mockResolvedValue({
      ...card,
      kind: TelegramCardKind.DAY_SUMMARY,
      bookingId: null,
      payload: { day: '2026-12-04' },
    });
    await expect(service.find('card-1', 'maria', NOW)).resolves.toMatchObject({
      url: null,
      booking: null,
    });
    expect(access.viewer).not.toHaveBeenCalled();
  });

  it("someone else's card is not found", async () => {
    const { service, cards } = setup();
    cards.findOwn.mockResolvedValue(null);
    await expect(service.find('card-1', 'x', NOW)).rejects.toMatchObject({
      status: 404,
    });
  });
});
