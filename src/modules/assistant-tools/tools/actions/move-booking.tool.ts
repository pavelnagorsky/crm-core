import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { Claim } from '../../../access/enums/claim.enum.js';
import { hasPermission } from '../../../access/utils/assert-permission.js';
import { Write } from '../../../access/utils/permission.js';
import { auditActorFromToken } from '../../../audit/utils/audit-actor-from-token.js';
import { BookingsFacade } from '../../../bookings/bookings.facade.js';
import { StaffUpdateBookingDto } from '../../../bookings/dto/staff-booking-versioned.dto.js';
import { BookingStatus } from '@prisma/client';
import { BookingWithItems } from '../../../bookings/interfaces/booking-with-items.interface.js';
import { atShownVersion } from '../../../bookings/rules/at-shown-version.rules.js';
import { BookingAccessService } from '../../../bookings/services/booking-access.service.js';
import { ClientNotificationsFacade } from '../../../client-notifications/client-notifications.facade.js';
import { AppException } from '../../../../shared/exceptions/app.exception.js';
import { TimeUtils } from '../../../../shared/time/time.utils.js';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';
import { validateDto } from '../../../../shared/validation/validate-dto.js';
import { TOOL_TEXT } from '../../constants/tool-error-messages.js';
import { AiAction } from '../../enums/ai-action.enum.js';
import { ToolAudience } from '../../enums/tool-audience.enum.js';
import { ToolKind } from '../../enums/tool-kind.enum.js';
import {
  bookingRefInput,
  locationIdInput,
  startAtInput,
} from '../../inputs/common.inputs.js';
import { AssistantTool } from '../../interfaces/assistant-tool.interface.js';
import { ToolResult } from '../../interfaces/tool-result.interface.js';
import { ToolRunContext } from '../../interfaces/tool-run-context.interface.js';
import { toolError } from '../../utils/tool-result.js';
import { actionPermissions } from '../../utils/tool-sections.js';
import { BookingActionSupport } from './booking-action-support.js';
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
    'Move a booking to another free time and/or another staff member. Pass booking_id and version from the booking line. Only free time: a taken one changes nothing and the answer lists free times of the day. The price stays as it was. The answer says whether the client is notified. Ask the person before calling.';
  readonly input = input;
  readonly audience = ToolAudience.SALON;
  readonly kind = ToolKind.WRITE;
  readonly permissions = actionPermissions(AiAction.BOOKINGS);
  readonly cancelsOrMoves = true;

  constructor(
    private readonly bookings: BookingsFacade,
    private readonly access: BookingAccessService,
    private readonly notifications: ClientNotificationsFacade,
    private readonly support: BookingActionSupport,
    private readonly freeStarts: FreeStarts,
  ) {}

  async run(input: Input, ctx: ToolRunContext): Promise<ToolResult> {
    const location = ctx.location;
    if (!location)
      return toolError(TOOL_TEXT.locationRequired, 'LOCATION_REQUIRED');
    const found = await this.support.find(location, input.booking_id);
    if (found.version !== input.version)
      return this.support.stale(location, found.id, ctx.now);
    if (found.groupSessionId)
      return toolError(
        'Запись на групповое занятие не переносится. Отмените её и запишите клиента на другое занятие.',
        'GROUP_BOOKING_NOT_MOVABLE',
      );
    if (!MOVABLE.includes(found.status))
      return toolError(
        `Перенести можно только запись со статусом «Ожидает» или «Подтверждена». Эта: ${this.support.line(found, location, ctx.now)}`,
        'BOOKING_NOT_MOVABLE',
      );

    const dto = validateDto(StaffUpdateBookingDto, {
      expectedVersion: input.version,
      startAt: input.start_at && `${input.start_at}:00`,
      staffId: input.staff_id,
    });
    const current = atShownVersion(found, dto);
    await this.access.assertUpdate(ctx.user, current, dto);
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
        return this.support.stale(location, current.id, ctx.now);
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
    const day =
      input.start_at?.split('T')[0] ??
      TimeUtils.zonedDateStr(current.startAt, location.timezone);
    const starts = await this.freeStarts.around(
      location,
      day,
      { bookingId: current.id },
      await this.access.readStaffId(ctx.user, location.id),
      ctx.now,
    );
    return toolError(
      `Это время занято. Запись не перенесена. ${this.freeStarts.text(starts)}`,
      ErrorCode.BOOKING_SLOT_UNAVAILABLE.code,
    );
  }
}
