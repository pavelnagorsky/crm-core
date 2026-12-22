import { Injectable } from '@nestjs/common';
import { Location } from '@prisma/client';
import { BookingAccessService } from '../../../bookings/services/booking-access.service.js';
import { recountedServices } from '../../../bookings/rules/booking-create-request.rules.js';
import { AppException } from '../../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';
import { moneyText } from '../../format/money-text.js';
import { ToolResult } from '../../interfaces/tool-result.interface.js';
import { ToolRunContext } from '../../interfaces/tool-run-context.interface.js';
import { toolError } from '../../utils/tool-result.js';
import { FreeStarts } from './free-starts.js';

type Recount = ReturnType<typeof recountedServices>;

/** What create_booking needs from its input to word a refusal. */
interface CreateRequest {
  service_ids?: string[];
  start_at?: string;
  staff_ids?: string[];
}

/**
 * Refusals of create_booking that carry fresh data: the new price or staff of the dialog's 409, or free starts of the
 * day. Nothing was created; the model tells the person and calls again with what the answer gives.
 */
@Injectable()
export class CreateBookingRefusals {
  constructor(
    private readonly access: BookingAccessService,
    private readonly freeStarts: FreeStarts,
  ) {}

  /** Null for an error without fresh data: the executor words it. */
  async answer(
    error: AppException,
    input: CreateRequest,
    location: Location,
    ctx: ToolRunContext,
  ): Promise<ToolResult | null> {
    switch (error.errorCode) {
      case ErrorCode.PRICE_CHANGED.code:
        return this.priceChanged(error.payload as Recount, input, location);
      case ErrorCode.BOOKING_STAFF_CHANGED.code:
        return this.staffChanged(error.payload as Recount, location);
      case ErrorCode.BOOKING_SLOT_UNAVAILABLE.code:
      case ErrorCode.BOOKING_NO_STAFF_AVAILABLE.code:
        return input.start_at && input.service_ids
          ? this.taken(error.errorCode, input, location, ctx)
          : null;
      default:
        return null;
    }
  }

  /**
   * The price differs from the one the model saw. When a staff member it chose is busy, the rule picks another at
   * another price: the client is told of both.
   */
  private priceChanged(
    recount: Recount,
    input: CreateRequest,
    location: Location,
  ): ToolResult {
    const was = recount.expectedTotal
      ? `было ${moneyText(recount.expectedTotal, location.currency)}, `
      : '';
    const swapped = recount.items.filter(
      (item, index) =>
        input.staff_ids?.[index] !== undefined &&
        input.staff_ids[index] !== item.staffId,
    );
    const staff = swapped.length
      ? ` Сотрудник другой: ${swapped.map((item) => `${item.serviceTitle} - ${item.staffName}`).join(', ')}.`
      : '';
    return toolError(
      `Цена изменилась: ${was}сейчас ${moneyText(recount.total, location.currency)}.${staff} Запись не создана. Скажите клиенту новую цену${staff ? ' и сотрудника' : ''} и, если подходит, повторите с expected_total=${recount.total} staff_ids=${this.staffIds(recount)}.`,
      ErrorCode.PRICE_CHANGED.code,
    );
  }

  private staffChanged(recount: Recount, location: Location): ToolResult {
    const team = recount.items
      .map((item) => `${item.serviceTitle} - ${item.staffName}`)
      .join(', ');
    return toolError(
      `Сотрудник, которого вы видели, уже занят в это время. Свободны: ${team}, цена ${moneyText(recount.total, location.currency)}. Запись не создана. Если клиенту подходит, повторите с staff_ids=${this.staffIds(recount)} expected_total=${recount.total}.`,
      ErrorCode.BOOKING_STAFF_CHANGED.code,
    );
  }

  private async taken(
    code: string,
    input: CreateRequest,
    location: Location,
    ctx: ToolRunContext,
  ): Promise<ToolResult> {
    const [day, time] = input.start_at!.split('T');
    const starts = await this.freeStarts.around(
      location,
      day,
      { serviceIds: input.service_ids },
      await this.access.readStaffId(ctx.user, location.id),
      ctx.now,
    );
    const reason =
      code === ErrorCode.BOOKING_NO_STAFF_AVAILABLE.code
        ? `В ${time} нет свободного сотрудника для этих услуг.`
        : `${time} уже занято.`;
    return toolError(
      `${reason} Запись не создана. ${this.freeStarts.text(starts)} Сотрудника и цену для записи даст find_free_slots.`,
      code,
    );
  }

  private staffIds(recount: Recount): string {
    return recount.items.map((item) => item.staffId).join(',');
  }
}
