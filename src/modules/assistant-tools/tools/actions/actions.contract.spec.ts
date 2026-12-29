import {
  BookingClientNoticeType,
  BookingStatus,
  ReviewStatus,
  StaffStatus,
} from '@prisma/client';
import { BookingsController } from '../../../bookings/controllers/bookings.controller.js';
import { CalendarController } from '../../../calendar/api/controllers/calendar.controller.js';
import { ReviewsController } from '../../../reviews/controllers/reviews.controller.js';
import { ReviewsFacade } from '../../../reviews/reviews.facade.js';
import { ClientNoticeChannel } from '../../../client-notifications/enums/client-notice-channel.enum.js';
import { clientNoticeText } from '../../format/client-notice-text.js';
import { testLinks } from '../../testing/test-links.js';
import { BlockTimeTool } from './block-time.tool.js';
import { CancelBookingTool } from './cancel-booking.tool.js';
import { confirmationIsTold } from '../../../client-notifications/rules/booking-notice.rules.js';
import { ManualCreateBookingDto } from '../../../bookings/dto/manual-create-booking.dto.js';
import { validateDto } from '../../../../shared/validation/validate-dto.js';
import { ConfirmBookingTool } from './confirm-booking.tool.js';
import { CreateBookingRefusals } from './create-booking-refusals.js';
import { CreateBookingTool } from './create-booking.tool.js';
import { FreeStarts } from './free-starts.js';
import { MoveBookingTool } from './move-booking.tool.js';
import { ReplyToReviewTool } from './reply-to-review.tool.js';
import { ClosedTime } from '../../services/closed-time.service.js';
import { UnblockTimeTool } from './unblock-time.tool.js';
import {
  BOOKING_ID,
  CLIENT_ID,
  LOCATION,
  LOCATION_ID,
  NOW,
  SERVICE_ID,
  STAFF_ID,
  actionSupport,
  bookingAccess,
  visit,
  writeContext,
  blockAccess,
} from './testing/actions-context.js';

/**
 * Contract of the actions (docs/mcp-tech-plan.md, section 9): the same data through the cabinet route and through the
 * tool reaches the domain with the same arguments, and both answer the same booking version and client notice.
 */
const BLOCK_ID = '00000000-0000-4000-8000-0000000000b1';
const REVIEW_ID = '00000000-0000-4000-8000-0000000000f1';

const NOTICE = {
  type: BookingClientNoticeType.RESCHEDULED,
  sendAt: new Date('2026-12-22T12:02:00Z'),
  channel: ClientNoticeChannel.TELEGRAM,
  email: false,
};

function bookingSetup(current = visit()) {
  const created = visit({ createdAt: new Date(NOW.getTime() + 50) });
  const facade = {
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
  const commands = {
    createManual: vi.fn(async () => created),
    createManualOutcome: vi.fn(async () => ({
      booking: created,
      created: true,
    })),
  };
  const notifications = {
    knownBooking: vi.fn(async () => ({ status: BookingStatus.CONFIRMED })),
    expectedNotice: vi.fn(async () => NOTICE),
    confirmationIsTold: vi.fn(confirmationIsTold),
    confirmationChannel: vi.fn(async () => ClientNoticeChannel.SMS),
  };
  const access = bookingAccess();
  const support = actionSupport(facade);
  const controller = new BookingsController(
    facade as never,
    commands as never,
    {} as never,
    {} as never,
    access,
    {} as never,
    {} as never,
    {} as never,
    notifications as never,
    {} as never,
    {} as never,
    {} as never,
    { updateStatus: facade.updateStatus } as never,
    {} as never,
    {} as never,
  );
  return {
    facade,
    commands,
    notifications,
    controller,
    create: new CreateBookingTool(
      commands as never,
      access,
      notifications as never,
      support,
      new CreateBookingRefusals(access, new FreeStarts({} as never)),
      {} as never,
      { reach: async () => ({}), mayTry: async () => true } as never,
    ),
    move: new MoveBookingTool(
      facade as never,
      access,
      notifications as never,
      {} as never,
      support,
      new FreeStarts({} as never),
    ),
    confirm: new ConfirmBookingTool(
      facade as never,
      access,
      support,
      notifications as never,
    ),
    cancel: new CancelBookingTool(
      facade as never,
      access,
      notifications as never,
      support,
    ),
  };
}

/** The route and the tool called the mock with the same arguments, once each. */
function sameCalls(mock: { mock: { calls: unknown[][] } }) {
  expect(mock.mock.calls).toHaveLength(2);
  expect(mock.mock.calls[1]).toEqual(mock.mock.calls[0]);
}

describe('actions: route and tool contract', () => {
  const ctx = writeContext();

  it('create_booking = POST bookings/manual', async () => {
    const { create, controller, commands, notifications } = bookingSetup();
    const text = (
      await create.run(
        create.input.parse({
          service_ids: [SERVICE_ID],
          start_at: '2026-12-23T13:00',
          staff_ids: [STAFF_ID],
          expected_total: '50.00',
          client_id: CLIENT_ID,
        }),
        ctx,
      )
    ).text;
    // The booking dialog sends the same visit with its own idempotency key.
    const route = await controller.createManual(
      LOCATION_ID,
      validateDto(ManualCreateBookingDto, {
        serviceIds: [SERVICE_ID],
        startAt: '2026-12-23T13:00:00',
        preferredStaffIds: [STAFF_ID],
        expectedTotal: '50.00',
        clientId: CLIENT_ID,
        notifyClient: true,
        idempotencyKey: '7f1d2c3b-4a5e-4f60-8a7b-9c0d1e2f3a4b',
      }),
      ctx.user,
    );
    const [tool] = commands.createManualOutcome.mock.calls as unknown as [
      unknown[],
    ];
    const [cabinet] = commands.createManual.mock.calls as unknown as [
      unknown[],
    ];
    const withoutKey = (dto: unknown) => ({
      ...(dto as object),
      idempotencyKey: undefined,
    });
    expect(tool[0]).toBe(cabinet[0]);
    expect(withoutKey(tool[1])).toEqual(withoutKey(cabinet[1]));
    expect(tool[2]).toEqual(cabinet[2]);
    // The price and stock flags only act on custom prices and products, which a tool never sends: a tool passes them
    // off, as the plan fixes.
    expect(tool[3]).toEqual({
      ownStaffId: (cabinet[3] as { ownStaffId?: string }).ownStaffId,
      canOverridePrice: false,
      canAdjustStock: false,
    });
    sameCalls(notifications.expectedNotice);
    expect(text).toContain(`version=${route.responseValue!.version}`);
    expect(route.responseValue!.clientNotice?.type).toBe(NOTICE.type);
    expect(text).toContain(clientNoticeText(NOTICE, LOCATION.timezone, NOW));
  });

  it('move_booking = PUT bookings/:id', async () => {
    const { move, controller, facade, notifications } = bookingSetup();
    const text = (
      await move.run(
        move.input.parse({
          booking_id: BOOKING_ID,
          version: 4,
          start_at: '2026-12-23T15:00',
        }),
        ctx,
      )
    ).text;
    const route = await controller.update(
      LOCATION_ID,
      BOOKING_ID,
      { expectedVersion: 4, startAt: '2026-12-23T15:00:00' } as never,
      ctx.user,
    );
    sameCalls(facade.update);
    sameCalls(notifications.knownBooking);
    sameCalls(notifications.expectedNotice);
    expect(text).toContain(`version=${route.responseValue!.version}`);
    expect(text).toContain(clientNoticeText(NOTICE, LOCATION.timezone, NOW));
  });

  it('confirm_booking = PATCH bookings/:id/status', async () => {
    const { confirm, controller, facade, notifications } = bookingSetup(
      visit({ status: BookingStatus.PENDING }),
    );
    const text = (
      await confirm.run(
        confirm.input.parse({ booking_id: BOOKING_ID, version: 4 }),
        ctx,
      )
    ).text;
    const route = await controller.updateStatus(
      LOCATION_ID,
      BOOKING_ID,
      { expectedVersion: 4, status: BookingStatus.CONFIRMED } as never,
      ctx.user,
    );
    sameCalls(facade.updateStatus);
    expect(text).toContain(`version=${route.responseValue!.version}`);
    // The route tells the client through BookingEventsSubscriber by this rule; the tool answers by the same one.
    expect(notifications.confirmationIsTold).toHaveBeenCalledWith(
      BookingStatus.PENDING,
      expect.objectContaining({ status: BookingStatus.CONFIRMED }),
      NOW,
    );
    expect(text).toContain('Клиент получит подтверждение по SMS.');
  });

  it('cancel_booking = POST bookings/:id/cancel', async () => {
    const { cancel, controller, facade, notifications } = bookingSetup();
    const text = (
      await cancel.run(
        cancel.input.parse({
          booking_id: BOOKING_ID,
          version: 4,
          reason: 'Заболела',
        }),
        ctx,
      )
    ).text;
    const route = await controller.cancel(
      LOCATION_ID,
      BOOKING_ID,
      { expectedVersion: 4, reason: 'Заболела', initiator: 'SALON' } as never,
      ctx.user,
    );
    sameCalls(facade.cancel);
    sameCalls(notifications.knownBooking);
    sameCalls(notifications.expectedNotice);
    expect(text).toContain(`version=${route.responseValue!.version}`);
    expect(text).toContain(clientNoticeText(NOTICE, LOCATION.timezone, NOW));
  });

  describe('calendar blocks', () => {
    function calendarSetup(events: object[] = []) {
      const calendar = {
        create: vi.fn(async () => [
          {
            id: BLOCK_ID,
            startDateTime: new Date('2026-12-23T11:00:00Z'),
            endDateTime: new Date('2026-12-23T12:00:00Z'),
            repeatUntil: null,
          },
        ]),
        delete: vi.fn(async () => undefined),
        findInLocation: vi.fn(async () => ({
          id: BLOCK_ID,
          staffId: STAFF_ID,
          endDateTime: new Date('2026-12-23T12:00:00Z'),
        })),
      };
      const calendarView = {
        getCalendar: vi.fn(async () => ({ events })),
        blockConflicts: vi.fn(async () => ({
          items: [],
          total: 0,
          bookingIds: [],
          sessions: [],
          sessionTotal: 0,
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
        controller: new CalendarController(
          calendar as never,
          calendarView as never,
          {} as never,
          blockAccess(),
          {} as never,
        ),
        block: new BlockTimeTool(
          calendar as never,
          calendarView as never,
          blocks,
          blockAccess(),
          testLinks(),
        ),
        unblock: new UnblockTimeTool(
          calendar as never,
          blocks,
          blockAccess(),
          testLinks(),
        ),
      };
    }

    it('block_time = POST calendar', async () => {
      const { block, controller, calendar } = calendarSetup();
      await block.run(
        block.input.parse({
          staff_id: STAFF_ID,
          start_at: '2026-12-23T14:00',
          end_at: '2026-12-23T15:00',
          reason: 'Обед',
        }),
        ctx,
      );
      await controller.create(
        LOCATION_ID,
        {
          startDateTime: '2026-12-23T14:00:00',
          endDateTime: '2026-12-23T15:00:00',
          staffIds: [STAFF_ID],
          repeatType: 'NONE',
          reason: 'Обед',
        } as never,
        ctx.user,
      );
      sameCalls(calendar.create);
    });

    it('unblock_time = DELETE calendar/:id?thisOnly', async () => {
      const { unblock, controller, calendar } = calendarSetup([
        {
          type: 'BLOCK',
          entityId: BLOCK_ID,
          staffId: STAFF_ID,
          date: '2026-12-23',
          startTime: '14:00',
          endTime: '15:00',
          repeating: true,
        },
      ]);
      await unblock.run(
        unblock.input.parse({ block_id: BLOCK_ID, date: '2026-12-23' }),
        ctx,
      );
      await controller.delete(
        LOCATION_ID,
        BLOCK_ID,
        { thisOnly: true, occurrenceDate: '2026-12-23' } as never,
        ctx.user,
      );
      sameCalls(calendar.delete);
    });
  });

  // The route replaces a reply, the tool writes only the first: the same arguments reach moderation.
  it('reply_to_review = PUT reviews/:id/reply on a review without a reply', async () => {
    const review = {
      id: REVIEW_ID,
      locationId: LOCATION_ID,
      rating: 5,
      text: 'Отлично',
      status: ReviewStatus.PUBLISHED,
      replyText: null,
      staff: [],
      visit: null,
      reviewedAt: NOW,
    };
    const moderation = {
      saveReply: vi.fn(async () => ({ ...review, replyText: 'Спасибо' })),
      saveFirstReply: vi.fn(async () => ({ ...review, replyText: 'Спасибо' })),
    };
    const tool = new ReplyToReviewTool(
      new ReviewsFacade(
        {} as never,
        {} as never,
        {} as never,
        moderation as never,
      ),
      testLinks(),
    );
    const controller = new ReviewsController(moderation as never, {} as never);
    await tool.run(
      tool.input.parse({ review_id: REVIEW_ID, text: 'Спасибо' }),
      ctx,
    );
    await controller.saveReply(
      LOCATION_ID,
      REVIEW_ID,
      { text: 'Спасибо' },
      ctx.user,
    );
    expect(moderation.saveFirstReply.mock.calls).toEqual(
      moderation.saveReply.mock.calls,
    );
  });
});
