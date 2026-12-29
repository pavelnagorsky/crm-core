import {
  CalendarEventRepeatType,
  ReviewStatus,
  StaffStatus,
} from '@prisma/client';
import { HttpStatus } from '@nestjs/common';
import { AppException } from '../../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';
import { testLinks } from '../../testing/test-links.js';
import { ACTIONS_ERROR_MESSAGES } from './actions-error-messages.js';
import { BlockTimeTool } from './block-time.tool.js';
import { ReplyToReviewTool } from './reply-to-review.tool.js';
import { ClosedTime } from '../../services/closed-time.service.js';
import { UnblockTimeTool } from './unblock-time.tool.js';
import {
  LOCATION_ID,
  STAFF_ID,
  writeContext,
  blockAccess,
} from './testing/actions-context.js';

const BLOCK_ID = '00000000-0000-4000-8000-0000000000b1';
const REVIEW_ID = '00000000-0000-4000-8000-0000000000f1';

function block(overrides: Record<string, unknown> = {}) {
  return {
    type: 'BLOCK',
    entityId: BLOCK_ID,
    staffId: STAFF_ID,
    staffName: 'Мария',
    date: '2026-12-23',
    startTime: '14:00',
    endTime: '15:00',
    title: 'Обед',
    repeating: false,
    ...overrides,
  };
}

function setup(
  events: object[] = [],
  conflicts = { items: [], total: 0, sessionTotal: 0 },
  endDateTime = new Date('2026-12-23T12:00:00.000Z'),
) {
  const calendar = {
    create: vi.fn(async () => [{ id: BLOCK_ID }]),
    delete: vi.fn(async () => undefined),
    findInLocation: vi.fn(async () => ({
      id: BLOCK_ID,
      staffId: STAFF_ID,
      endDateTime,
    })),
  };
  const calendarView = {
    getCalendar: vi.fn(async () => ({ events })),
    blockConflicts: vi.fn(async () => ({
      bookingIds: [],
      sessions: [],
      ...conflicts,
    })),
  };
  const staff = {
    listInLocation: vi.fn(async () => [
      { id: STAFF_ID, name: 'Мария', status: StaffStatus.ACTIVE },
    ]),
  };
  const blocks = new ClosedTime(
    calendarView as never,
    calendar as never,
    staff as never,
  );
  return {
    calendar,
    calendarView,
    blockTime: new BlockTimeTool(
      calendar as never,
      calendarView as never,
      blocks,
      blockAccess(),
      testLinks(),
    ),
    unblockTime: new UnblockTimeTool(
      calendar as never,
      blocks,
      blockAccess(),
      testLinks(),
    ),
  };
}

const closing = {
  staff_id: STAFF_ID,
  start_at: '2026-12-23T14:00',
  end_at: '2026-12-23T15:00',
  reason: 'Обед',
};

describe('block_time', () => {
  it('closes free time of one staff member once', async () => {
    const { blockTime, calendar, calendarView } = setup();
    const result = await blockTime.run(
      blockTime.input.parse(closing),
      writeContext(),
    );
    const block = {
      startDateTime: '2026-12-23T14:00:00',
      endDateTime: '2026-12-23T15:00:00',
      staffIds: [STAFF_ID],
      repeatType: CalendarEventRepeatType.NONE,
    };
    expect(calendarView.blockConflicts).toHaveBeenCalledWith(
      LOCATION_ID,
      expect.objectContaining(block),
    );
    expect(calendar.create).toHaveBeenCalledWith(
      LOCATION_ID,
      expect.objectContaining({ ...block, reason: 'Обед' }),
      expect.objectContaining({ id: 'user-1' }),
    );
    expect(result.text.split('\n')[0]).toBe(
      `Время закрыто: Мария, 23 декабря, 14:00-15:00, «Обед». [block_id=${BLOCK_ID} date=2026-12-23]`,
    );
    expect(result.targetId).toBe(BLOCK_ID);
  });

  it('returns the same block instead of a second one', async () => {
    const { blockTime, calendar } = setup([block()]);
    const result = await blockTime.run(
      blockTime.input.parse(closing),
      writeContext(),
    );
    expect(calendar.create).not.toHaveBeenCalled();
    expect(result.text).toContain('Это время уже закрыто');
    expect(result.text).toContain(`block_id=${BLOCK_ID}`);
  });

  it('keeps bookings safe: names them and closes only with their number', async () => {
    const conflicts = {
      items: [
        {
          bookingId: 'b-1',
          startAt: new Date('2026-12-23T11:30:00Z'),
          clientName: 'Анна Ковалёва',
        },
      ],
      total: 1,
      sessionTotal: 0,
    };
    const { blockTime, calendar } = setup([], conflicts as never);
    const refused = await blockTime.run(
      blockTime.input.parse(closing),
      writeContext(),
    );
    expect(refused).toMatchObject({
      isError: true,
      errorCode: 'BLOCK_HAS_BOOKINGS',
    });
    expect(refused.text).toContain(
      'Записи внутри: 14:30 Анна Ковалёва [booking_id=b-1].',
    );
    expect(calendar.create).not.toHaveBeenCalled();

    const kept = await blockTime.run(
      blockTime.input.parse({ ...closing, bookings_inside: 2 }),
      writeContext(),
    );
    expect(calendar.create).toHaveBeenCalled();
    expect(kept.text).toContain('Внутри остались записи: 1.');
  });

  it('refuses staff of another location', async () => {
    const { blockTime } = setup();
    const result = await blockTime.run(
      blockTime.input.parse({ ...closing, staff_id: BLOCK_ID }),
      writeContext(),
    );
    expect(result.errorCode).toBe('STAFF_NOT_FOUND');
  });

  it.each([
    [{ ...closing, end_at: '2026-12-24T10:00' }],
    [{ ...closing, end_at: '2026-12-23T13:00' }],
  ])('needs an end later on the same day', (value) => {
    const { blockTime } = setup();
    expect(blockTime.input.safeParse(value).success).toBe(false);
  });
});

describe('unblock_time', () => {
  const opening = { block_id: BLOCK_ID, date: '2026-12-23' };

  it('deletes a single block', async () => {
    const { unblockTime, calendar } = setup([block()]);
    const result = await unblockTime.run(
      unblockTime.input.parse(opening),
      writeContext(),
    );
    expect(calendar.delete).toHaveBeenCalledWith(
      LOCATION_ID,
      BLOCK_ID,
      expect.objectContaining({ thisOnly: false }),
      expect.objectContaining({ id: 'user-1' }),
    );
    expect(result.text.split('\n')[0]).toBe(
      'Время открыто: Мария, 23 декабря, 14:00-15:00.',
    );
  });

  it('opens one day of a repeating block', async () => {
    const { unblockTime, calendar } = setup([block({ repeating: true })]);
    const result = await unblockTime.run(
      unblockTime.input.parse(opening),
      writeContext(),
    );
    expect(calendar.delete).toHaveBeenCalledWith(
      LOCATION_ID,
      BLOCK_ID,
      expect.objectContaining({ thisOnly: true, occurrenceDate: '2026-12-23' }),
      expect.anything(),
    );
    expect(result.text).toContain('открыт только этот день');
  });

  it('leaves a block of the whole location to the cabinet', async () => {
    const { unblockTime, calendar } = setup();
    calendar.findInLocation.mockResolvedValueOnce({
      id: BLOCK_ID,
      staffId: null,
    } as never);
    const result = await unblockTime.run(
      unblockTime.input.parse(opening),
      writeContext(),
    );
    expect(result.errorCode).toBe('BLOCK_OF_LOCATION');
    expect(calendar.delete).not.toHaveBeenCalled();
  });

  it('leaves a block over several days to the cabinet, on any of its days', async () => {
    const { unblockTime, calendar } = setup(
      [block({ date: '2026-12-22', startTime: '10:00', endTime: '18:00' })],
      undefined,
      new Date('2026-12-25T15:00:00.000Z'),
    );
    const result = await unblockTime.run(
      unblockTime.input.parse(opening),
      writeContext(),
    );
    expect(result.errorCode).toBe('BLOCK_SPANS_DAYS');
    expect(result.text).toContain(
      'с 22 декабря 10:00 до 25 декабря 18:00 «Обед»',
    );
    expect(calendar.delete).not.toHaveBeenCalled();
  });

  it('refuses a day the block does not close', async () => {
    const { unblockTime, calendar } = setup([]);
    const result = await unblockTime.run(
      unblockTime.input.parse(opening),
      writeContext(),
    );
    expect(result.errorCode).toBe('BLOCK_NOT_ON_DAY');
    expect(calendar.delete).not.toHaveBeenCalled();
  });
});

describe('reply_to_review', () => {
  function reviews(
    replyText: string | null,
    status: ReviewStatus = ReviewStatus.PUBLISHED,
  ) {
    const facade = {
      saveFirstReply: vi.fn(async (_l: string, _i: string, text: string) => {
        if (replyText !== null && replyText !== text)
          throw new AppException(
            ErrorCode.REVIEW_ALREADY_REPLIED,
            HttpStatus.CONFLICT,
          );
        return { id: REVIEW_ID, replyText: text, status };
      }),
    };
    return {
      facade,
      tool: new ReplyToReviewTool(facade as never, testLinks()),
    };
  }

  it('replies to a review without a reply', async () => {
    const { facade, tool } = reviews(null);
    const result = await tool.run(
      tool.input.parse({
        review_id: REVIEW_ID,
        text: ' Спасибо, ждём вас снова. ',
      }),
      writeContext(),
    );
    expect(facade.saveFirstReply).toHaveBeenCalledWith(
      LOCATION_ID,
      REVIEW_ID,
      'Спасибо, ждём вас снова.',
      expect.objectContaining({ id: 'user-1' }),
    );
    expect(result.text).toContain(
      'Ответ сохранён: «Спасибо, ждём вас снова.».',
    );
    expect(result.text).toContain('на странице онлайн-записи');
  });

  it('leaves another reply to the domain refusal, never replaces it', async () => {
    const { tool } = reviews('Спасибо!');
    await expect(
      tool.run(
        tool.input.parse({ review_id: REVIEW_ID, text: 'Другой ответ' }),
        writeContext(),
      ),
    ).rejects.toMatchObject({ errorCode: 'REVIEW_ALREADY_REPLIED' });
    expect(ACTIONS_ERROR_MESSAGES.REVIEW_ALREADY_REPLIED.text).toContain(
      'Он не заменён',
    );
  });

  it('answers a retry of the same reply as saved', async () => {
    const { tool } = reviews('Спасибо!');
    const result = await tool.run(
      tool.input.parse({ review_id: REVIEW_ID, text: 'Спасибо!' }),
      writeContext(),
    );
    expect(result.text).toContain('Ответ сохранён: «Спасибо!».');
  });

  it('says a reply to a hidden review stays in the cabinet', async () => {
    const { tool } = reviews(null, ReviewStatus.HIDDEN);
    const result = await tool.run(
      tool.input.parse({ review_id: REVIEW_ID, text: 'Спасибо' }),
      writeContext(),
    );
    expect(result.text).toContain('видно только в кабинете');
  });
});
