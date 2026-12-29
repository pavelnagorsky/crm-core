import { Injectable } from '@nestjs/common';
import { BookingStatus, GroupSession, Location } from '@prisma/client';
import { auditActorFromToken } from '../../../audit/utils/audit-actor-from-token.js';
import { BookingCommands } from '../../../bookings/booking-commands.js';
import { ManualCreateBookingDto } from '../../../bookings/dto/manual-create-booking.dto.js';
import { BookingWithItems } from '../../../bookings/interfaces/booking-with-items.interface.js';
import { BookingAccessService } from '../../../bookings/services/booking-access.service.js';
import { ClientPhoneAccessService } from '../../../clients/finder/services/client-phone-access.service.js';
import { ClientNotificationsFacade } from '../../../client-notifications/client-notifications.facade.js';
import { GroupSessionsFacade } from '../../../group-sessions/group-sessions.facade.js';
import { AppException } from '../../../../shared/exceptions/app.exception.js';
import { TimeUtils } from '../../../../shared/time/time.utils.js';
import { validateDto } from '../../../../shared/validation/validate-dto.js';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';
import { WHOLE_PHONES_OVER } from '../../constants/narrow-search-texts.js';
import { RATE_LIMITED } from '../../constants/tool-error-messages.js';
import { AiAction } from '../../enums/ai-action.enum.js';
import { ToolAudience } from '../../enums/tool-audience.enum.js';
import { ToolKind } from '../../enums/tool-kind.enum.js';
import { AssistantTool } from '../../interfaces/assistant-tool.interface.js';
import { ToolPreviewResult } from '../../interfaces/tool-preview.interface.js';
import { ToolResult } from '../../interfaces/tool-result.interface.js';
import { ToolRunContext } from '../../interfaces/tool-run-context.interface.js';
import { actionPermissions } from '../../utils/tool-access.js';
import {
  locationRequired,
  toolError,
  toolRefusal,
} from '../../utils/tool-result.js';
import { BookingActionSupport, localStart } from './booking-action-support.js';
import { createBookingPreview } from './create-booking-preview.js';
import { createBookingKey } from './create-booking-key.js';
import {
  CreateBookingInput,
  createBookingInput,
} from './create-booking.input.js';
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
    'Book a client for one or several services in a row, a resource or a group class, at a time from find_free_slots. Pass start_at, staff_ids and expected_total from its line as they are. A taken time, another staff member or a higher price creates nothing: the answer says what changed. The answer says whether the client is notified.';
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
    private readonly groupSessions: GroupSessionsFacade,
    private readonly phones: ClientPhoneAccessService,
  ) {}

  async preview(input: Input, ctx: ToolRunContext): Promise<ToolPreviewResult> {
    const location = ctx.location;
    if (!location) return { refusal: locationRequired() };
    try {
      const checked = await this.check(input, location, ctx.now);
      if ('refusal' in checked) return checked;
      if (!(await this.mayTryPhone(input, location, ctx)))
        return { refusal: toolError(WHOLE_PHONES_OVER, RATE_LIMITED) };
      const draft = await this.commands.draftManual(
        ...(await this.creation(input, location, ctx)),
      );
      const notice = await this.notifications.expectedNotice(
        null,
        {
          ...draft,
          id: null,
          clientId: draft.client.id,
          updatedAt: ctx.now,
        },
        ctx.now,
      );
      return createBookingPreview(
        draft,
        this.support.noticeText(notice, location, ctx.now),
        input,
        location,
        ctx.now,
      );
    } catch (error) {
      const refusal =
        error instanceof AppException
          ? await this.refusals.answer(error, input, location, ctx)
          : null;
      if (refusal) return { refusal };
      throw error;
    }
  }

  /** The card names the client of the typed number: in the bot it is the same guess as the client search. */
  private async mayTryPhone(
    { phone }: Input,
    { brandId }: Location,
    { user, connectionId }: ToolRunContext,
  ): Promise<boolean> {
    if (!phone || connectionId !== null) return true;
    const reach = await this.phones.reach(user, brandId);
    return this.phones.mayTry(user.sub, phone, reach);
  }

  async run(input: Input, ctx: ToolRunContext): Promise<ToolResult> {
    const location = ctx.location;
    if (!location) return locationRequired();
    let outcome: { booking: BookingWithItems; created: boolean };
    try {
      const checked = await this.check(input, location, ctx.now);
      if ('refusal' in checked) return checked.refusal;
      if (checked.session && isMoved(checked.session, input, location))
        return toolRefusal(
          'Занятие перенесли или сменили сотрудника.',
          'GROUP_SESSION_MOVED',
          'Новое время даст find_free_slots.',
        );
      outcome = await this.commands.createManualOutcome(
        ...(await this.creation(input, location, ctx)),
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

  /** The domain writes a visit of the past as a completed one: here only a visit ahead is meant. */
  private async check(
    input: Input,
    location: Location,
    now: Date,
  ): Promise<{ session: GroupSession | null } | { refusal: ToolResult }> {
    const session = input.group_session_id
      ? await this.groupSessions.forBooking(location.id, input.group_session_id)
      : null;
    const startAt =
      session?.startAt ??
      TimeUtils.localToUtc(`${input.start_at}:00`, location.timezone);
    return startAt > now
      ? { session }
      : {
          refusal: toolRefusal(
            'Это время уже прошло.',
            'BOOKING_TIME_PASSED',
            'Если запись уже создавалась, она есть в list_bookings.',
          ),
        };
  }

  /** As the route calls it: no custom prices, discounts or products come from a tool, so only the own-staff rule is left. */
  private async creation(
    input: Input,
    location: Location,
    ctx: ToolRunContext,
  ): Promise<Parameters<BookingCommands['createManualOutcome']>> {
    return [
      location.id,
      validateDto(ManualCreateBookingDto, this.request(input, location, ctx)),
      auditActorFromToken(ctx.user, location.id),
      {
        ownStaffId: await this.access.createStaffId(ctx.user, location.id),
        canOverridePrice: false,
        canAdjustStock: false,
      },
    ];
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
        };
    return {
      ...visit,
      ...client,
      expectedTotal: input.expected_total,
      internalNotes: input.note,
      notifyClient: input.notify_client,
      // A retry of the same call today is answered with the booking it made, never a second one.
      idempotencyKey:
        ctx.idempotencyKey ??
        createBookingKey(
          ctx.callerId,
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
      return toolRefusal(
        `Такая запись уже создавалась сегодня и отменена. Новую на то же время можно создать в кабинете Klendo.`,
        ErrorCode.BOOKING_IDEMPOTENCY_CONFLICT.code,
        this.support.line(booking, location, ctx.now),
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

/** A class goes by its session, so its time and master are compared with those the person saw. */
function isMoved(
  session: GroupSession,
  { start_at: start, staff_ids: staffIds }: Input,
  location: Location,
): boolean {
  return (
    (start !== undefined && start !== localStart(session.startAt, location)) ||
    (staffIds !== undefined && !staffIds.includes(session.staffId))
  );
}
