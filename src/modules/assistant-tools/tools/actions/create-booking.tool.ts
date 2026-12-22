import { Injectable } from '@nestjs/common';
import { BookingStatus, Location } from '@prisma/client';
import { auditActorFromToken } from '../../../audit/utils/audit-actor-from-token.js';
import { BookingCommands } from '../../../bookings/booking-commands.js';
import { ManualCreateBookingDto } from '../../../bookings/dto/manual-create-booking.dto.js';
import { BookingWithItems } from '../../../bookings/interfaces/booking-with-items.interface.js';
import { BookingAccessService } from '../../../bookings/services/booking-access.service.js';
import { ClientNotificationsFacade } from '../../../client-notifications/client-notifications.facade.js';
import { AppException } from '../../../../shared/exceptions/app.exception.js';
import { TimeUtils } from '../../../../shared/time/time.utils.js';
import { validateDto } from '../../../../shared/validation/validate-dto.js';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';
import { TOOL_TEXT } from '../../constants/tool-error-messages.js';
import { AiAction } from '../../enums/ai-action.enum.js';
import { ToolAudience } from '../../enums/tool-audience.enum.js';
import { ToolKind } from '../../enums/tool-kind.enum.js';
import { AssistantTool } from '../../interfaces/assistant-tool.interface.js';
import { ToolResult } from '../../interfaces/tool-result.interface.js';
import { ToolRunContext } from '../../interfaces/tool-run-context.interface.js';
import { actionPermissions } from '../../utils/tool-access.js';
import { toolError } from '../../utils/tool-result.js';
import { BookingActionSupport } from './booking-action-support.js';
import { createBookingKey } from './create-booking-key.js';
import { CreateBookingInput, createBookingInput } from './create-booking.input.js';
import { CreateBookingRefusals } from './create-booking-refusals.js';

const input = createBookingInput;

type Input = CreateBookingInput;

/**
 * POST locations/:id/bookings/manual for the time find_free_slots showed: the same request the booking dialog sends,
 * with the staff and the total the model saw. No custom price, products or discounts; never over taken time or seats.
 */
@Injectable()
export class CreateBookingTool implements AssistantTool<Input> {
  readonly name = 'create_booking';
  readonly description =
    'Book a client for one or several services in a row, a resource or a group class, at a time from find_free_slots. Pass start_at, staff_ids and expected_total from its line as they are. A taken time, another staff member or any other price creates nothing: the answer says what changed. A group class takes its price from the class: the answer gives it. The answer says whether the client is notified. Ask the person before calling.';
  readonly input = input;
  readonly audience = ToolAudience.SALON;
  readonly kind = ToolKind.WRITE;
  readonly permissions = actionPermissions(AiAction.BOOKINGS);

  constructor(
    private readonly commands: BookingCommands,
    private readonly access: BookingAccessService,
    private readonly notifications: ClientNotificationsFacade,
    private readonly support: BookingActionSupport,
    private readonly refusals: CreateBookingRefusals,
  ) {}

  async run(input: Input, ctx: ToolRunContext): Promise<ToolResult> {
    const location = ctx.location;
    if (!location)
      return toolError(TOOL_TEXT.locationRequired, 'LOCATION_REQUIRED');
    const dto = validateDto(
      ManualCreateBookingDto,
      this.request(input, location, ctx),
    );
    let outcome: { booking: BookingWithItems; created: boolean };
    try {
      // As the route: no custom prices, discounts or products come from a tool, so only the own-staff rule is left.
      outcome = await this.commands.createManualOutcome(
        location.id,
        dto,
        auditActorFromToken(ctx.user, location.id),
        {
          ownStaffId: await this.access.createStaffId(ctx.user, location.id),
          canOverridePrice: false,
          canAdjustStock: false,
        },
      );
    } catch (error) {
      const refusal =
        error instanceof AppException
          ? await this.refusals.answer(error, input, location, ctx)
          : null;
      if (refusal) return refusal;
      throw error;
    }
    return this.answer(outcome.booking, !outcome.created, location, ctx);
  }

  private request(
    input: Input,
    location: Location,
    ctx: ToolRunContext,
  ): Record<string, unknown> {
    const client = input.client_id
      ? { clientId: input.client_id }
      : {
          firstName: input.first_name,
          lastName: input.last_name,
          phone: input.phone,
        };
    const visit = input.group_session_id
      ? { groupSessionId: input.group_session_id }
      : {
          serviceIds: input.service_ids,
          startAt: `${input.start_at}:00`,
          preferredStaffIds: input.staff_ids,
          expectedTotal: input.expected_total,
        };
    return {
      ...visit,
      ...client,
      internalNotes: input.note,
      notifyClient: input.notify_client,
      // A retry of the same call today is answered with the booking it made, never a second one.
      idempotencyKey: createBookingKey(
        ctx.connectionId,
        TimeUtils.zonedDateStr(ctx.now, location.timezone),
        input,
      ),
    };
  }

  /** `retry`: an earlier identical call today made the booking, this one wrote nothing. */
  private async answer(
    booking: BookingWithItems,
    retry: boolean,
    location: Location,
    ctx: ToolRunContext,
  ): Promise<ToolResult> {
    if (retry && booking.status === BookingStatus.CANCELLED)
      return toolError(
        `Такая запись уже создавалась сегодня и отменена: ${this.support.line(booking, location, ctx.now)} Новую на то же время можно создать в кабинете Klendo.`,
        ErrorCode.BOOKING_IDEMPOTENCY_CONFLICT.code,
      );
    const notice = retry
      ? 'Это повтор: запись была создана раньше, второй не будет.'
      : this.support.noticeText(
          await this.notifications.expectedNotice(
            null,
            booking,
            booking.updatedAt,
          ),
          location,
          ctx.now,
        );
    return this.support.done(
      retry ? 'Запись уже есть.' : 'Записано.',
      booking,
      location,
      ctx.now,
      notice,
    );
  }
}
