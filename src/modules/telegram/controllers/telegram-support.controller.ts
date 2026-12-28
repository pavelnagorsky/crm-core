import {
  Body,
  Controller,
  Header,
  HttpCode,
  HttpStatus,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  ApiHeader,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { ApiResponse } from '../../../shared/dto/api-response.dto.js';
import { BaseResponseDto } from '../../../shared/dto/base-response.dto.js';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { FindTelegramSupportPersonDto } from '../dto/find-telegram-support-person.dto.js';
import { TelegramSupportPersonDto } from '../dto/telegram-support-person.dto.js';
import { TelegramBotKeyGuard } from '../guards/telegram-bot-key.guard.js';
import { TelegramSupportService } from '../services/telegram-support.service.js';

/** The support bot, by the key of the bots; closed from outside by nginx. */
@ApiTags('Telegram bot')
@ApiHeader({ name: 'X-Bot-Key', required: true })
@ApiUnauthorizedResponse({ description: 'Wrong key of the bot' })
@Controller('telegram/support')
@UseGuards(TelegramBotKeyGuard)
export class TelegramSupportController {
  constructor(private readonly support: TelegramSupportService) {}

  @Post('person')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Who writes to support: name, email, businesses' })
  @ApiOkResponse({ type: ApiResponse(TelegramSupportPersonDto) })
  @ApiNotFoundResponse({ description: 'TELEGRAM_NOT_CONNECTED' })
  async person(
    @Body() dto: FindTelegramSupportPersonDto,
  ): Promise<BaseResponseDto<TelegramSupportPersonDto>> {
    const person = await this.support.findPerson(BigInt(dto.telegramUserId));
    if (!person)
      throw new AppException(
        ErrorCode.TELEGRAM_NOT_CONNECTED,
        HttpStatus.NOT_FOUND,
      );
    return BaseResponseDto.success(person);
  }
}
