import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { auditActorFromToken } from '../../../audit/utils/audit-actor-from-token.js';
import { BookingsFacade } from '../../../bookings/bookings.facade.js';
import { StaffUpdateBookingStatusDto } from '../../../bookings/dto/staff-booking-versioned.dto.js';
import { BookingStatus } from '@prisma/client';
import { BookingWithItems } from '../../../bookings/interfaces/booking-with-items.interface.js';
import { atShownVersion } from '../../../bookings/rules/at-shown-version.rules.js';
import { BookingAccessService } from '../../../bookings/services/booking-access.service.js';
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
import { toolError, toolText } from '../../utils/tool-result.js';
import { actionPermissions } from '../../utils/tool-sections.js';
import { BookingActionSupport } from './booking-action-support.js';

const input = z.object({
  location_id: locationIdInput,
  ...bookingRefInput,
});

type Input = z.infer<typeof input>;

/**
 * PATCH locations/:id/bookings/:id/status to CONFIRMED for a request (PENDING), in the steps of the route: the shown
 * version, the status check, the change.
 */
@Injectable()
export class ConfirmBookingTool implements AssistantTool<Input> {
  readonly name = 'confirm_booking';
  readonly description =
    'Confirm a booking request (status «Ожидает»: an online booking waiting for the salon). Pass booking_id and version from the booking line. The answer says whether the client is notified. Ask the person before calling.';
  readonly input = input;
  readonly audience = ToolAudience.SALON;
  readonly kind = ToolKind.WRITE;
  readonly permissions = actionPermissions(AiAction.BOOKINGS);

  constructor(
    private readonly bookings: BookingsFacade,
    private readonly access: BookingAccessService,
    private readonly support: BookingActionSupport,
  ) {}

  async run(input: Input, ctx: ToolRunContext): Promise<ToolResult> {
    const location = ctx.location;
    if (!location)
      return toolError(TOOL_TEXT.locationRequired, 'LOCATION_REQUIRED');
    const found = await this.support.find(location, input.booking_id);
    if (found.version !== input.version)
      return this.support.stale(location, found.id, ctx.now);
    if (found.status === BookingStatus.CONFIRMED)
      return toolText([
        `Запись уже подтверждена: ${this.support.line(found, location, ctx.now)}`,
      ]);
    if (found.status !== BookingStatus.PENDING)
      return toolError(
        `Подтвердить можно только запись со статусом «Ожидает». Эта: ${this.support.line(found, location, ctx.now)}`,
        'BOOKING_NOT_PENDING',
      );

    const dto = validateDto(StaffUpdateBookingStatusDto, {
      expectedVersion: input.version,
      status: BookingStatus.CONFIRMED,
    });
    const current = atShownVersion(found, dto);
    await this.access.assertStatusChange(ctx.user, current, dto.status);
    let booking: BookingWithItems;
    try {
      booking = await this.bookings.updateStatus(
        current,
        auditActorFromToken(ctx.user, location.id),
        dto,
      );
    } catch (error) {
      if (this.support.isStale(error))
        return this.support.stale(location, current.id, ctx.now);
      throw error;
    }
    return this.support.done(
      'Подтверждено.',
      booking,
      location,
      ctx.now,
      this.noticeText(booking, ctx.now),
    );
  }

  /**
   * A confirmed request is told to the client by the CONFIRMED email and the REQUEST_CONFIRMED SMS, each when the location
   * sends it, for a visit still ahead.
   */
  private noticeText(booking: BookingWithItems, now: Date): string {
    const reachable = Boolean(booking.clientEmail || booking.clientPhone);
    return booking.startAt > now && reachable
      ? 'Клиент получит подтверждение: письмо или SMS, как настроено в филиале.'
      : 'Клиенту уведомление не уйдёт.';
  }
}
