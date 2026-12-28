import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { auditActorFromToken } from '../../../audit/utils/audit-actor-from-token.js';
import { BookingsFacade } from '../../../bookings/bookings.facade.js';
import { StaffUpdateBookingStatusDto } from '../../../bookings/dto/staff-booking-versioned.dto.js';
import { NO_NOTICE, channelText } from '../../format/client-notice-text.js';
import { BookingStatus } from '@prisma/client';
import { BookingWithItems } from '../../../bookings/interfaces/booking-with-items.interface.js';
import { atShownVersion } from '../../../bookings/rules/at-shown-version.rules.js';
import { BookingAccessService } from '../../../bookings/services/booking-access.service.js';
import { validateDto } from '../../../../shared/validation/validate-dto.js';
import { AiAction } from '../../enums/ai-action.enum.js';
import { ToolAudience } from '../../enums/tool-audience.enum.js';
import { ToolKind } from '../../enums/tool-kind.enum.js';
import {
  bookingRefInput,
  locationIdInput,
} from '../../inputs/common.inputs.js';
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
import { ClientNotificationsFacade } from '../../../client-notifications/client-notifications.facade.js';
import {
  BookingActionSupport,
  CheckedBooking,
} from './booking-action-support.js';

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
    'Confirm a booking request (status «Ожидает»: an online booking waiting for the salon). Pass booking_id and version from the booking line. The answer says whether the client is notified.';
  readonly input = input;
  readonly audience = ToolAudience.SALON;
  readonly kind = ToolKind.WRITE;
  readonly permissions = actionPermissions(AiAction.BOOKINGS);

  constructor(
    private readonly bookings: BookingsFacade,
    private readonly access: BookingAccessService,
    private readonly support: BookingActionSupport,
    private readonly notices: ClientNotificationsFacade,
  ) {}

  async preview(input: Input, ctx: ToolRunContext): Promise<ToolPreviewResult> {
    const checked = await this.check(input, ctx);
    if ('refusal' in checked) return checked;
    const { location, current, dto } = checked;
    const confirmed = this.bookings.draftStatus(current, dto.status);
    return {
      preview: {
        titles: {
          ask: 'Подтвердить запись?',
          done: 'Запись подтверждена',
          notDone: 'Запись не подтверждена',
        },
        ...this.support.facts(current, location, ctx.now),
        changes: [],
        quote: null,
        notice: await this.told(current.status, confirmed, ctx.now),
        confirm: [{ label: 'Подтвердить', danger: false }],
        drop: 'Не сейчас',
        other: null,
      },
    };
  }

  async run(input: Input, ctx: ToolRunContext): Promise<ToolResult> {
    const checked = await this.check(input, ctx);
    if ('refusal' in checked) return checked.refusal;
    const { location, current, dto } = checked;
    let booking: BookingWithItems;
    try {
      booking = await this.bookings.updateStatus(
        current,
        auditActorFromToken(ctx.user, location.id),
        dto,
      );
    } catch (error) {
      if (this.support.isStale(error))
        return this.support.stale(ctx.user, location, current.id, ctx.now);
      throw error;
    }
    return this.support.done(
      'Подтверждено.',
      booking,
      location,
      ctx.now,
      await this.told(current.status, booking, ctx.now),
    );
  }

  private async check(
    input: Input,
    ctx: ToolRunContext,
  ): Promise<CheckedBooking<StaffUpdateBookingStatusDto>> {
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
    if (found.status === BookingStatus.CONFIRMED)
      return {
        refusal: toolText([
          `Запись уже подтверждена: ${this.support.line(found, location, ctx.now)}`,
        ]),
      };
    if (found.status !== BookingStatus.PENDING)
      return {
        refusal: toolRefusal(
          'Подтвердить можно только запись со статусом «Ожидает».',
          'BOOKING_NOT_PENDING',
          `Эта: ${this.support.line(found, location, ctx.now)}`,
        ),
      };
    const dto = validateDto(StaffUpdateBookingStatusDto, {
      expectedVersion: input.version,
      status: BookingStatus.CONFIRMED,
    });
    const current = atShownVersion(found, dto);
    await this.access.assertStatusChange(ctx.user, current, dto.status);
    return { location, current, dto };
  }

  private async told(
    before: BookingStatus,
    booking: BookingWithItems,
    now: Date,
  ): Promise<string> {
    if (!this.notices.confirmationIsTold(before, booking, now))
      return NO_NOTICE;
    const channel = await this.notices.confirmationChannel(booking, now);
    if (!channel && !booking.clientEmail) return NO_NOTICE;
    return `Клиент получит подтверждение ${channelText(channel)}.`;
  }
}
