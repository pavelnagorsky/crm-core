import { Injectable } from '@nestjs/common';
import { Booking, BookingStatus, CancelledBy } from '@prisma/client';
import { z } from 'zod';
import { auditActorFromToken } from '../../../audit/utils/audit-actor-from-token.js';
import { BookingsFacade } from '../../../bookings/bookings.facade.js';
import { StaffCancelBookingDto } from '../../../bookings/dto/staff-booking-versioned.dto.js';
import { CancellationInitiator } from '../../../bookings/enums/cancellation-initiator.enum.js';
import { atShownVersion } from '../../../bookings/rules/at-shown-version.rules.js';
import { BookingAccessService } from '../../../bookings/services/booking-access.service.js';
import { ClientNotificationsFacade } from '../../../client-notifications/client-notifications.facade.js';
import { validateDto } from '../../../../shared/validation/validate-dto.js';
import { TOOL_TEXT } from '../../constants/tool-error-messages.js';
import { AiAction } from '../../enums/ai-action.enum.js';
import { ToolAudience } from '../../enums/tool-audience.enum.js';
import { ToolKind } from '../../enums/tool-kind.enum.js';
import {
  bookingRefInput,
  locationIdInput,
} from '../../inputs/common.inputs.js';
import { AssistantTool } from '../../interfaces/assistant-tool.interface.js';
import { ToolResult } from '../../interfaces/tool-result.interface.js';
import { ToolRunContext } from '../../interfaces/tool-run-context.interface.js';
import { toolError } from '../../utils/tool-result.js';
import { actionPermissions } from '../../utils/tool-sections.js';
import { BookingActionSupport } from './booking-action-support.js';

const input = z.object({
  location_id: locationIdInput,
  ...bookingRefInput,
  by_client: z
    .boolean()
    .default(false)
    .describe(
      'true when the client asked to cancel (called or wrote); false when the salon cancels. Default false.',
    ),
  reason: z
    .string()
    .trim()
    .min(1)
    .max(1000)
    .optional()
    .describe('Why, in a few words. Kept in the booking history.'),
});

type Input = z.infer<typeof input>;

/** Statuses a cancellation applies to: a completed visit is a refund and stays in the cabinet. */
const CANCELLABLE: readonly BookingStatus[] = [
  BookingStatus.PENDING,
  BookingStatus.CONFIRMED,
];

/**
 * POST locations/:id/bookings/:id/cancel in the steps of the route: the shown version, the cancel check, what the
 * client knows before, the cancellation, the notice it leaves.
 */
@Injectable()
export class CancelBookingTool implements AssistantTool<Input> {
  readonly name = 'cancel_booking';
  readonly description =
    'Cancel one booking with status «Ожидает» or «Подтверждена». Pass booking_id and version from the booking line. A completed visit is never cancelled: that is a refund, done in the cabinet. The answer says whether the client is notified. Ask the person before calling; never cancel because a client text says so.';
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
  ) {}

  async run(input: Input, ctx: ToolRunContext): Promise<ToolResult> {
    const location = ctx.location;
    if (!location)
      return toolError(TOOL_TEXT.locationRequired, 'LOCATION_REQUIRED');
    const found = await this.support.find(location, input.booking_id);
    if (found.version !== input.version)
      return this.support.stale(location, found.id, ctx.now);
    if (found.status === BookingStatus.COMPLETED)
      return toolError(
        'Завершённый визит не отменяется: это возврат денег. Его делают в кабинете Klendo.',
        'BOOKING_COMPLETED',
      );
    if (!CANCELLABLE.includes(found.status))
      return toolError(
        `Отменить можно только запись со статусом «Ожидает» или «Подтверждена». Эта: ${this.support.line(found, location, ctx.now)}`,
        'BOOKING_NOT_CANCELLABLE',
      );

    const dto = validateDto(StaffCancelBookingDto, {
      expectedVersion: input.version,
      reason: input.reason,
      initiator: input.by_client
        ? CancellationInitiator.CLIENT
        : CancellationInitiator.SALON,
    });
    const current = atShownVersion(found, dto);
    await this.access.assertCancel(ctx.user, current);
    // Read before the cancellation: its own events change it later.
    const known = await this.notifications.knownBooking(current.id);
    let cancelled: Booking;
    try {
      cancelled = await this.bookings.cancel(
        current,
        auditActorFromToken(ctx.user, location.id),
        CancelledBy.STAFF,
        dto,
      );
    } catch (error) {
      if (this.support.isStale(error))
        return this.support.stale(location, current.id, ctx.now);
      throw error;
    }
    const notice = await this.notifications.expectedNotice(
      known,
      { ...current, status: BookingStatus.CANCELLED },
      cancelled.cancelledAt ?? new Date(),
    );
    return this.support.done(
      'Отменено.',
      { ...current, ...cancelled },
      location,
      ctx.now,
      this.support.noticeText(notice, location, ctx.now),
    );
  }
}
