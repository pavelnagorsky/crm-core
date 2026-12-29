import { BookingStatus, StaffNotificationKind } from '@prisma/client';
import { cardRow } from '../../telegram/testing/telegram-rows.js';
import { cardBooking, NOW } from '../testing/card-booking.js';
import { LateClientAnswers } from './late-client-answers.service.js';

describe('LateClientAnswers', () => {
  const cards = { findOwn: vi.fn() };
  const access = { viewer: vi.fn(), seesBooking: vi.fn(), actions: vi.fn() };
  const reader = { cardBooking: vi.fn() };
  const lateness = { answer: vi.fn() };
  const answers = new LateClientAnswers(
    cards as never,
    access as never,
    reader as never,
    lateness as never,
  );
  const principal = {
    sub: 'olga',
    firstName: 'Ольга',
    lastName: null,
    brandMemberships: [],
    locationMemberships: [],
  };
  const late = (answer: { at: Date; name: string } | null) =>
    cardBooking({
      status: BookingStatus.CONFIRMED,
      late: { minutes: 20, answer },
    });
  const wait = () => answers.wait('card-1', 'olga', NOW);

  beforeEach(() => {
    vi.resetAllMocks();
    cards.findOwn.mockResolvedValue(
      cardRow({
        bookingId: 'b1',
        payload: {
          data: { kind: StaffNotificationKind.CLIENT_LATE, lateMinutes: 20 },
        },
      }),
    );
    access.viewer.mockResolvedValue({ principal, bookings: 'OWN' });
    access.seesBooking.mockReturnValue(true);
    access.actions.mockResolvedValue(['wait', 'move']);
    reader.cardBooking.mockResolvedValue(late(null));
    lateness.answer.mockResolvedValue(true);
  });

  it('answers in the name of the person', async () => {
    await expect(wait()).resolves.toBe(true);
    expect(lateness.answer).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'b1' }),
      20,
      expect.objectContaining({ id: 'olga', name: 'Ольга' }),
      NOW,
    );
  });

  it('changes nothing after the answer of a colleague', async () => {
    access.actions.mockResolvedValue(['move']);
    reader.cardBooking.mockResolvedValue(late({ at: NOW, name: 'Мария' }));
    await expect(wait()).resolves.toBe(false);
    expect(lateness.answer).not.toHaveBeenCalled();
  });

  it('tells a press that came second from one about other minutes', async () => {
    lateness.answer.mockResolvedValue(false);
    await expect(wait()).rejects.toMatchObject({
      errorCode: 'CLIENT_NOT_LATE',
    });
    reader.cardBooking
      .mockResolvedValueOnce(late(null))
      .mockResolvedValueOnce(late({ at: NOW, name: 'Мария' }));
    await expect(wait()).resolves.toBe(false);
  });

  it('refuses when nobody is late any more', async () => {
    access.actions.mockResolvedValue([]);
    reader.cardBooking.mockResolvedValue(cardBooking());
    await expect(wait()).rejects.toMatchObject({
      errorCode: 'CLIENT_NOT_LATE',
    });
  });

  it.each([
    ['the card of someone else', () => cards.findOwn.mockResolvedValue(null)],
    [
      'the card of an opened booking',
      () => cards.findOwn.mockResolvedValue(cardRow({ kind: 'booking' })),
    ],
    ['no access now', () => access.viewer.mockResolvedValue(null)],
    ['not their booking', () => access.seesBooking.mockReturnValue(false)],
  ])('is not there: %s', async (_, arrange) => {
    arrange();
    await expect(wait()).rejects.toMatchObject({ status: 404 });
  });
});
