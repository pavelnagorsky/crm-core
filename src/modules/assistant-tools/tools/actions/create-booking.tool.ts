import { Injectable } from '@nestjs/common';
import { Location } from '@prisma/client';
import { z } from 'zod';
import { auditActorFromToken } from '../../../audit/utils/audit-actor-from-token.js';
import { BookingCommands } from '../../../bookings/booking-commands.js';
import { BookingStatus } from '@prisma/client';
import { ManualCreateBookingDto } from '../../../bookings/dto/manual-create-booking.dto.js';
import { BookingWithItems } from '../../../bookings/interfaces/booking-with-items.interface.js';
import { BookingAccessService } from '../../../bookings/services/booking-access.service.js';
import { ClientNotificationsFacade } from '../../../client-notifications/client-notifications.facade.js';
import { MULTI_SERVICE_MAX_ITEMS } from '../../../services/constants/multi-service.constants.js';
import { AppException } from '../../../../shared/exceptions/app.exception.js';
import { canonicalPhone } from '../../../../shared/phone/canonical-phone.js';
import regularExpressions from '../../../../shared/regular-expressions.js';
import { TimeUtils } from '../../../../shared/time/time.utils.js';
import { validateDto } from '../../../../shared/validation/validate-dto.js';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';
import { TOOL_TEXT } from '../../constants/tool-error-messages.js';
import { AiAction } from '../../enums/ai-action.enum.js';
import { ToolAudience } from '../../enums/tool-audience.enum.js';
import { ToolKind } from '../../enums/tool-kind.enum.js';
import { locationIdInput, startAtInput } from '../../inputs/common.inputs.js';
import { AssistantTool } from '../../interfaces/assistant-tool.interface.js';
import { ToolResult } from '../../interfaces/tool-result.interface.js';
import { ToolRunContext } from '../../interfaces/tool-run-context.interface.js';
import { actionPermissions } from '../../utils/tool-sections.js';
import { toolError } from '../../utils/tool-result.js';
import { BookingActionSupport } from './booking-action-support.js';
import { createBookingKey } from './create-booking-key.js';
import { CreateBookingRefusals } from './create-booking-refusals.js';

const input = z
  .object({
    location_id: locationIdInput,
    service_ids: z
      .array(z.uuid())
      .min(1)
      .max(MULTI_SERVICE_MAX_ITEMS)
      .optional()
      .describe(
        'Services of one visit in the order they go, exactly as passed to find_free_slots. Not for a group class.',
      ),
    start_at: startAtInput.optional(),
    staff_ids: z
      .array(z.uuid())
      .min(1)
      .max(MULTI_SERVICE_MAX_ITEMS)
      .optional()
      .describe(
        'staff_id (or staff_ids, in the service order) from the find_free_slots line. Nobody else takes the visit: if they are busy now, nothing is created.',
      ),
    expected_total: z
      .string()
      .regex(regularExpressions.moneyAmount, 'Сумма в формате 45.00')
      .optional()
      .describe(
        'total from the find_free_slots line, as is. A higher price now creates nothing and the answer gives the new one.',
      ),
    group_session_id: z
      .uuid()
      .optional()
      .describe(
        'A group class: group_session_id from find_free_slots. Then no service_ids, start_at, staff_ids or expected_total.',
      ),
    client_id: z
      .uuid()
      .optional()
      .describe(
        'An existing client: client_id from find_clients or get_client. Preferred: search first.',
      ),
    first_name: z
      .string()
      .trim()
      .min(1)
      .max(100)
      .optional()
      .describe('A new client: first name. Needs phone.'),
    last_name: z
      .string()
      .trim()
      .max(100)
      .optional()
      .describe('A new client: last name.'),
    phone: z
      .string()
      .max(30)
      .refine(
        (value) =>
          regularExpressions.phone.test(canonicalPhone(value) || value),
        'Телефон с кодом страны, например +375291234567',
      )
      .optional()
      .describe(
        'A new client: phone with the country code, +375291234567. A client with this phone already in the brand gets the booking.',
      ),
    note: z
      .string()
      .trim()
      .max(2000)
      .optional()
      .describe('A note for staff, the client does not see it.'),
    notify_client: z
      .boolean()
      .default(true)
      .describe(
        'Tell the client by email and SMS as the location sends them. Default true.',
      ),
  })
  .superRefine((value, ctx) => {
    const group = value.group_session_id !== undefined;
    const visit = {
      service_ids: value.service_ids,
      start_at: value.start_at,
      staff_ids: value.staff_ids,
      expected_total: value.expected_total,
    };
    for (const [key, field] of Object.entries(visit)) {
      if (group && field !== undefined)
        ctx.addIssue({
          code: 'custom',
          path: [key],
          message: 'Для занятия не передаётся: только group_session_id',
        });
      if (!group && field === undefined)
        ctx.addIssue({
          code: 'custom',
          path: [key],
          message: 'Обязательно: возьмите из строки find_free_slots',
        });
    }
    if (
      !group &&
      value.service_ids &&
      value.staff_ids &&
      value.staff_ids.length !== value.service_ids.length
    )
      ctx.addIssue({
        code: 'custom',
        path: ['staff_ids'],
        message: 'По одному сотруднику на каждую услугу, в том же порядке',
      });
    if (!value.client_id && !(value.first_name && value.phone))
      ctx.addIssue({
        code: 'custom',
        path: ['client_id'],
        message:
          'Нужен клиент: client_id из find_clients или имя и телефон нового',
      });
  });

type Input = z.infer<typeof input>;

/**
 * POST locations/:id/bookings/manual for the time find_free_slots showed: the same request the booking dialog sends,
 * with the staff and the total the model saw. No custom price, products or discounts; never over taken time or seats.
 */
@Injectable()
export class CreateBookingTool implements AssistantTool<Input> {
  readonly name = 'create_booking';
  readonly description =
    'Book a client for one or several services in a row, a resource or a group class, at a time from find_free_slots. Pass start_at, staff_ids and expected_total from its line as they are. A taken time, another staff member or a higher price creates nothing: the answer says what changed. The answer says whether the client is notified. Ask the person before calling.';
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
    let booking: BookingWithItems;
    try {
      // As the route: no custom prices, discounts or products come from a tool, so only the own-staff rule is left.
      booking = await this.commands.createManual(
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
    return this.answer(booking, location, ctx);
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

  /** A booking made by an earlier identical call today (created before this call) is a retry. */
  private async answer(
    booking: BookingWithItems,
    location: Location,
    ctx: ToolRunContext,
  ): Promise<ToolResult> {
    const retry = booking.createdAt < ctx.now;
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
