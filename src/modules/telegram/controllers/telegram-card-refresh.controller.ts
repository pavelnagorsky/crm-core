import {
  Controller,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import {
  ApiAcceptedResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { BaseResponseDto } from '../../../shared/dto/base-response.dto.js';
import { Auth } from '../../auth/decorators/auth.decorator.js';
import { TokenPayload } from '../../auth/decorators/token-payload.decorator.js';
import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';
import { TelegramCardsService } from '../services/telegram-cards.service.js';

/** The message of a card, whatever its kind; what a card shows belongs to the owner of the kind. */
@ApiTags('Telegram bot')
@Controller('telegram/cards')
@Auth()
export class TelegramCardRefreshController {
  constructor(private readonly cards: TelegramCardsService) {}

  @Post(':id/refresh')
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiOperation({
    summary: 'Draw a card in the chat again',
    description: 'Even when nothing changed: the bot shows a step of its own.',
  })
  @ApiAcceptedResponse({ type: BaseResponseDto })
  @ApiNotFoundResponse({
    description: "Someone else's card or one older than 14 days",
  })
  async refresh(
    @Param('id', ParseUUIDPipe) id: string,
    @TokenPayload() user: TokenPayloadDto,
  ): Promise<BaseResponseDto<null>> {
    await this.cards.refreshOwn(id, user.sub);
    return BaseResponseDto.success(null);
  }

  @Post(':id/close')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'The message of an opened card shows something else from now on',
    description:
      'A booking or a client the person opened; changes of it are not drawn any more.',
  })
  @ApiNoContentResponse()
  @ApiNotFoundResponse({
    description: 'Not an own opened card, or one older than 14 days',
  })
  async close(
    @Param('id', ParseUUIDPipe) id: string,
    @TokenPayload() user: TokenPayloadDto,
  ): Promise<void> {
    await this.cards.closeOwn(id, user.sub);
  }
}
