import { BookingClientNoticeType, BookingStatus } from '@prisma/client';
import { HttpStatus } from '@nestjs/common';
import { AppException } from '../../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';
import { ClientNoticeChannel } from '../../../client-notifications/enums/client-notice-channel.enum.js';
import { CreateBookingRefusals } from './create-booking-refusals.js';
import { CreateBookingTool } from './create-booking.tool.js';
import { FreeStarts } from './free-starts.js';
import {
  CLIENT_ID,
  LOCATION_ID,
  SERVICE_ID,
  STAFF_ID,
  actionSupport,
  bookingAccess,
  visit,
  writeContext,
} from './testing/actions-context.js';

const OTHER_STAFF = '00000000-0000-4000-8000-0000000000a2';

const base = {
  service_ids: [SERVICE_ID],
  start_at: '2026-12-23T13:00',
  staff_ids: [STAFF_ID],
  expected_total: '50.00',
  client_id: CLIENT_ID,
  notify_client: true,
};

function setup(booking = visit(), created = true) {
  const commands = {
    createManualOutcome: vi.fn(async () => ({ booking, created })),
  };
  const notifications = {
    expectedNotice: vi.fn(async () => ({
      type: BookingClientNoticeType.CREATED,
      sendAt: new Date('2026-12-22T12:02:00Z'),
      channel: ClientNoticeChannel.TELEGRAM,
      email: false,
    })),
  };
  const bookings = { versionOf: vi.fn(async () => 1) };
  const calendarView = {
    getManualAvailableSlots: vi.fn(async () => [
      {
        date: '2026-12-23',
        slots: [{ time: '14:00' }, { time: '14:30' }],
      },
    ]),
  };
  const access = bookingAccess();
  const phones = {
    reach: vi.fn(async () => ({ all: false, locationIds: [], staffIds: [] })),
    mayTry: vi.fn(async () => true),
  };
  const tool = new CreateBookingTool(
    commands as never,
    access,
    notifications as never,
    actionSupport(bookings),
    new CreateBookingRefusals(access, new FreeStarts(calendarView as never)),
    {
      forBooking: async () => ({
        startAt: new Date('2026-12-23T10:00:00Z'),
        staffId: STAFF_ID,
      }),
    } as never,
    phones as never,
  );
  return { tool, commands, notifications, calendarView, phones };
}

describe('CreateBookingTool', () => {
  it('sends the dialog request with the staff and total the model saw', async () => {
    const { tool, commands } = setup();
    const result = await tool.run(tool.input.parse(base), writeContext());
    expect(commands.createManualOutcome).toHaveBeenCalledWith(
      LOCATION_ID,
      expect.objectContaining({
        serviceIds: [SERVICE_ID],
        startAt: '2026-12-23T13:00:00',
        preferredStaffIds: [STAFF_ID],
        expectedTotal: '50.00',
        clientId: CLIENT_ID,
        notifyClient: true,
        idempotencyKey: expect.stringMatching(/^[0-9a-f-]{36}$/),
      }),
      { id: 'user-1', name: 'Пользователь', role: 'OWNER' },
      { ownStaffId: undefined, canOverridePrice: false, canAdjustStock: false },
    );
    const lines = result.text.replace(/\u00a0/g, ' ').split('\n');
    expect(lines[0]).toBe('Записано.');
    expect(lines[1]).toContain('[booking_id=');
    expect(lines[1]).toContain('version=1');
    expect(lines[2]).toBe(
      'Клиент получит уведомление о записи через пару минут: в Telegram-боте салона.',
    );
    expect(result.targetId).toBeDefined();
  });

  it('gives a repeated call today the same key, another day a new one', async () => {
    const { tool, commands } = setup();
    const input = tool.input.parse(base);
    await tool.run(input, writeContext());
    await tool.run(input, writeContext());
    await tool.run(
      input,
      writeContext(undefined, { now: new Date('2026-12-23T12:00:00Z') }),
    );
    const keys = commands.createManualOutcome.mock.calls.map(
      (call) =>
        (call as unknown as [string, { idempotencyKey: string }])[1]
          .idempotencyKey,
    );
    expect(keys[0]).toBe(keys[1]);
    expect(keys[2]).not.toBe(keys[0]);
  });

  it('answers a retry with the booking made before, without a notice', async () => {
    const { tool, notifications } = setup(visit(), false);
    const result = await tool.run(tool.input.parse(base), writeContext());
    expect(result.text).toMatch(/^Запись уже есть\./);
    expect(result.text).toContain('второй не будет');
    expect(notifications.expectedNotice).not.toHaveBeenCalled();
  });

  it('refuses a retry of a booking cancelled since', async () => {
    const { tool } = setup(visit({ status: BookingStatus.CANCELLED }), false);
    const result = await tool.run(tool.input.parse(base), writeContext());
    expect(result.isError).toBe(true);
    expect(result.text).toContain('уже создавалась сегодня и отменена');
  });

  it.each([
    ['a visit', base],
    ['a class', { group_session_id: SERVICE_ID, client_id: CLIENT_ID }],
  ])('never writes %s of the past', async (_, value) => {
    const { tool, commands } = setup();
    const late = { now: new Date('2026-12-23T10:00:00Z') };
    const input = tool.input.parse(value);
    const result = await tool.run(input, writeContext(undefined, late));
    expect(result.errorCode).toBe('BOOKING_TIME_PASSED');
    expect(commands.createManualOutcome).not.toHaveBeenCalled();
    expect(
      await tool.preview(input, writeContext(undefined, late)),
    ).toMatchObject({ refusal: { errorCode: 'BOOKING_TIME_PASSED' } });
  });

  it('books a group class by its session only', async () => {
    const { tool, commands } = setup();
    await tool.run(
      tool.input.parse({
        group_session_id: SERVICE_ID,
        first_name: 'Ольга',
        phone: '+375 29 123-45-67',
      }),
      writeContext(),
    );
    const [, dto] = commands.createManualOutcome.mock.calls[0] as unknown as [
      string,
      Record<string, unknown>,
    ];
    expect(dto).toMatchObject({
      groupSessionId: SERVICE_ID,
      firstName: 'Ольга',
      phone: '+375291234567',
    });
    expect(dto.serviceIds).toBeUndefined();
    expect(dto.expectedTotal).toBeUndefined();
  });

  it.each([
    [{ start_at: '2026-12-23T13:00', staff_ids: [STAFF_ID] }, false],
    [{ start_at: '2026-12-23T12:00', staff_ids: [STAFF_ID] }, true],
    [{ start_at: '2026-12-23T13:00', staff_ids: [OTHER_STAFF] }, true],
  ])('books a class only as the person saw it: %j', async (seen, isMoved) => {
    const { tool, commands } = setup();
    const result = await tool.run(
      tool.input.parse({
        group_session_id: SERVICE_ID,
        client_id: CLIENT_ID,
        ...seen,
      }),
      writeContext(),
    );
    expect(result.errorCode).toBe(isMoved ? 'GROUP_SESSION_MOVED' : undefined);
    expect(commands.createManualOutcome).toHaveBeenCalledTimes(isMoved ? 0 : 1);
  });

  it.each([
    [{ ...base, group_session_id: SERVICE_ID }, 'service_ids'],
    [{ ...base, expected_total: undefined }, 'expected_total'],
    [{ ...base, staff_ids: [STAFF_ID, OTHER_STAFF] }, 'staff_ids'],
    [{ ...base, client_id: undefined, first_name: 'Ольга' }, 'client_id'],
    [
      { ...base, client_id: undefined, first_name: 'Ольга', phone: '123' },
      'phone',
    ],
  ])('rejects an incomplete request: %o', (value, field) => {
    const { tool } = setup();
    const parsed = tool.input.safeParse(value);
    expect(parsed.success).toBe(false);
    expect(parsed.error?.issues.map((issue) => issue.path[0])).toContain(field);
  });

  it('tells a higher price and creates nothing', async () => {
    const { tool, commands } = setup();
    commands.createManualOutcome.mockRejectedValueOnce(
      new AppException(ErrorCode.PRICE_CHANGED, HttpStatus.CONFLICT, {
        expectedTotal: '50.00',
        total: '55.00',
        items: [
          {
            serviceId: SERVICE_ID,
            serviceTitle: 'Стрижка',
            staffId: STAFF_ID,
            staffName: 'Мария',
            price: '55.00',
          },
        ],
        promoCode: null,
      }),
    );
    const result = await tool.run(tool.input.parse(base), writeContext());
    expect(result).toMatchObject({ isError: true, errorCode: 'PRICE_CHANGED' });
    expect(result.text.replace(/\u00a0/g, ' ')).toBe(
      `Цена изменилась: было 50,00 BYN, сейчас 55,00 BYN. Скажите клиенту новую цену и, если подходит, повторите с expected_total=55.00 staff_ids=${STAFF_ID}.`,
    );
  });

  it('names the other staff member when the price changed with them', async () => {
    const { tool, commands } = setup();
    const other = '00000000-0000-4000-8000-0000000000a2';
    commands.createManualOutcome.mockRejectedValueOnce(
      new AppException(ErrorCode.PRICE_CHANGED, HttpStatus.CONFLICT, {
        expectedTotal: '50.00',
        total: '60.00',
        items: [
          {
            serviceId: SERVICE_ID,
            serviceTitle: 'Стрижка',
            staffId: other,
            staffName: 'Иван',
            price: '60.00',
          },
        ],
        promoCode: null,
      }),
    );
    const result = await tool.run(tool.input.parse(base), writeContext());
    expect(result.text.replace(/\u00a0/g, ' ')).toBe(
      `Цена изменилась: было 50,00 BYN, сейчас 60,00 BYN. Сотрудник другой: Стрижка - Иван. Скажите клиенту новую цену и сотрудника и, если подходит, повторите с expected_total=60.00 staff_ids=${other}.`,
    );
  });

  it('tells who is free instead of the staff member the model saw', async () => {
    const { tool, commands } = setup();
    commands.createManualOutcome.mockRejectedValueOnce(
      new AppException(ErrorCode.BOOKING_STAFF_CHANGED, HttpStatus.CONFLICT, {
        expectedTotal: '50.00',
        total: '50.00',
        items: [
          {
            serviceId: SERVICE_ID,
            serviceTitle: 'Стрижка',
            staffId: OTHER_STAFF,
            staffName: 'Иван',
            price: '50.00',
          },
        ],
        promoCode: null,
      }),
    );
    const result = await tool.run(tool.input.parse(base), writeContext());
    expect(result.text).toContain('Свободны: Стрижка - Иван');
    expect(result.text).toContain(
      `staff_ids=${OTHER_STAFF} expected_total=50.00`,
    );
  });

  it('offers free starts of the day when the time is taken', async () => {
    const { tool, commands, calendarView } = setup();
    commands.createManualOutcome.mockRejectedValueOnce(
      new AppException(ErrorCode.BOOKING_SLOT_UNAVAILABLE, HttpStatus.CONFLICT),
    );
    const result = await tool.run(tool.input.parse(base), writeContext());
    expect(calendarView.getManualAvailableSlots).toHaveBeenCalledWith(
      LOCATION_ID,
      expect.objectContaining({
        serviceIds: [SERVICE_ID],
        from: '2026-12-23',
        to: '2026-12-23',
      }),
      undefined,
    );
    expect(result.text).toBe(
      '13:00 уже занято. Ближайшее свободное: 14:00, 14:30. Сотрудника и цену для записи даст find_free_slots.',
    );
  });

  it('passes other domain errors to the executor', async () => {
    const { tool, commands } = setup();
    const error = new AppException(
      ErrorCode.GROUP_SESSION_FULL,
      HttpStatus.CONFLICT,
    );
    commands.createManualOutcome.mockRejectedValueOnce(error);
    await expect(tool.run(tool.input.parse(base), writeContext())).rejects.toBe(
      error,
    );
  });
});
