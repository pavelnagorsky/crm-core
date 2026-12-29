import { HttpStatus } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { booking, place, step } from '../testing/fixtures.js';
import { OwnVisits } from './own-visits.service.js';

describe('OwnVisits', () => {
  const to = {
    startAt: '2027-01-03T14:30:00',
    sessionId: null,
    total: '45.00',
  };
  const guests = { of: vi.fn() };
  const places = { find: vi.fn() };
  const visits = { find: vi.fn(), upcoming: vi.fn() };
  const bookings = { rescheduleByClient: vi.fn(), cancelByClient: vi.fn() };
  const freeTime = { findForMove: vi.fn() };
  const locations = { getBookingSettings: vi.fn() };
  const messages = { answer: vi.fn(), replace: vi.fn(), send: vi.fn() };
  const guestPage = { urlFor: vi.fn(), publicUrl: vi.fn() };
  const own = new OwnVisits(
    guests as never,
    places as never,
    visits as never,
    bookings as never,
    freeTime as never,
    locations as never,
    messages as never,
    guestPage as never,
  );
  const said = () => JSON.stringify(messages.answer.mock.calls);
  const settings = {
    clientChangesEnabled: true,
    clientChangeNoticeMinutes: 180,
    isBookingConfirmationRequired: false,
  };

  beforeEach(() => {
    vi.resetAllMocks();
    guests.of.mockResolvedValue({ phone: '375291234567', visits: {} });
    places.find.mockResolvedValue(place());
    visits.find.mockResolvedValue(booking());
    visits.upcoming.mockResolvedValue([]);
    locations.getBookingSettings.mockResolvedValue(settings);
  });

  it('does nothing with a booking of another person', async () => {
    visits.find.mockResolvedValue(null);
    await expect(own.cancel(step(), 'other')).resolves.toBe(false);
    await expect(own.move(step(), 'other', to)).resolves.toBe(false);
    await expect(own.show(step(), 'other')).resolves.toBe(false);
    expect(bookings.cancelByClient).not.toHaveBeenCalled();
    expect(messages.answer).not.toHaveBeenCalled();
  });

  it('offers the page with bonuses under the list', async () => {
    visits.upcoming.mockResolvedValue([booking()]);
    guestPage.urlFor.mockResolvedValue('https://klendo.by/b/lokon/my');
    await own.list(step());
    expect(messages.answer).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(messages.answer.mock.lastCall)).toContain(
      'https://klendo.by/b/lokon/my',
    );
  });

  it('adds nothing to the list without such a page', async () => {
    visits.upcoming.mockResolvedValue([booking()]);
    guestPage.urlFor.mockResolvedValue(null);
    await own.list(step());
    expect(messages.answer).toHaveBeenCalledOnce();
  });

  it('cancels in the message with the question', async () => {
    await own.cancel(step({ instead: 'question' }), 'booking');
    expect(bookings.cancelByClient).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'booking' }),
      {},
    );
    expect(messages.replace).toHaveBeenCalledWith(
      'question',
      expect.objectContaining({ kind: 'BOOKING_CANCELLED' }),
    );
  });

  it('says the same to the second press of a cancel', async () => {
    visits.find.mockResolvedValue(booking({ status: 'CANCELLED' }));
    await expect(
      own.cancel(step({ instead: 'question' }), 'booking'),
    ).resolves.toBe(true);
    expect(bookings.cancelByClient).not.toHaveBeenCalled();
    expect(messages.replace).toHaveBeenCalledWith(
      'question',
      expect.objectContaining({ kind: 'BOOKING_CANCELLED' }),
    );
    expect(messages.answer).not.toHaveBeenCalled();
  });

  describe('a move pressed twice', () => {
    const moved = booking({ startAt: new Date('2027-01-03T11:30:00Z') });
    const told = expect.objectContaining({ kind: 'BOOKING_MOVED' });
    const press = () => own.move(step({ instead: 'question' }), 'booking', to);

    it('says the same though the new time is too close to change', async () => {
      visits.find.mockResolvedValue(moved);
      locations.getBookingSettings.mockResolvedValue({
        ...settings,
        clientChangeNoticeMinutes: 60 * 24 * 30,
      });
      await expect(press()).resolves.toBe(true);
      expect(bookings.rescheduleByClient).not.toHaveBeenCalled();
      expect(messages.replace).toHaveBeenCalledWith('question', told);
      expect(messages.answer).not.toHaveBeenCalled();
    });

    it('knows a class by its id', async () => {
      visits.find.mockResolvedValue(booking({ groupSessionId: 'class' }));
      await own.move(step(), 'booking', { ...to, sessionId: 'class' });
      expect(bookings.rescheduleByClient).not.toHaveBeenCalled();
      expect(messages.send).toHaveBeenCalledWith(told);
    });

    it('says the same when the presses run together', async () => {
      visits.find.mockResolvedValueOnce(booking()).mockResolvedValue(moved);
      bookings.rescheduleByClient.mockRejectedValue(
        new AppException(
          ErrorCode.BOOKING_CONCURRENT_UPDATE,
          HttpStatus.CONFLICT,
        ),
      );
      await press();
      expect(messages.replace).toHaveBeenCalledWith('question', told);
      expect(messages.answer).not.toHaveBeenCalled();
    });

    it('does not call a cancelled booking moved', async () => {
      visits.find.mockResolvedValue({ ...moved, status: 'CANCELLED' });
      await press();
      expect(messages.replace).not.toHaveBeenCalled();
      expect(said()).toContain('она прошла или отменена');
    });
  });

  it('shows the booking as the salon has just changed it', async () => {
    visits.find
      .mockResolvedValueOnce(booking())
      .mockResolvedValue(
        booking({ startAt: new Date('2027-01-04T09:00:00Z') }),
      );
    bookings.cancelByClient.mockRejectedValue(
      new AppException(
        ErrorCode.BOOKING_CONCURRENT_UPDATE,
        HttpStatus.CONFLICT,
      ),
    );
    await own.cancel(step(), 'booking');
    expect(said()).toContain('Запись уже изменилась');
    expect(said()).toContain('4 января');
    expect(messages.send).not.toHaveBeenCalled();
  });

  it('says that it is cancelled when two cancels run together', async () => {
    visits.find
      .mockResolvedValueOnce(booking())
      .mockResolvedValue(booking({ status: 'CANCELLED' }));
    bookings.cancelByClient.mockRejectedValue(
      new AppException(
        ErrorCode.BOOKING_CONCURRENT_UPDATE,
        HttpStatus.CONFLICT,
      ),
    );
    await own.cancel(step(), 'booking');
    expect(messages.send).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'BOOKING_CANCELLED' }),
    );
    expect(messages.answer).not.toHaveBeenCalled();
  });

  it('answers when free times cannot be read', async () => {
    freeTime.findForMove.mockRejectedValue(new Error('down'));
    await expect(own.offerMove(step(), 'booking')).resolves.toBe(true);
    expect(said()).toContain('Не получилось изменить запись');
  });

  it('goes back to today when nothing is free later', async () => {
    const day = {
      date: '2026-12-31',
      times: [{ time: '14:30', price: '45.00', staffNames: [], session: null }],
      hasMore: false,
      others: { earlier: null, next: [], later: null },
    };
    freeTime.findForMove.mockResolvedValueOnce(null).mockResolvedValue(day);
    await own.offerMove(step(), 'booking');
    expect(freeTime.findForMove.mock.calls.map(([, , wish]) => wish)).toEqual([
      { from: '2027-01-02' },
      { near: undefined },
    ]);
    expect(said()).toContain('Дальше свободного времени нет');
  });

  it('says that the list is not whole', async () => {
    visits.upcoming.mockResolvedValue(
      Array.from({ length: 11 }, () => booking()),
    );
    await own.list(step());
    expect(messages.answer).toHaveBeenCalledTimes(11);
    expect(said()).toContain('Это ближайшие записи');
  });

  it('changes nothing in a test', async () => {
    await own.cancel(step({ isTest: true }), 'booking');
    await own.move(step({ isTest: true }), 'booking', to);
    expect(bookings.cancelByClient).not.toHaveBeenCalled();
    expect(bookings.rescheduleByClient).not.toHaveBeenCalled();
    expect(said()).toContain('запись не изменена');
  });

  it('sends to the salon when it is too late', async () => {
    locations.getBookingSettings.mockResolvedValue({
      ...settings,
      clientChangeNoticeMinutes: 60 * 24 * 30,
    });
    await own.cancel(step(), 'booking');
    expect(bookings.cancelByClient).not.toHaveBeenCalled();
    expect(said()).toContain('Отменить здесь уже нельзя');
  });

  it('tells that a move waits for the salon', async () => {
    visits.find
      .mockResolvedValueOnce(booking())
      .mockResolvedValue(booking({ status: 'PENDING' }));
    await own.move(step(), 'booking', to);
    expect(bookings.rescheduleByClient).toHaveBeenCalledWith(
      expect.anything(),
      { startAt: to.startAt, expectedTotal: '45.00' },
      { viaBot: true },
    );
    expect(messages.send).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'BOOKING_MOVE_REQUESTED' }),
    );
  });

  it('asks again at a new price of the same time', async () => {
    bookings.rescheduleByClient.mockRejectedValue(
      new AppException(ErrorCode.PRICE_CHANGED, HttpStatus.CONFLICT),
    );
    freeTime.findForMove.mockResolvedValue({
      date: '2027-01-03',
      times: [{ time: '14:30', price: '50.00', session: null }],
      hasMore: false,
      others: { earlier: null, next: [], later: null },
    });
    await own.move(step(), 'booking', to);
    expect(said()).toContain('Цена изменилась');
    expect(said()).toContain('"total":"50.00"');
  });

  it('asks for the phone when there is none, and says when there is nothing', async () => {
    await own.list(step());
    expect(said()).toContain('записей нет');
    messages.answer.mockClear();
    guests.of.mockResolvedValue({ phone: null, visits: {} });
    await own.list(step());
    expect(said()).toContain('Поделитесь номером');
  });
});
