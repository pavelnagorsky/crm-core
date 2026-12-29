import { Injectable } from '@nestjs/common';
import { BookingStatus } from '@prisma/client';
import { z } from 'zod';
import { BrandService } from '../../../brand/services/brand.service.js';
import { validateDto } from '../../../../shared/validation/validate-dto.js';
import { auditActorFromToken } from '../../../audit/utils/audit-actor-from-token.js';
import { BookingsFacade } from '../../../bookings/bookings.facade.js';
import { StaffUpdateBookingStatusDto } from '../../../bookings/dto/staff-booking-versioned.dto.js';
import { BookingWithItems } from '../../../bookings/interfaces/booking-with-items.interface.js';
import { atShownVersion } from '../../../bookings/rules/at-shown-version.rules.js';
import { BookingAccessService } from '../../../bookings/services/booking-access.service.js';
import { AiAction } from '../../enums/ai-action.enum.js';
import { ToolAudience } from '../../enums/tool-audience.enum.js';
import { ToolKind } from '../../enums/tool-kind.enum.js';
import { NO_NOTICE } from '../../format/client-notice-text.js';
import {
  bookingRefInput,
  locationIdInput,
} from '../../inputs/common.inputs.js';
import { AssistantTool } from '../../interfaces/assistant-tool.interface.js';
import { ToolPreviewResult } from '../../interfaces/tool-preview.interface.js';
import { ToolResult } from '../../interfaces/tool-result.interface.js';
import { ToolRunContext } from '../../interfaces/tool-run-context.interface.js';
import { actionPermissions } from '../../utils/tool-access.js';
import {
  locationRequired,
  toolRefusal,
  toolText,
} from '../../utils/tool-result.js';
import {
  BookingActionSupport,
  CheckedBooking,
} from './booking-action-support.js';

const input = z.object({
  location_id: locationIdInput,
  ...bookingRefInput,
});

type Input = z.infer<typeof input>;

/** A visit completes by itself when its time is over, so a no-show is most often said of a completed one. */
const MARKED: readonly BookingStatus[] = [
  BookingStatus.PENDING,
  BookingStatus.CONFIRMED,
  BookingStatus.COMPLETED,
];

/** PATCH locations/:id/bookings/:id/status to NO_SHOW for a visit that has started; a completed one also needs order-return:write. */
@Injectable()
export class MarkNoShowTool implements AssistantTool<Input> {
  readonly name = 'mark_no_show';
  readonly description =
    'Mark that the client did not come (status «Неявка»): to a visit that has already started, also when its status is «Завершена». Pass booking_id and version from the booking line. «Не пришла» is said of the latest visit that has started, today or earlier, never of a future one.';
  readonly input = input;
  readonly audience = ToolAudience.SALON;
  readonly kind = ToolKind.WRITE;
  readonly permissions = actionPermissions(AiAction.BOOKINGS);

  constructor(
    private readonly bookings: BookingsFacade,
    private readonly access: BookingAccessService,
    private readonly support: BookingActionSupport,
    private readonly brands: BrandService,
  ) {}

  async preview(input: Input, ctx: ToolRunContext): Promise<ToolPreviewResult> {
    const checked = await this.check(input, ctx);
    if ('refusal' in checked) return checked;
    const { location, current } = checked;
    const facts = this.support.facts(current, location, ctx.now);
    const isCompleted = current.status === BookingStatus.COMPLETED;
    const writesOff =
      current.items.some((item) => item.abonementAccountId) &&
      (await this.brands.abonementNoShowWritesOff(location.brandId));
    return {
      preview: {
        titles: {
          ask: 'Отметить неявку?',
          done: 'Отмечена неявка',
          notDone: 'Неявка не отмечена',
        },
        ...facts,
        lines: [
          ...facts.lines,
          ...(writesOff ? ['Посещение спишется с абонемента'] : []),
          ...(isCompleted
            ? [
                'Визит уже завершён, начисление мастеру отменится',
                'Если клиент платил, оформите возврат в Klendo',
              ]
            : []),
        ],
        changes: [],
        quote: null,
        notice: NO_NOTICE,
        confirm: [{ label: 'Отметить неявку', danger: isCompleted }],
        drop: 'Не отмечать',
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
      'Отмечена неявка.',
      booking,
      location,
      ctx.now,
      NO_NOTICE,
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
    const line = this.support.line(found, location, ctx.now);
    if (found.status === BookingStatus.NO_SHOW)
      return { refusal: toolText([`Неявка уже отмечена: ${line}`]) };
    if (!MARKED.includes(found.status))
      return {
        refusal: toolRefusal(
          'Эта запись отменена или возвращена, неявку по ней не отмечают.',
          'BOOKING_CLOSED',
          `Эта: ${line}`,
        ),
      };
    if (found.startAt > ctx.now)
      return {
        refusal: toolRefusal(
          'Визит ещё не начался. Неявку отмечают после начала.',
          'BOOKING_STATUS_BEFORE_START',
          `Эта: ${line}`,
        ),
      };
    const dto = validateDto(StaffUpdateBookingStatusDto, {
      expectedVersion: input.version,
      status: BookingStatus.NO_SHOW,
    });
    const current = atShownVersion(found, dto);
    await this.access.assertStatusChange(ctx.user, current, dto.status);
    return { location, current, dto };
  }
}
