import {
  Controller,
  Get,
  Header,
  Param,
  ParseUUIDPipe,
  Query,
} from '@nestjs/common';
import {
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { ApiResponse } from '../../../../shared/dto/api-response.dto.js';
import { BaseResponseDto } from '../../../../shared/dto/base-response.dto.js';
import { Claim } from '../../../access/enums/claim.enum.js';
import { Read, Write } from '../../../access/utils/permission.js';
import { Permissions } from '../../../auth/decorators/permissions.decorator.js';
import { TokenPayload } from '../../../auth/decorators/token-payload.decorator.js';
import { TokenPayloadDto } from '../../../auth/dto/token-payload.dto.js';
import { BookingAccessService } from '../../../bookings/services/booking-access.service.js';
import { DayBoardRequestDto } from '../../dto/day-board-request.dto.js';
import { DayBoardDto } from '../../dto/day-board.dto.js';
import { MovePreviewRequestDto } from '../../dto/move-preview-request.dto.js';
import { MovePreviewDto } from '../../dto/move-preview.dto.js';
import { DayBoardService } from '../services/day-board.service.js';
import { MovePreviewService } from '../services/move-preview.service.js';

/** The day and the move check of the Telegram bot (docs/telegram-bot-api.md). */
@ApiTags('Calendar')
@Controller('locations/:locationId')
export class DayBoardController {
  constructor(
    private readonly board: DayBoardService,
    private readonly moves: MovePreviewService,
    private readonly access: BookingAccessService,
  ) {}

  @ApiOperation({
    summary: 'Get the day of a location person by person',
    description:
      'Shifts, bookings and free windows. booking read: everyone; booking.own read: only the caller.',
  })
  @ApiOkResponse({ type: ApiResponse(DayBoardDto) })
  @ApiNotFoundResponse({ description: 'Location not found' })
  @Permissions([Read(Claim.BOOKING), Read(Claim.BOOKING_OWN)])
  @Get('day-board')
  @Header('Cache-Control', 'no-store')
  async getDayBoard(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Query() dto: DayBoardRequestDto,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<DayBoardDto>> {
    return BaseResponseDto.success(
      await this.board.read(
        locationId,
        dto.day,
        await this.access.readStaffId(token, locationId),
      ),
    );
  }

  @ApiOperation({
    summary: 'Check a move of a booking',
    description:
      'Nothing is written. Refuses as PUT bookings/:id would: someone else booking, a participant of a group class, a staff member who does not perform the service.',
  })
  @ApiOkResponse({ type: ApiResponse(MovePreviewDto) })
  @ApiNotFoundResponse({
    description: 'Booking not found, BOOKING_STAFF_NOT_FOUND',
  })
  @Permissions([Write(Claim.BOOKING), Write(Claim.BOOKING_OWN)])
  @Get('bookings/:bookingId/move-preview')
  @Header('Cache-Control', 'no-store')
  async getMovePreview(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Param('bookingId', ParseUUIDPipe) bookingId: string,
    @Query() dto: MovePreviewRequestDto,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<MovePreviewDto>> {
    return BaseResponseDto.success(
      await this.moves.preview(locationId, bookingId, dto, token),
    );
  }
}
