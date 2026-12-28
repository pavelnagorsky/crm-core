import { BookingStatus, ClientBotMessage } from '@prisma/client';
import { NoticeBooking } from '../../interfaces/notice-booking.interface.js';
import { noticeBooking } from '../../testing/notice-booking.fixture.js';
import { BookingMessageKind } from '../enums/booking-message-kind.enum.js';
import { VisitMessageBuilder } from './visit-message.builder.js';

const NOW = new Date('2026-12-02T09:00:00Z');

function setup(booking: NoticeBooking | null = noticeBooking()) {
  const reach = { markReached: vi.fn() };
  const reminders = { remindsDayBefore: vi.fn().mockResolvedValue(true) };
  const registry = { addBuilder: vi.fn() };
  const builder = new VisitMessageBuilder(
    { findForNotice: async () => booking } as never,
    {
      getBookingSettings: async () => ({
        timezone: 'Europe/Minsk',
        businessType: null,
        personTerm: null,
        resourceTerm: null,
        addressLine: 'ул. Немига, 5',
        latitude: 53.9,
        longitude: 27.5,
        clientChangesEnabled: true,
        clientChangeNoticeMinutes: 0,
      }),
    } as never,
    reminders as never,
    reach as never,
    registry as never,
  );
  const build = (
    kind: BookingMessageKind,
    over: Partial<ClientBotMessage> = {},
  ) =>
    builder.build(
      {
        id: 'm1',
        kind,
        bookingId: 'b1',
        telegramMessageId: null,
        payload: { startAt: '2026-12-05T12:00:00.000Z' },
        ...over,
      } as ClientBotMessage,
      {} as never,
      NOW,
    );
  return { builder, build, reach, reminders, registry };
}

describe('VisitMessageBuilder', () => {
  it('registers itself for every message about a visit', () => {
    const { builder, registry } = setup();
    expect(registry.addBuilder).toHaveBeenCalledWith(builder);
    expect(builder.kinds).toContain(BookingMessageKind.LINKED);
    expect(builder.kinds).not.toContain(BookingMessageKind.SERIES_LEFT);
  });

  it('makes the words from the booking as it is now', async () => {
    const { build } = setup();
    expect(await build(BookingMessageKind.BOOKED)).toMatchObject({
      title: 'Вы записаны',
      when: 'Суббота, 5 декабря · 15:00-16:00',
      lines: ['Стрижка, мастер Ольга'],
      notes: ['ул. Немига, 5', 'Напомню за день.'],
    });
  });

  it('is silent of a visit that has moved, is cancelled, gone or past', async () => {
    const moved = noticeBooking({ startAt: new Date('2026-12-06T12:00:00Z') });
    expect(await setup(moved).build(BookingMessageKind.REMINDER)).toBeNull();
    const cancelled = noticeBooking({ status: BookingStatus.CANCELLED });
    expect(
      await setup(cancelled).build(BookingMessageKind.REMINDER),
    ).toBeNull();
    expect(await setup(null).build(BookingMessageKind.REMINDER)).toBeNull();
    const startAt = new Date('2026-12-02T08:00:00Z');
    expect(
      await setup(noticeBooking({ startAt })).build(
        BookingMessageKind.REMINDER,
        { payload: { startAt: startAt.toISOString() } },
      ),
    ).toBeNull();
  });

  it('a request confirmed meanwhile: a new message is out of date, a shown one follows', async () => {
    const { build } = setup();
    expect(await build(BookingMessageKind.REQUESTED)).toBeNull();
    expect(
      await build(BookingMessageKind.REQUESTED, { telegramMessageId: 7 }),
    ).toMatchObject({ title: 'Вы записаны' });
  });

  it('a delivered message says that the client is reached', async () => {
    const { builder, reach } = setup();
    await builder.delivered({ bookingId: 'b1' } as ClientBotMessage);
    expect(reach.markReached).toHaveBeenCalledWith('b1');
    await builder.delivered({ bookingId: null } as ClientBotMessage);
    expect(reach.markReached).toHaveBeenCalledTimes(1);
  });
});
