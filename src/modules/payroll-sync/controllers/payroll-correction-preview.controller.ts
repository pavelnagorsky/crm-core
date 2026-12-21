import {
  BadRequestException,
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { ApiResponse } from '../../../shared/dto/api-response.dto.js';
import { BaseResponseDto } from '../../../shared/dto/base-response.dto.js';
import { Claim } from '../../access/enums/claim.enum.js';
import { Write } from '../../access/utils/permission.js';
import { Permissions } from '../../auth/decorators/permissions.decorator.js';
import { TokenPayload } from '../../auth/decorators/token-payload.decorator.js';
import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';
import { BookingsFacade } from '../../bookings/bookings.facade.js';
import { BookingWithItems } from '../../bookings/interfaces/booking-with-items.interface.js';
import { BookingAccessService } from '../../bookings/services/booking-access.service.js';
import { PayrollCorrectionPreviewRequestDto } from '../dto/payroll-correction-preview-request.dto.js';
import { PayrollCorrectionPreviewResponseDto } from '../dto/payroll-correction-preview-response.dto.js';
import { PayrollCorrectionPreviewItemDto } from '../dto/payroll-correction-preview-item.dto.js';
import { PayrollCorrectionPreviewService } from '../services/payroll-correction-preview.service.js';

@ApiTags('Payroll')
@Controller('locations/:locationId/payroll')
export class PayrollCorrectionPreviewController {
  constructor(
    private readonly bookings: BookingsFacade,
    private readonly access: BookingAccessService,
    private readonly previews: PayrollCorrectionPreviewService,
  ) {}

  @ApiOperation({
    summary: 'Preview the payroll corrections of a booking action',
    description:
      'Corrections the action would make in closed periods. Read-only, nothing is saved (docs/refactoring-plan.md, D3). Send exactly one action with the body the action itself takes: update or reschedule (PUT bookings/:id), status (PATCH bookings/:id/status), cancel (POST bookings/:id/cancel) or delete (DELETE bookings/:id). The booking is built as the action would leave it (moved items, custom prices, repricing, completion by a payment) and goes through the commission calculation and placement of the payroll sync, against the commission rows of the visit now. Returns the corrections of days in approved or paid periods: each lands on the first open day (placedOn) with the day it corrects (correctsEarnedOn), summed by master and both days, zero sums dropped. Empty: the action changes nothing in a closed period, show no warning. Changes inside open periods are never listed. Same permissions as the action; the action fails here with the same errors (BOOKING_STATUS_BEFORE_START, BOOKING_ALREADY_CANCELLED, BOOKING_REPRICE_*, slot and staff checks of a move). The real action is not refused by a closed period: send the manager comment as its payrollNote.',
  })
  @ApiOkResponse({ type: ApiResponse(PayrollCorrectionPreviewResponseDto) })
  @ApiBadRequestResponse({
    description:
      'Not exactly one action; validation errors of the action body; BOOKING_STATUS_BEFORE_START; BOOKING_REPRICE_COMPLETED; BOOKING_INVALID_INTERVAL; BOOKING_STAFF_ASSIGNMENT_OVERLAP; BOOKING_CUSTOM_TIME_MANUAL_ONLY; BOOKING_CLIENT_CONFLICT',
  })
  @ApiNotFoundResponse({
    description:
      'Booking not found in the location; BOOKING_ITEM_NOT_FOUND; BOOKING_STAFF_NOT_FOUND; BOOKING_CLIENT_NOT_FOUND',
  })
  @ApiConflictResponse({
    description:
      'BOOKING_ALREADY_CANCELLED (cancel); PRICE_CHANGED and BOOKING_REPRICE_UNAVAILABLE (update with repricing)',
  })
  @ApiForbiddenResponse({
    description:
      'The permissions of the action: update and reschedule as PUT bookings/:id (sale-price:override for custom prices and picked discounts, order:write for confirmProductItemIds, booking:write for a completed visit), status and cancel as theirs (order-return:write for a completed visit), delete needs booking-delete:write (and order-return:write for a completed visit). booking.own:write only for visits of the caller',
  })
  @Permissions([
    Write(Claim.BOOKING),
    Write(Claim.BOOKING_OWN),
    Write(Claim.BOOKING_DELETE),
  ])
  @HttpCode(HttpStatus.OK)
  @Post('correction-preview')
  async preview(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Body() dto: PayrollCorrectionPreviewRequestDto,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<PayrollCorrectionPreviewResponseDto>> {
    const actions = [
      dto.update,
      dto.reschedule,
      dto.status,
      dto.cancel,
      dto.delete,
    ].filter((action) => action !== undefined);
    if (actions.length !== 1)
      throw new BadRequestException(
        'Exactly one of update, reschedule, status, cancel, delete is required',
      );
    const current = await this.bookings.findByIdInLocation(
      locationId,
      dto.bookingId,
    );
    const draft = await this.draft(token, current, dto);
    const corrections = await this.previews.preview(current, draft);
    return BaseResponseDto.success({
      corrections: corrections.map((correction) =>
        PayrollCorrectionPreviewItemDto.fromPreview(correction),
      ),
    });
  }

  /** The booking as the action would leave it, after the permission checks of the action. */
  private async draft(
    token: TokenPayloadDto,
    current: BookingWithItems,
    dto: PayrollCorrectionPreviewRequestDto,
  ): Promise<BookingWithItems> {
    const edit = dto.update ?? dto.reschedule;
    if (edit) {
      await this.access.assertUpdate(token, current, edit);
      return this.bookings.draftUpdate(current, edit);
    }
    if (dto.status) {
      await this.access.assertStatusChange(token, current, dto.status);
      return this.bookings.draftStatus(current, dto.status);
    }
    if (dto.cancel) {
      await this.access.assertCancel(token, current);
      return this.bookings.draftCancel(current);
    }
    this.access.assertDelete(token, current);
    return this.bookings.draftDelete(current);
  }
}
