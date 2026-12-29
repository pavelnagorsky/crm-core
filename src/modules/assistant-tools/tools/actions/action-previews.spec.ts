import { HttpStatus } from '@nestjs/common';
import {
  BookingClientNoticeType,
  BookingStatus,
  BusinessRole,
  Prisma,
  ReviewStatus,
  StaffStatus,
} from '@prisma/client';
import { ClientNoticeChannel } from '../../../client-notifications/enums/client-notice-channel.enum.js';
import { confirmationIsTold } from '../../../client-notifications/rules/booking-notice.rules.js';
import { AppException } from '../../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';
import { ToolPreviewResult } from '../../interfaces/tool-preview.interface.js';
import { ClosedTime } from '../../services/closed-time.service.js';
import { testLinks } from '../../testing/test-links.js';
import { BlockTimeTool } from './block-time.tool.js';
import { CancelBookingTool } from './cancel-booking.tool.js';
import { ConfirmBookingTool } from './confirm-booking.tool.js';
import { CreateBookingRefusals } from './create-booking-refusals.js';
import { CreateBookingTool } from './create-booking.tool.js';
import { FreeStarts } from './free-starts.js';
import { MoveBookingTool } from './move-booking.tool.js';
import { ReplyToReviewTool } from './reply-to-review.tool.js';
import {
  BOOKING_ID,
  CLIENT_ID,
  LOCATION_ID,
  SERVICE_ID,
  STAFF_ID,
  actionSupport,
  bookingAccess,
  visit,
  writeContext,
  blockAccess,
} from './testing/actions-context.js';
import { UnblockTimeTool } from './unblock-time.tool.js';

const BLOCK_ID = '00000000-0000-4000-8000-0000000000b1';
const REVIEW_ID = '00000000-0000-4000-8000-0000000000f1';
const ref = { booking_id: BOOKING_ID, version: 4 };

/** Everything an action could write with: a preview touches none of it. */
const writes = () => ({
  update: vi.fn(),
  updateStatus: vi.fn(),
  cancel: vi.fn(),
  create: vi.fn(),
  delete: vi.fn(),
  createManualOutcome: vi.fn(),
  saveFirstReply: vi.fn(),
});

function setup(
  options: {
    current?: ReturnType<typeof visit>;
    taken?: boolean;
    reachable?: boolean;
    newClient?: boolean;
    refused?: AppException;
    visitsInside?: number;
    repeating?: boolean;
  } = {},
) {
  const current = options.current ?? visit();
  const written = writes();
  const bookings = {
    ...written,
    findByIdInLocation: async () => current,
    versionOf: async () => 5,
    draftUpdate: async () =>
      visit({
        startAt: new Date('2026-12-23T13:00:00Z'),
        endAt: new Date('2026-12-23T14:00:00Z'),
      }),
    draftStatus: () => visit({ status: BookingStatus.CONFIRMED }),
    draftCancel: () => visit({ status: BookingStatus.CANCELLED }),
  };
  const notifications = {
    knownBooking: async () => ({ status: BookingStatus.CONFIRMED }),
    expectedNotice: async (known: unknown) =>
      options.reachable === false
        ? null
        : {
            type: known
              ? BookingClientNoticeType.RESCHEDULED
              : BookingClientNoticeType.CREATED,
            sendAt: new Date('2026-12-22T12:02:00Z'),
            channel: ClientNoticeChannel.SMS,
            email: false,
          },
    confirmationIsTold,
    confirmationChannel: async () => ClientNoticeChannel.SMS,
  };
  const calendar = {
    ...written,
    findUnavailableSlot: vi.fn(async (_: string, items: unknown[]) =>
      options.taken ? items[0] : null,
    ),
    findInLocation: async () => ({
      id: BLOCK_ID,
      staffId: STAFF_ID,
      endDateTime: new Date('2026-12-23T12:00:00Z'),
    }),
  };
  const calendarView = {
    getManualAvailableSlots: async () => [
      { date: '2026-12-23', slots: [{ time: '16:00' }] },
    ],
    getCalendar: async () => ({
      events: [
        {
          type: 'BLOCK',
          entityId: BLOCK_ID,
          staffId: STAFF_ID,
          staffName: 'Мария',
          date: '2026-12-23',
          startTime: '14:00',
          endTime: '15:00',
          repeating: options.repeating ?? false,
        },
      ],
    }),
    blockConflicts: async () => ({
      items: [],
      total: options.visitsInside ?? 0,
      sessionTotal: 0,
    }),
  };
  const reviews = {
    ...written,
    findUnanswered: async () => ({
      rating: 5,
      text: 'Спасибо!',
      authorFirstName: 'Анна',
      authorLastName: null,
      status: ReviewStatus.PUBLISHED,
    }),
  };
  const draft = {
    client: {
      id: options.newClient ? null : CLIENT_ID,
      firstName: 'Анна',
      lastName: 'Ковалёва',
    },
    startAt: new Date('2026-12-23T10:00:00Z'),
    endAt: new Date('2026-12-23T11:00:00Z'),
    items: [
      {
        serviceId: SERVICE_ID,
        serviceTitle: 'Маникюр',
        staffId: STAFF_ID,
        staffName: 'Мария',
        customPrice: null,
        chargedPrice: new Prisma.Decimal('50'),
        abonementAccountId: null,
      },
    ],
    total: '50.00',
  };
  const draftManual = vi.fn(async () => {
    if (options.refused) throw options.refused;
    return draft;
  });
  const access = bookingAccess();
  const support = actionSupport(bookings);
  const starts = new FreeStarts(calendarView as never);
  const closed = new ClosedTime(
    calendarView as never,
    calendar as never,
    {
      listInLocation: async () => [
        { id: STAFF_ID, name: 'Мария', status: StaffStatus.ACTIVE },
      ],
    } as never,
  );
  const tools = {
    create: new CreateBookingTool(
      { ...written, draftManual } as never,
      access,
      notifications as never,
      support,
      new CreateBookingRefusals(access, starts),
      { forBooking: async () => ({ startAt: draft.startAt }) } as never,
      { reach: async () => ({}), mayTry: async () => true } as never,
    ),
    move: new MoveBookingTool(
      bookings as never,
      access,
      notifications as never,
      calendar as never,
      support,
      starts,
    ),
    confirm: new ConfirmBookingTool(
      bookings as never,
      access,
      support,
      notifications as never,
    ),
    cancel: new CancelBookingTool(
      bookings as never,
      access,
      notifications as never,
      support,
    ),
    block: new BlockTimeTool(
      calendar as never,
      calendarView as never,
      closed,
      blockAccess(),
      testLinks(),
    ),
    unblock: new UnblockTimeTool(
      calendar as never,
      closed,
      blockAccess(),
      testLinks(),
    ),
    reply: new ReplyToReviewTool(reviews as never, testLinks()),
  };
  const preview = async (
    name: keyof typeof tools,
    input: object,
    role: BusinessRole = BusinessRole.OWNER,
  ): Promise<ToolPreviewResult> => {
    const tool = tools[name];
    const result = await tool.preview(
      tool.input.parse(input) as never,
      writeContext(role),
    );
    for (const write of Object.values(written))
      expect(write).not.toHaveBeenCalled();
    return result;
  };
  return { preview, draftManual, calendar };
}

const booking = {
  service_ids: [SERVICE_ID],
  start_at: '2026-12-23T13:00',
  staff_ids: [STAFF_ID],
  expected_total: '50.00',
  client_id: CLIENT_ID,
};

describe('previews of the actions', () => {
  it('create_booking: who, when, what and for how much', async () => {
    const result = await setup().preview('create', booking);
    expect(result).toMatchObject({
      preview: {
        titles: { ask: 'Записать?' },
        subject: 'Анна Ковалёва',
        when: 'Среда, 23 декабря · 13:00-14:00',
        lines: ['Маникюр', 'Мария, 50,00\u00a0BYN'],
        confirm: [{ label: 'Записать', danger: false }],
        other: 'Другое время',
      },
    });
  });

  it('create_booking: the press writes what was shown', async () => {
    const result = await setup().preview('create', booking);
    expect(result).toMatchObject({
      pinned: {
        expected_total: '50.00',
        start_at: '2026-12-23T13:00',
        staff_ids: [STAFF_ID],
      },
    });
  });

  it('create_booking: what was shown is a right input again, for a class too', async () => {
    const { preview } = setup();
    const seat = { group_session_id: SERVICE_ID, client_id: CLIENT_ID };
    for (const input of [booking, seat]) {
      const result = await preview('create', input);
      const pinned = 'pinned' in result ? result.pinned : null;
      expect(await preview('create', { ...input, ...pinned })).toHaveProperty(
        'preview',
      );
    }
  });

  it('create_booking: promises the client only what will go', async () => {
    expect(await setup().preview('create', booking)).toMatchObject({
      preview: { notice: expect.stringContaining('о записи') as string },
    });
    expect(
      await setup({ reachable: false }).preview('create', booking),
    ).toMatchObject({ preview: { notice: 'Клиенту уведомление не уйдёт.' } });
  });

  it('create_booking: a new client is seen with the number', async () => {
    const typed = {
      ...booking,
      client_id: undefined,
      first_name: 'Анна',
      phone: '+375291234567',
    };
    const known = 'Клиент с этим телефоном уже есть в базе.';
    expect(
      await setup({ newClient: true }).preview('create', typed),
    ).toMatchObject({
      preview: {
        subject: 'Анна Ковалёва, +375291234567',
        lines: expect.not.arrayContaining([known]) as string[],
      },
    });
    expect(await setup().preview('create', typed)).toMatchObject({
      preview: { lines: expect.arrayContaining([known]) as string[] },
    });
  });

  it.each([
    ['a taken time', ErrorCode.BOOKING_SLOT_UNAVAILABLE, undefined],
    [
      'a higher price',
      ErrorCode.PRICE_CHANGED,
      { expectedTotal: '50.00', total: '60.00', items: [] },
    ],
  ])('create_booking: refuses %s', async (_, error, payload) => {
    const refused = new AppException(error, HttpStatus.CONFLICT, payload);
    expect(await setup({ refused }).preview('create', booking)).toMatchObject({
      refusal: { isError: true, errorCode: error.code },
    });
  });

  it('create_booking: a master books only to themselves', async () => {
    const { preview, draftManual } = setup();
    await preview('create', booking, BusinessRole.STAFF);
    expect(draftManual).toHaveBeenCalledWith(
      LOCATION_ID,
      expect.anything(),
      expect.anything(),
      expect.objectContaining({ ownStaffId: STAFF_ID }),
    );
  });

  it('move_booking: what was and what will be', async () => {
    const result = await setup().preview('move', {
      ...ref,
      start_at: '2026-12-23T16:00',
    });
    expect(result).toMatchObject({
      preview: {
        subject: 'Анна Ковалёва',
        when: null,
        changes: [
          { label: 'Было', value: 'Среда, 23 декабря · 13:00-14:00, Мария' },
          { label: 'Станет', value: 'Среда, 23 декабря · 16:00-17:00, Мария' },
        ],
        notice: expect.stringContaining('о переносе') as string,
      },
    });
  });

  it.each([
    { start_at: '2026-12-23T13:00' },
    { staff_id: STAFF_ID },
    { start_at: '2026-12-23T13:00', staff_id: STAFF_ID },
  ])('move_booking: has nothing to move to %j', async (same) => {
    const result = await setup().preview('move', { ...ref, ...same });
    expect(result).toMatchObject({
      refusal: { text: expect.stringContaining('уже на это время') as string },
    });
    expect(result).not.toHaveProperty('refusal.isError');
  });

  it.each([{ start_at: '2026-12-23T15:10' }, { staff_id: SERVICE_ID }])(
    'move_booking: refuses a busy master with the free times: %j',
    async (move) => {
      const result = await setup({ taken: true }).preview('move', {
        ...ref,
        ...move,
      });
      expect(result).toMatchObject({
        refusal: { text: expect.stringContaining('16:00') as string },
      });
    },
  );

  it('move_booking: takes any free minute, not only the round ones', async () => {
    const { preview, calendar } = setup();
    expect(
      await preview('move', { ...ref, start_at: '2026-12-23T15:10' }),
    ).toHaveProperty('preview');
    // The visit does not block itself.
    expect(calendar.findUnavailableSlot).toHaveBeenCalledWith(
      LOCATION_ID,
      [expect.objectContaining({ id: expect.any(String) as string })],
      expect.any(String),
    );
  });

  it('move_booking: never into the past', async () => {
    const result = await setup().preview('move', {
      ...ref,
      start_at: '2026-12-21T15:00',
    });
    expect(result).toMatchObject({
      refusal: { errorCode: 'BOOKING_TIME_PASSED' },
    });
  });

  it('cancel_booking: the person says who cancels', async () => {
    const result = await setup().preview('cancel', ref);
    expect(result).toMatchObject({
      preview: {
        confirm: [
          { danger: true, input: { by_client: true } },
          { danger: true, input: { by_client: false } },
        ],
      },
    });
  });

  it('cancel_booking: shows the reason the client will read', async () => {
    const result = await setup().preview('cancel', {
      ...ref,
      reason: 'Мастер заболел',
    });
    expect(JSON.stringify(result)).toMatch(
      /Причина для клиента: Мастер заболел/,
    );
  });

  it('confirm_booking: only a request', async () => {
    const pending = visit({ status: BookingStatus.PENDING });
    expect(
      await setup({ current: pending }).preview('confirm', ref),
    ).toMatchObject({ preview: { confirm: [{ label: 'Подтвердить' }] } });
    expect(await setup().preview('confirm', ref)).toHaveProperty('refusal');
  });

  it.each(['move', 'cancel', 'confirm'] as const)(
    '%s: refuses an old version',
    async (name) => {
      const result = await setup().preview(name, {
        ...ref,
        version: 3,
        ...(name === 'move' && { start_at: '2026-12-23T16:00' }),
      });
      expect(result).toMatchObject({
        refusal: { errorCode: 'BOOKING_CONCURRENT_UPDATE' },
      });
    },
  );

  const closing = {
    staff_id: STAFF_ID,
    start_at: '2026-12-23T16:00',
    end_at: '2026-12-23T17:00',
  };

  it('block_time: refuses over bookings until the person agreed', async () => {
    const { preview } = setup({ visitsInside: 2 });
    expect(await preview('block', closing)).toMatchObject({
      refusal: { errorCode: 'BLOCK_HAS_BOOKINGS' },
    });
    expect(
      await preview('block', { ...closing, bookings_inside: 2 }),
    ).toMatchObject({
      pinned: { bookings_inside: 2 },
      preview: {
        subject: 'Мария',
        when: 'Среда, 23 декабря · 16:00-17:00',
        lines: [expect.stringContaining('останутся записи: 2') as string],
      },
    });
  });

  it.each([0, 1])(
    'block_time: a visit booked after the card stops the press, %d were there',
    async (shown) => {
      const { preview } = setup({ visitsInside: shown + 1 });
      expect(
        await preview('block', { ...closing, bookings_inside: shown }),
      ).toMatchObject({ refusal: { errorCode: 'BLOCK_HAS_BOOKINGS' } });
    },
  );

  it('unblock_time: opens only the time of the card', async () => {
    const { preview } = setup();
    const input = { block_id: BLOCK_ID, date: '2026-12-23' };
    expect(await preview('unblock', input)).toMatchObject({
      pinned: { time: '14:00-15:00' },
    });
    expect(
      await preview('unblock', { ...input, time: '13:00-15:00' }),
    ).toMatchObject({ refusal: { errorCode: 'BLOCK_CHANGED' } });
  });

  it('unblock_time: says that a repeat opens on one day', async () => {
    const input = { block_id: BLOCK_ID, date: '2026-12-23' };
    expect(
      await setup({ repeating: true }).preview('unblock', input),
    ).toMatchObject({
      preview: {
        subject: 'Мария',
        lines: ['Закрытие повторяется: откроется только этот день.'],
      },
    });
  });

  it('reply_to_review: shows the review and the words of the reply', async () => {
    const result = await setup().preview('reply', {
      review_id: REVIEW_ID,
      text: 'Ждём вас снова',
    });
    expect(result).toMatchObject({
      preview: {
        subject: 'Анна, оценка 5',
        lines: ['Отзыв: «Спасибо!»', 'Ваш ответ:'],
        quote: 'Ждём вас снова',
      },
    });
  });
});
