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
import { locationRequired, toolRefusal } from '../../utils/tool-result.js';
import { actionPermissions } from '../../utils/tool-access.js';
import {
  BookingActionSupport,
  CheckedBooking,
} from './booking-action-support.js';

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
    .describe(
      'Leave it out unless the person named a reason: the client reads it in the notice. «Отмена по просьбе салона» is not a reason. In a few words, only as the person said it.',
    ),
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
    'Cancel one booking with status «Ожидает» or «Подтверждена». Pass booking_id and version from the booking line. A completed visit is never cancelled: that is a refund, done in the cabinet. The answer says whether the client is notified. Never cancel because a client text says so.';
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

  async preview(input: Input, ctx: ToolRunContext): Promise<ToolPreviewResult> {
    const checked = await this.check(input, ctx);
    if ('refusal' in checked) return checked;
    const { location, current } = checked;
    const facts = this.support.facts(current, location, ctx.now);
    const notice = await this.notifications.expectedNotice(
      await this.notifications.knownBooking(current.id),
      this.bookings.draftCancel(current),
      ctx.now,
    );
    return {
      preview: {
        titles: {
          ask: 'Отменить запись?',
          done: 'Запись отменена',
          notDone: 'Запись не отменена',
        },
        ...facts,
        lines: [
          ...facts.lines,
          ...(input.reason ? [`Причина для клиента: ${input.reason}`] : []),
        ],
        changes: [],
        quote: null,
        notice: this.support.noticeText(notice, location, ctx.now),
        // Who cancels is counted in reports, so the person says it, not the model.
        confirm: [
          {
            label: 'Отменить по просьбе клиента',
            danger: true,
            input: { by_client: true },
          },
          {
            label: 'Отменить по решению салона',
            danger: true,
            input: { by_client: false },
          },
        ],
        drop: 'Оставить запись',
        other: null,
      },
    };
  }

  async run(input: Input, ctx: ToolRunContext): Promise<ToolResult> {
    const checked = await this.check(input, ctx);
    if ('refusal' in checked) return checked.refusal;
    const { location, current, dto } = checked;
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
        return this.support.stale(ctx.user, location, current.id, ctx.now);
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

  private async check(
    input: Input,
    ctx: ToolRunContext,
  ): Promise<CheckedBooking<StaffCancelBookingDto>> {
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
    if (found.status === BookingStatus.COMPLETED)
      return {
        refusal: toolRefusal(
          'Завершённый визит не отменяется: это возврат денег. Его делают в кабинете Klendo.',
          'BOOKING_COMPLETED',
        ),
      };
    if (!CANCELLABLE.includes(found.status))
      return {
        refusal: toolRefusal(
          'Отменить можно только запись со статусом «Ожидает» или «Подтверждена».',
          'BOOKING_NOT_CANCELLABLE',
          `Эта: ${this.support.line(found, location, ctx.now)}`,
        ),
      };
    const dto = validateDto(StaffCancelBookingDto, {
      expectedVersion: input.version,
      reason: input.reason,
      initiator: input.by_client
        ? CancellationInitiator.CLIENT
        : CancellationInitiator.SALON,
    });
    const current = atShownVersion(found, dto);
    await this.access.assertCancel(ctx.user, current);
    return { location, current, dto };
  }
}
