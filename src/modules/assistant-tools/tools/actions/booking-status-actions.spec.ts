import { HttpStatus } from '@nestjs/common';
import {
  BookingClientNoticeType,
  BookingStatus,
  BusinessRole,
  CancelledBy,
} from '@prisma/client';
import { AppException } from '../../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';
import { ClientNoticeChannel } from '../../../client-notifications/enums/client-notice-channel.enum.js';
import { PendingNotice } from '../../../client-notifications/interfaces/pending-notice.interface.js';
import { ToolResult } from '../../interfaces/tool-result.interface.js';
import { CancelBookingTool } from './cancel-booking.tool.js';
import { confirmationIsTold } from '../../../client-notifications/rules/booking-notice.rules.js';
import { ConfirmBookingTool } from './confirm-booking.tool.js';
import { FreeStarts } from './free-starts.js';
import { MarkNoShowTool } from './mark-no-show.tool.js';
import { MoveBookingTool } from './move-booking.tool.js';
import {
  BOOKING_ID,
  LOCATION_ID,
  actionSupport,
  bookingAccess,
  visit,
  writeContext,
} from './testing/actions-context.js';

const OTHER_STAFF = '00000000-0000-4000-8000-0000000000a2';

function setup(current = visit()) {
  const bookings = {
    findByIdInLocation: vi.fn(async () => current),
    versionOf: vi.fn(async () => 5),
    update: vi.fn(async () =>
      visit({ startAt: new Date('2026-12-23T12:00:00Z') }),
    ),
    updateStatus: vi.fn(async () => visit({ status: BookingStatus.CONFIRMED })),
    cancel: vi.fn(async () => ({
      ...current,
      status: BookingStatus.CANCELLED,
      cancelledAt: new Date('2026-12-22T12:00:00Z'),
    })),
  };
  const notifications = {
    knownBooking: vi.fn(async () => ({ status: BookingStatus.CONFIRMED })),
    expectedNotice: vi.fn(async (): Promise<PendingNotice | null> => ({
      type: BookingClientNoticeType.RESCHEDULED,
      sendAt: new Date('2026-12-22T12:02:00Z'),
      channel: ClientNoticeChannel.SMS,
      email: false,
    })),
    confirmationIsTold: vi.fn(confirmationIsTold),
    confirmationChannel: vi.fn(async () => ClientNoticeChannel.TELEGRAM),
  };
  const calendarView = {
    getManualAvailableSlots: vi.fn(async () => [
      { date: '2026-12-23', slots: [{ time: '16:00' }] },
    ]),
  };
  const support = actionSupport(bookings);
  const access = bookingAccess();
  return {
    bookings,
    notifications,
    calendarView,
    move: new MoveBookingTool(
      bookings as never,
      access,
      notifications as never,
      {} as never,
      support,
      new FreeStarts(calendarView as never),
    ),
    confirm: new ConfirmBookingTool(
      bookings as never,
      access,
      support,
      notifications as never,
    ),
    noShow: new MarkNoShowTool(bookings as never, access, support, {
      abonementNoShowWritesOff: () => Promise.resolve(true),
    } as never),
    cancel: new CancelBookingTool(
      bookings as never,
      access,
      notifications as never,
      support,
    ),
  };
}

const ref = { booking_id: BOOKING_ID, version: 4 };

describe('booking actions', () => {
  describe('a version the model saw', () => {
    it.each(['move', 'confirm', 'cancel'] as const)(
      '%s changes nothing on an old version and gives the booking as it is',
      async (name) => {
        const tools = setup(visit({ status: BookingStatus.PENDING }));
        const tool = tools[name] as {
          input: { parse(value: unknown): unknown };
          run(input: unknown, ctx: unknown): Promise<ToolResult>;
        };
        const result = await tool.run(
          tool.input.parse({
            ...ref,
            version: 3,
            start_at: '2026-12-23T15:00',
          }),
          writeContext(),
        );
        expect(result).toMatchObject({
          isError: true,
          errorCode: 'BOOKING_CONCURRENT_UPDATE',
        });
        expect(result.text).toContain('version=4');
        expect(tools.bookings.update).not.toHaveBeenCalled();
        expect(tools.bookings.updateStatus).not.toHaveBeenCalled();
        expect(tools.bookings.cancel).not.toHaveBeenCalled();
      },
    );

    it('answers a change made between the read and the write the same way', async () => {
      const { move, bookings } = setup();
      bookings.update.mockRejectedValueOnce(
        new AppException(
          ErrorCode.BOOKING_CONCURRENT_UPDATE,
          HttpStatus.CONFLICT,
        ),
      );
      const result = await move.run(
        move.input.parse({ ...ref, start_at: '2026-12-23T15:00' }),
        writeContext(),
      );
      expect(result.errorCode).toBe('BOOKING_CONCURRENT_UPDATE');
    });
  });

  describe('move_booking', () => {
    it('moves at the shown version and tells the notice', async () => {
      const { move, bookings, notifications } = setup();
      const result = await move.run(
        move.input.parse({
          ...ref,
          start_at: '2026-12-23T15:00',
          staff_id: OTHER_STAFF,
        }),
        writeContext(),
      );
      expect(bookings.update).toHaveBeenCalledWith(
        expect.objectContaining({ id: BOOKING_ID, version: 4 }),
        expect.objectContaining({ id: 'user-1' }),
        expect.objectContaining({
          expectedVersion: 4,
          startAt: '2026-12-23T15:00:00',
          staffId: OTHER_STAFF,
        }),
        true,
        true,
      );
      expect(notifications.knownBooking).toHaveBeenCalledWith(BOOKING_ID);
      const lines = result.text.split('\n');
      expect(lines[0]).toBe('Перенесено.');
      expect(lines[1]).toContain('version=5');
      expect(lines[2]).toContain('уведомление о переносе');
    });

    it('needs a new time or staff member', () => {
      const { move } = setup();
      expect(move.input.safeParse(ref).success).toBe(false);
    });

    it('offers free starts of the day when the time is taken', async () => {
      const { move, bookings, calendarView } = setup();
      bookings.update.mockRejectedValueOnce(
        new AppException(
          ErrorCode.BOOKING_SLOT_UNAVAILABLE,
          HttpStatus.CONFLICT,
        ),
      );
      const result = await move.run(
        move.input.parse({ ...ref, start_at: '2026-12-23T15:00' }),
        writeContext(),
      );
      expect(calendarView.getManualAvailableSlots).toHaveBeenCalledWith(
        LOCATION_ID,
        expect.objectContaining({ bookingId: BOOKING_ID, from: '2026-12-23' }),
        undefined,
      );
      expect(result.text).toBe('Это время занято. Ближайшее свободное: 16:00.');
    });

    it.each([
      [visit({ status: BookingStatus.COMPLETED }), 'BOOKING_NOT_MOVABLE'],
    ])('refuses a booking it may not move', async (current, code) => {
      const { move, bookings } = setup(current);
      const result = await move.run(
        move.input.parse({ ...ref, start_at: '2026-12-23T15:00' }),
        writeContext(),
      );
      expect(result.errorCode).toBe(code);
      expect(bookings.update).not.toHaveBeenCalled();
    });

    it('lets a master move only their own booking', async () => {
      const { move } = setup(
        visit({ item: { staffId: OTHER_STAFF } } as never),
      );
      await expect(
        move.run(
          move.input.parse({ ...ref, start_at: '2026-12-23T15:00' }),
          writeContext(BusinessRole.STAFF),
        ),
      ).rejects.toThrow();
    });
  });

  describe('confirm_booking', () => {
    it('confirms a request and says the client hears of it', async () => {
      const { confirm, bookings } = setup(
        visit({ status: BookingStatus.PENDING }),
      );
      const result = await confirm.run(
        confirm.input.parse(ref),
        writeContext(),
      );
      expect(bookings.updateStatus).toHaveBeenCalledWith(
        expect.objectContaining({ version: 4 }),
        expect.objectContaining({ id: 'user-1' }),
        expect.objectContaining({
          expectedVersion: 4,
          status: BookingStatus.CONFIRMED,
        }),
      );
      expect(result.text).toContain('Подтверждено.');
      expect(result.text).toContain(
        'Клиент получит подтверждение в Telegram-боте салона.',
      );
    });

    it('answers a confirmed booking without a write', async () => {
      const { confirm, bookings } = setup();
      const result = await confirm.run(
        confirm.input.parse(ref),
        writeContext(),
      );
      expect(result.isError).toBeUndefined();
      expect(result.text).toMatch(/^Запись уже подтверждена/);
      expect(bookings.updateStatus).not.toHaveBeenCalled();
    });

    it('refuses a cancelled booking', async () => {
      const { confirm } = setup(visit({ status: BookingStatus.CANCELLED }));
      const result = await confirm.run(
        confirm.input.parse(ref),
        writeContext(),
      );
      expect(result.errorCode).toBe('BOOKING_NOT_PENDING');
    });
  });

  describe('cancel_booking', () => {
    it('cancels by the salon or the client and tells the notice', async () => {
      const { cancel, bookings, notifications } = setup();
      notifications.expectedNotice.mockResolvedValueOnce({
        type: BookingClientNoticeType.CANCELLED,
        sendAt: new Date('2026-12-22T12:02:00Z'),
        channel: ClientNoticeChannel.SMS,
        email: false,
      });
      const result = await cancel.run(
        cancel.input.parse({ ...ref, by_client: true, reason: 'Заболела' }),
        writeContext(),
      );
      expect(bookings.cancel).toHaveBeenCalledWith(
        expect.objectContaining({ version: 4 }),
        expect.objectContaining({ id: 'user-1' }),
        CancelledBy.STAFF,
        expect.objectContaining({
          expectedVersion: 4,
          initiator: 'CLIENT',
          reason: 'Заболела',
        }),
      );
      expect(notifications.expectedNotice).toHaveBeenCalledWith(
        { status: BookingStatus.CONFIRMED },
        expect.objectContaining({ status: BookingStatus.CANCELLED }),
        new Date('2026-12-22T12:00:00Z'),
      );
      const lines = result.text.split('\n');
      expect(lines[0]).toBe('Отменено.');
      expect(lines[1]).toContain('Отменена');
      expect(lines[2]).toContain('уведомление об отмене');
    });

    it('never cancels a completed visit', async () => {
      const { cancel, bookings } = setup(
        visit({ status: BookingStatus.COMPLETED }),
      );
      const result = await cancel.run(cancel.input.parse(ref), writeContext());
      expect(result.errorCode).toBe('BOOKING_COMPLETED');
      expect(result.text).toContain('возврат денег');
      expect(bookings.cancel).not.toHaveBeenCalled();
    });

    it('lets a master cancel only their own booking', async () => {
      const { cancel, bookings } = setup(
        visit({ item: { staffId: OTHER_STAFF } } as never),
      );
      await expect(
        cancel.run(cancel.input.parse(ref), writeContext(BusinessRole.STAFF)),
      ).rejects.toThrow();
      expect(bookings.cancel).not.toHaveBeenCalled();
    });
  });
});

describe('mark_no_show', () => {
  const started = { startAt: new Date('2026-12-22T06:00:00Z') };
  const input = { booking_id: BOOKING_ID, version: 4 };

  it('marks a visit that has started', async () => {
    const { noShow, bookings } = setup(visit(started));
    const offered = await noShow.preview(input, writeContext());
    expect(offered).toMatchObject({
      preview: {
        titles: { ask: 'Отметить неявку?' },
        subject: 'Анна Ковалёва',
      },
    });
    const result = await noShow.run(input, writeContext());
    expect(result.isError).toBeUndefined();
    expect(bookings.updateStatus).toHaveBeenCalledWith(
      expect.objectContaining({ id: BOOKING_ID }),
      expect.objectContaining({ id: 'user-1' }),
      expect.objectContaining({ status: BookingStatus.NO_SHOW }),
    );
  });

  it('tells what goes with a completed visit and one on an abonement', async () => {
    const done = visit({ ...started, status: BookingStatus.COMPLETED });
    done.items[0].abonementAccountId = 'account';
    const { noShow } = setup(done);
    const offered = await noShow.preview(input, writeContext());
    const text = JSON.stringify(offered);
    expect(text).toContain('Посещение спишется с абонемента');
    expect(text).toContain('начисление мастеру отменится');
    expect(offered).toMatchObject({ preview: { confirm: [{ danger: true }] } });
  });

  it.each([
    ['not started', {}, 'BOOKING_STATUS_BEFORE_START'],
    [
      'closed',
      { ...started, status: BookingStatus.CANCELLED },
      'BOOKING_CLOSED',
    ],
    ['marked', { ...started, status: BookingStatus.NO_SHOW }, undefined],
  ])('changes nothing: %s', async (_, patch, errorCode) => {
    const { noShow, bookings } = setup(visit(patch));
    const result = await noShow.run(input, writeContext());
    expect(result.errorCode).toBe(errorCode);
    expect(bookings.updateStatus).not.toHaveBeenCalled();
  });
});
