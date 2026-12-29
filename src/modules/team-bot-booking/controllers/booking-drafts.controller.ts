import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import {
  ApiConflictResponse,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiTooManyRequestsResponse,
} from '@nestjs/swagger';
import { ApiResponse } from '../../../shared/dto/api-response.dto.js';
import { BaseResponseDto } from '../../../shared/dto/base-response.dto.js';
import { Auth } from '../../auth/decorators/auth.decorator.js';
import { TokenPayload } from '../../auth/decorators/token-payload.decorator.js';
import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';
import { BookingDraftMessageDto } from '../dto/booking-draft-message.dto.js';
import { BookingDraftTextDto } from '../dto/booking-draft-text.dto.js';
import { BookingDraftDto } from '../dto/booking-draft.dto.js';
import { ChangeBookingDraftDto } from '../dto/change-booking-draft.dto.js';
import { DroppedBookingDraftDto } from '../dto/dropped-booking-draft.dto.js';
import { OpenBookingDraftDto } from '../dto/open-booking-draft.dto.js';
import { SaveBookingDraftDto } from '../dto/save-booking-draft.dto.js';
import { ViewBookingDraftDto } from '../dto/view-booking-draft.dto.js';
import { BookingDrafts } from '../services/booking-drafts.service.js';

@ApiTags('Telegram bot')
@Controller('telegram/booking-drafts')
@Auth()
@ApiForbiddenResponse({
  description: 'Neither booking nor booking.own write in the location',
})
@ApiConflictResponse({ description: 'TELEGRAM_BRAND_CLOSED' })
export class BookingDraftsController {
  constructor(private readonly drafts: BookingDrafts) {}

  @ApiOperation({ summary: 'Start a booking with what is known already' })
  @ApiOkResponse({ type: ApiResponse(BookingDraftDto) })
  @ApiNotFoundResponse({
    description: 'No such booking, or TELEGRAM_NOT_CONNECTED',
  })
  @Post()
  @HttpCode(HttpStatus.OK)
  async open(
    @Body() dto: OpenBookingDraftDto,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<BookingDraftDto>> {
    return BaseResponseDto.success(await this.drafts.open(dto, token));
  }

  @ApiOperation({
    summary: 'A text for the booking the person is busy with',
    description:
      'A client, a service, a length or a master by the step; `day` and `time` are read by the bot.',
  })
  @ApiOkResponse({ type: ApiResponse(BookingDraftDto) })
  @ApiNotFoundResponse({ description: 'BOOKING_DRAFT_GONE' })
  @ApiTooManyRequestsResponse({
    description: 'TOO_MANY_REQUESTS: searches of clients for a day',
  })
  @Post('text')
  @HttpCode(HttpStatus.OK)
  async typed(
    @Body() dto: BookingDraftTextDto,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<BookingDraftDto>> {
    return BaseResponseDto.success(await this.drafts.typed(dto, token));
  }

  @ApiOperation({ summary: 'Forget the booking the person is busy with' })
  @ApiOkResponse({ type: ApiResponse(DroppedBookingDraftDto) })
  @ApiNotFoundResponse({ description: 'BOOKING_DRAFT_GONE: there is none' })
  @Delete('current')
  async dropCurrent(
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<DroppedBookingDraftDto>> {
    return BaseResponseDto.success(await this.drafts.dropCurrent(token));
  }

  @ApiOperation({ summary: 'The step of the booking now' })
  @ApiOkResponse({ type: ApiResponse(BookingDraftDto) })
  @ApiNotFoundResponse({ description: 'BOOKING_DRAFT_GONE' })
  @Get(':id')
  @Header('Cache-Control', 'no-store')
  async get(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() { categoryId }: ViewBookingDraftDto,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<BookingDraftDto>> {
    return BaseResponseDto.success(
      await this.drafts.get(id, token, categoryId),
    );
  }

  @ApiOperation({ summary: 'Answer a step by a button' })
  @ApiOkResponse({ type: ApiResponse(BookingDraftDto) })
  @ApiNotFoundResponse({ description: 'BOOKING_DRAFT_GONE' })
  @Patch(':id')
  async change(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ChangeBookingDraftDto,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<BookingDraftDto>> {
    return BaseResponseDto.success(await this.drafts.change(id, dto, token));
  }

  @ApiOperation({ summary: 'Which message shows the step now' })
  @ApiNoContentResponse()
  @ApiNotFoundResponse({ description: 'BOOKING_DRAFT_GONE' })
  @Put(':id/message')
  @HttpCode(HttpStatus.NO_CONTENT)
  async setMessage(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { messageId }: BookingDraftMessageDto,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<void> {
    await this.drafts.setMessage(id, messageId, token);
  }

  @ApiOperation({
    summary: 'Book what the check showed',
    description:
      'The step DONE with `bookingId`; a repeat answers with the same booking. An older check, a taken time, another price or master books nothing: the answer shows the draft as it is now.',
  })
  @ApiOkResponse({ type: ApiResponse(BookingDraftDto) })
  @ApiNotFoundResponse({ description: 'BOOKING_DRAFT_GONE' })
  @Post(':id/save')
  @HttpCode(HttpStatus.OK)
  async save(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version }: SaveBookingDraftDto,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<BookingDraftDto>> {
    return BaseResponseDto.success(await this.drafts.save(id, version, token));
  }

  @ApiOperation({ summary: 'Forget the booking' })
  @ApiOkResponse({ type: ApiResponse(DroppedBookingDraftDto) })
  @Delete(':id')
  async drop(
    @Param('id', ParseUUIDPipe) id: string,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<DroppedBookingDraftDto>> {
    return BaseResponseDto.success(await this.drafts.drop(id, token));
  }
}
