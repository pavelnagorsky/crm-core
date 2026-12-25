import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { Claim } from '../../../access/enums/claim.enum.js';
import { hasPermission } from '../../../access/utils/assert-permission.js';
import { Write } from '../../../access/utils/permission.js';
import { auditActorFromToken } from '../../../audit/utils/audit-actor-from-token.js';
import { BookingsFacade } from '../../../bookings/bookings.facade.js';
import { StaffUpdateBookingDto } from '../../../bookings/dto/staff-booking-versioned.dto.js';
import { BookingStatus, Location } from '@prisma/client';
import { BookingWithItems } from '../../../bookings/interfaces/booking-with-items.interface.js';
import { atShownVersion } from '../../../bookings/rules/at-shown-version.rules.js';
import { BookingAccessService } from '../../../bookings/services/booking-access.service.js';
import { CalendarFacade } from '../../../calendar/calendar.facade.js';
import { ClientNotificationsFacade } from '../../../client-notifications/client-notifications.facade.js';
import { AppException } from '../../../../shared/exceptions/app.exception.js';
import { TimeUtils } from '../../../../shared/time/time.utils.js';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';
import { validateDto } from '../../../../shared/validation/validate-dto.js';
import { AiAction } from '../../enums/ai-action.enum.js';
import { ToolAudience } from '../../enums/tool-audience.enum.js';
import { ToolKind } from '../../enums/tool-kind.enum.js';
import {
  bookingRefInput,
  locationIdInput,
  startAtInput,
} from '../../inputs/common.inputs.js';
import { namesText } from '../../format/names-text.js';
import { AssistantTool } from '../../interfaces/assistant-tool.interface.js';
import { ToolPreviewResult } from '../../interfaces/tool-preview.interface.js';
import { ToolResult } from '../../interfaces/tool-result.interface.js';
import { ToolRunContext } from '../../interfaces/tool-run-context.interface.js';
import {
  locationRequired,
  toolRefusal,
  toolText,
} from '../../utils/tool-result.js';
import { actionPermissions } from '../../utils/tool-access.js';
import {
  bookingWhen,
  BookingActionSupport,
  CheckedBooking,
  localStart,
} from './booking-action-support.js';
import { FreeStarts } from './free-starts.js';

const input = z
  .object({
    location_id: locationIdInput,
    ...bookingRefInput,
    start_at: startAtInput
      .optional()
      .describe(
        'New local start YYYY-MM-DDTHH:mm. Omit to keep the time. Only free time: a taken one changes nothing.',
      ),
    staff_id: z
      .uuid()
      .optional()
      .describe(
        'New staff member for the whole visit (staff_id from list_staff). Omit to keep the staff.',
      ),
  })
  .refine(
    (value) => value.start_at !== undefined || value.staff_id !== undefined,
    { message: 'Укажите новое время (start_at) или сотрудника (staff_id)' },
  );

type Input = z.infer<typeof input>;

/** Statuses a move applies to: a visit still ahead or going on. */
const MOVABLE: readonly BookingStatus[] = [
  BookingStatus.PENDING,
  BookingStatus.CONFIRMED,
];

/**
 * PUT locations/:id/bookings/:id with a new start or staff member, in the steps of the route: the shown version,
 * the edit check, what the client knows before, the edit, the notice it leaves. The price stays as it was.
 */
@Injectable()
export class MoveBookingTool implements AssistantTool<Input> {
  readonly name = 'move_booking';
  readonly description =
    'Move a booking to another free time and/or another staff member. Pass booking_id and version from the booking line. Only free time: a taken one changes nothing and the answer lists free times of the day. The price stays as it was. The answer says whether the client is notified.';
  readonly input = input;
  readonly audience = ToolAudience.SALON;
  readonly kind = ToolKind.WRITE;
  readonly permissions = actionPermissions(AiAction.BOOKINGS);
  readonly cancelsOrMoves = true;

  constructor(
    private readonly bookings: BookingsFacade,
    private readonly access: BookingAccessService,
    private readonly notifications: ClientNotificationsFacade,
    private readonly calendar: CalendarFacade,
    private readonly support: BookingActionSupport,
    private readonly freeStarts: FreeStarts,
  ) {}

  async preview(input: Input, ctx: ToolRunContext): Promise<ToolPreviewResult> {
    const checked = await this.check(input, ctx);
    if ('refusal' in checked) return checked;
    const { location, current, dto } = checked;
    const moved = await this.bookings.draftUpdate(current, dto);
    // The check of the move itself: a list of free starts knows only the round times.
    const taken = await this.calendar.findUnavailableSlot(
      location.id,
      moved.items,
      location.timezone,
    );
    if (taken) return { refusal: await this.taken(current, input, ctx) };
    const notice = await this.notifications.expectedNotice(
      await this.notifications.knownBooking(current.id),
      moved,
      ctx.now,
    );
    const place = (booking: BookingWithItems) =>
      [
        bookingWhen(booking.startAt, booking.endAt, location, ctx.now),
        namesText(booking.items.map((item) => item.staffName)),
      ].join(', ');
    const facts = this.support.facts(moved, location, ctx.now);
    return {
      preview: {
        titles: {
          ask: 'Перенести запись?',
          done: 'Запись перенесена',
          notDone: 'Запись не перенесена',
        },
        ...facts,
        when: null,
        lines: facts.lines.slice(0, 1),
        changes: [
          { label: 'Было', value: place(current) },
          { label: 'Станет', value: place(moved) },
        ],
        quote: null,
        notice: this.support.noticeText(notice, location, ctx.now),
        confirm: [{ label: 'Перенести', danger: false }],
        drop: 'Не переносить',
        other: 'Другое время',
      },
    };
  }

  async run(input: Input, ctx: ToolRunContext): Promise<ToolResult> {
    const checked = await this.check(input, ctx);
    if ('refusal' in checked) return checked.refusal;
    const { location, current, dto } = checked;
    // Read before the edit: the edit's own events change it later.
    const known = await this.notifications.knownBooking(current.id);
    let booking: BookingWithItems;
    try {
      booking = await this.bookings.update(
        current,
        auditActorFromToken(ctx.user, location.id),
        dto,
        hasPermission(ctx.user, Write(Claim.ORDER), location.id),
        hasPermission(ctx.user, Write(Claim.INVENTORY), location.id),
      );
    } catch (error) {
      if (this.support.isStale(error))
        return this.support.stale(ctx.user, location, current.id, ctx.now);
      if (
        error instanceof AppException &&
        error.errorCode === ErrorCode.BOOKING_SLOT_UNAVAILABLE.code
      )
        return this.taken(current, input, ctx);
      throw error;
    }
    return this.support.done(
      'Перенесено.',
      booking,
      location,
      ctx.now,
      this.support.noticeText(
        await this.notifications.expectedNotice(
          known,
          booking,
          booking.updatedAt,
        ),
        location,
        ctx.now,
      ),
    );
  }

  private async taken(
    current: BookingWithItems,
    input: Input,
    ctx: ToolRunContext,
  ): Promise<ToolResult> {
    const location = ctx.location!;
    const starts = await this.freeStarts.around(
      location,
      input.start_at ?? localStart(current.startAt, location),
      { bookingId: current.id, staffId: input.staff_id },
      await this.access.readStaffId(ctx.user, location.id),
      ctx.now,
    );
    return toolRefusal(
      `Это время занято. ${this.freeStarts.text(starts)}`,
      ErrorCode.BOOKING_SLOT_UNAVAILABLE.code,
    );
  }

  private async check(
    input: Input,
    ctx: ToolRunContext,
  ): Promise<CheckedBooking<StaffUpdateBookingDto>> {
    const location = ctx.location;
    if (!location) return { refusal: locationRequired() };
    const shown = await this.support.findShown(
      ctx.user,
      location,
      input,
      ctx.now,
    );
    if ('refusal' in shown) return shown;
    const found = shown.booking;
    if (!MOVABLE.includes(found.status))
      return {
        refusal: toolRefusal(
          'Перенести можно только запись со статусом «Ожидает» или «Подтверждена».',
          'BOOKING_NOT_MOVABLE',
          `Эта: ${this.support.line(found, location, ctx.now)}`,
        ),
      };
    if (staysInPlace(found, input, location))
      return {
        refusal: toolText([
          'Запись уже на это время и к этому сотруднику: переносить нечего.',
          this.support.line(found, location, ctx.now),
        ]),
      };
    if (
      input.start_at &&
      TimeUtils.localToUtc(`${input.start_at}:00`, location.timezone) <= ctx.now
    )
      return {
        refusal: toolRefusal('Это время уже прошло.', 'BOOKING_TIME_PASSED'),
      };
    const dto = validateDto(StaffUpdateBookingDto, {
      expectedVersion: input.version,
      startAt: input.start_at && `${input.start_at}:00`,
      staffId: input.staff_id,
    });
    const current = atShownVersion(found, dto);
    await this.access.assertUpdate(ctx.user, current, dto);
    return { location, current, dto };
  }
}

const staysInPlace = (
  booking: BookingWithItems,
  { start_at: start, staff_id: staffId }: Input,
  location: Location,
) =>
  (!start || start === localStart(booking.startAt, location)) &&
  (!staffId || booking.items.every((item) => item.staffId === staffId));
