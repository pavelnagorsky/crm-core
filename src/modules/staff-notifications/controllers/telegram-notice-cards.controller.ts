import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import {
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { ApiResponse } from '../../../shared/dto/api-response.dto.js';
import { BaseResponseDto } from '../../../shared/dto/base-response.dto.js';
import { Auth } from '../../auth/decorators/auth.decorator.js';
import { TokenPayload } from '../../auth/decorators/token-payload.decorator.js';
import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';
import { LateClientAnswerDto } from '../dto/late-client-answer.dto.js';
import { OpenBookingCardDto } from '../dto/open-booking-card.dto.js';
import { OpenedBookingPlaceDto } from '../dto/opened-booking-place.dto.js';
import { SendRequestCardsDto } from '../dto/send-request-cards.dto.js';
import { SentRequestCardsDto } from '../dto/sent-request-cards.dto.js';
import { TelegramCardDetailsDto } from '../dto/telegram-card-details.dto.js';
import { LateClientAnswers } from '../services/late-client-answers.service.js';
import { OpenedBookingCards } from '../services/opened-booking-cards.service.js';
import { TelegramCardDetailsService } from '../services/telegram-card-details.service.js';
import { TelegramRequestCardsService } from '../services/telegram-request-cards.service.js';

/** What the cards of notifications hold; their sending belongs to the telegram module. */
@ApiTags('Telegram bot')
@Controller('telegram/cards')
@Auth()
export class TelegramNoticeCardsController {
  constructor(
    private readonly details: TelegramCardDetailsService,
    private readonly requests: TelegramRequestCardsService,
    private readonly opened: OpenedBookingCards,
    private readonly late: LateClientAnswers,
  ) {}

  @ApiOperation({
    summary: 'Get the card the person has open',
    description:
      'A booking or a client on the last screen, opened less than 30 minutes ago; null otherwise.',
  })
  @ApiOkResponse({
    type: ApiResponse(TelegramCardDetailsDto),
  })
  @Get('opened')
  @Header('Cache-Control', 'no-store')
  async openedCard(
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<TelegramCardDetailsDto | null>> {
    return BaseResponseDto.success(await this.details.opened(token.sub));
  }

  @ApiOperation({ summary: 'Get an own card with its booking as it is now' })
  @ApiOkResponse({ type: ApiResponse(TelegramCardDetailsDto) })
  @ApiNotFoundResponse({
    description:
      "Someone else's card, one older than 14 days or an opened one that is closed",
  })
  @Get(':id')
  @Header('Cache-Control', 'no-store')
  async getCard(
    @Param('id', ParseUUIDPipe) id: string,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<TelegramCardDetailsDto>> {
    return BaseResponseDto.success(await this.details.find(id, token.sub));
  }

  @ApiOperation({
    summary: 'Tell a late client that the salon waits',
    description:
      'The client reads it in the bot, every card of the booking names who has answered. A repeated call changes nothing.',
  })
  @ApiOkResponse({ type: ApiResponse(LateClientAnswerDto) })
  @ApiNotFoundResponse({ description: 'No such card for the person' })
  @ApiConflictResponse({
    description:
      'CLIENT_NOT_LATE: the booking was moved or closed since, or the person does not manage it',
  })
  @HttpCode(HttpStatus.OK)
  @Post(':id/wait')
  async wait(
    @Param('id', ParseUUIDPipe) id: string,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<LateClientAnswerDto>> {
    return BaseResponseDto.success({
      isFirst: await this.late.wait(id, token.sub),
    });
  }

  @ApiOperation({
    summary: 'Open a booking in the chat',
    description: 'The card comes through the outbox of the bot.',
  })
  @ApiCreatedResponse({ type: ApiResponse(OpenedBookingPlaceDto) })
  @ApiNotFoundResponse({
    description: 'No such booking for the person, or TELEGRAM_NOT_CONNECTED',
  })
  @ApiConflictResponse({ description: 'TELEGRAM_BRAND_CLOSED' })
  @Post('open')
  async openBooking(
    @Body() dto: OpenBookingCardDto,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<OpenedBookingPlaceDto>> {
    return BaseResponseDto.success({
      locationId: await this.opened.open(dto, token),
    });
  }

  @ApiOperation({
    summary: 'Send the open requests of a day as cards',
    description:
      'A new card for every request that waits for an answer and that the person may answer, up to 50.',
  })
  @ApiCreatedResponse({ type: ApiResponse(SentRequestCardsDto) })
  @ApiForbiddenResponse({
    description: 'Neither booking nor booking.own write',
  })
  @ApiNotFoundResponse({ description: 'TELEGRAM_NOT_CONNECTED' })
  @ApiConflictResponse({ description: 'TELEGRAM_BRAND_CLOSED' })
  @Post()
  async sendRequests(
    @Body() dto: SendRequestCardsDto,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<SentRequestCardsDto>> {
    return BaseResponseDto.success({
      count: await this.requests.send(dto.locationId, dto.day, token),
    });
  }
}
