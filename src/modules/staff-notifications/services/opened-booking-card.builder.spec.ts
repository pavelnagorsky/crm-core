import { BookingStatus, BusinessType, CancelledBy } from '@prisma/client';
import { LocaleService } from '../../../shared/i18n/locale.service.js';
import { cardRow } from '../../telegram/testing/telegram-rows.js';
import { TelegramCardKind } from '../../telegram/enums/telegram-card-kind.enum.js';
import { StaffNoticeCardBooking } from '../interfaces/staff-notice-card-booking.interface.js';
import { cardBooking, NOW } from '../testing/card-booking.js';
import { OpenedBookingCardBuilder } from './opened-booking-card.builder.js';
import { StaffNotificationTextService } from './staff-notification-text.service.js';

const card = cardRow({
  kind: TelegramCardKind.BOOKING,
  brandId: 'brand',
  locationId: 'loc',
  bookingId: 'b1',
  payload: { clientId: 'client' },
  messageId: 7,
});

const locale = new LocaleService();
locale.onModuleInit();

const location = {
  id: 'loc',
  name: 'Центр',
  timezone: 'Europe/Minsk',
  currency: 'BYN',
  businessType: BusinessType.BEAUTY_SALON,
  personTerm: null,
  resourceTerm: null,
};

function setup(booking: StaffNoticeCardBooking | null) {
  const access = {
    reader: vi.fn(async (): Promise<object | null> => ({ sub: 'olga' })),
    canManage: vi.fn(async () => true),
    canBook: vi.fn(() => true),
    readsClients: vi.fn(() => true),
    phone: vi.fn(async () => ({ text: '+375 29 123-45-67', whole: true })),
    actions: vi.fn(async (): Promise<string[]> => ['move', 'cancel']),
  };
  const builder = new OpenedBookingCardBuilder(
    { registerBuilder: vi.fn() } as never,
    access as never,
    {
      clientSummary: async () => ({
        visits: 4,
        noShows: 2,
        lastVisit: {
          booking: { startAt: new Date('2026-11-12T09:00:00Z') },
        },
      }),
    } as never,
    { findInBrand: async () => ({ notes: ' Аллергия на акрил ' }) } as never,
    {
      cardBooking: async () => booking,
      location: async () => location,
    } as never,
    { label: async () => 'Центр' } as never,
    new StaffNotificationTextService({} as never, locale),
    { get: () => ({ domain: 'https://app.example.com' }) } as never,
  );
  return { builder, access };
}

describe('OpenedBookingCardBuilder', () => {
  it('shows the whole booking to those who see it', async () => {
    const { builder } = setup(
      cardBooking({
        status: BookingStatus.CONFIRMED,
        internalNotes: 'Просила тихий кабинет',
      }),
    );
    await expect(builder.build(card, 'olga', NOW)).resolves.toEqual({
      kind: 'booking',
      data: {
        id: 'card-1',
        brand: 'brand',
        version: '7',
        text: {
          tone: 'good',
          title: 'Подтверждена',
          subject: 'Анна Козлова',
          when: 'Завтра, 5 декабря · 14:00-15:30',
          changes: [],
          lines: ['Маникюр с покрытием, мастер Ольга · 45,00\u00a0BYN'],
          quote: 'Можно нюдовый?',
          place: 'Центр · 4 визита, последний 12 ноября, 2 неявки',
        },
        phone: { text: '+375 29 123-45-67', whole: true },
        note: 'Просила тихий кабинет',
        clientNote: 'Аллергия на акрил',
        hint: null,
        actions: ['move', 'cancel'],
        canRepeat: true,
        client: 'client',
        url: 'https://app.example.com/app/locations/loc/bookings/b1',
      },
    });
  });

  it('nothing of the client is left when the access is lost', async () => {
    const { builder, access } = setup(cardBooking());
    access.reader.mockResolvedValue(null);
    const screen = await builder.build(card, 'olga', NOW);
    expect(screen).toMatchObject({
      data: {
        text: { title: 'Ждёт подтверждения', subject: null, quote: null },
        phone: null,
        note: null,
        clientNote: null,
        actions: [],
        client: null,
        url: null,
      },
    });
    expect(JSON.stringify(screen)).not.toMatch(/Анна|нюдовый|375/);
  });

  it('a booking that is gone still redraws the message', async () => {
    await expect(
      setup(null).builder.build(card, 'olga', NOW),
    ).resolves.toMatchObject({
      data: { text: { title: 'Записи больше нет' }, phone: null, actions: [] },
    });
  });

  it('a cancelled one tells who and why, a completed one says who marks a no-show', async () => {
    const cancelled = setup(
      cardBooking({
        status: BookingStatus.CANCELLED,
        cancelledBy: CancelledBy.CLIENT,
        cancellationReason: 'Заболела',
      }),
    );
    await expect(
      cancelled.builder.build(card, 'olga', NOW),
    ).resolves.toMatchObject({
      data: { text: { title: 'Отменена клиентом', quote: 'Заболела' } },
    });
    const done = setup(cardBooking({ status: BookingStatus.COMPLETED }));
    done.access.actions.mockResolvedValue([]);
    const evening = new Date('2026-12-05T16:00:00Z');
    await expect(
      done.builder.build(card, 'olga', evening),
    ).resolves.toMatchObject({
      data: { hint: 'Визит завершён. Неявку отметит управляющий.' },
    });
    await expect(
      done.builder.build(card, 'olga', new Date('2026-12-06T16:00:00Z')),
    ).resolves.toMatchObject({ data: { hint: null } });
  });
});
