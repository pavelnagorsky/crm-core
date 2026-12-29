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
  Put,
} from '@nestjs/common';
import {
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
import { ClientPromptResultDto } from '../dto/client-prompt-result.dto.js';
import { ClientPromptDto } from '../dto/client-prompt.dto.js';
import { ClientQuestionCardDto } from '../dto/client-question-card.dto.js';
import { ClientReplyResultDto } from '../dto/client-reply-result.dto.js';
import { ClientReplyDto } from '../dto/client-reply.dto.js';
import { MuteClientDto } from '../dto/mute-client.dto.js';
import { TelegramQuestions } from '../services/telegram-questions.service.js';

/** Questions of clients in the bot of the team. The right is checked for the location of each conversation. */
@ApiTags('Telegram bot')
@Controller('telegram/client-questions')
@Auth()
@ApiForbiddenResponse({ description: 'Does not lead bookings of the location' })
@ApiNotFoundResponse({ description: 'The conversation is gone' })
export class TelegramQuestionsController {
  constructor(private readonly questions: TelegramQuestions) {}

  @Post('reply')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Take a reply to a message of the bot',
    description:
      'What became of the question comes as a card through the outbox, not with NOT_A_QUESTION and UNCLEAR.',
  })
  @ApiOkResponse({ type: ApiResponse(ClientReplyResultDto) })
  async reply(
    @TokenPayload() user: TokenPayloadDto,
    @Body() { replyToMessageId, text, externalId }: ClientReplyDto,
  ): Promise<BaseResponseDto<ClientReplyResultDto>> {
    return BaseResponseDto.success({
      status: await this.questions.reply(
        user,
        replyToMessageId,
        text,
        externalId,
      ),
    });
  }

  @Get(':conversationId')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'The card as this person sees it now' })
  @ApiOkResponse({ type: ApiResponse(ClientQuestionCardDto) })
  async find(
    @TokenPayload() user: TokenPayloadDto,
    @Param('conversationId', ParseUUIDPipe) id: string,
  ): Promise<BaseResponseDto<ClientQuestionCardDto>> {
    return BaseResponseDto.success(await this.questions.card(user, id));
  }

  @Post(':conversationId/prompt')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Remember the message «Напишите ответ»',
    description: 'For a day a reply to it goes to the client.',
  })
  @ApiOkResponse({ type: ApiResponse(ClientPromptResultDto) })
  async prompt(
    @TokenPayload() user: TokenPayloadDto,
    @Param('conversationId', ParseUUIDPipe) id: string,
    @Body() { messageId }: ClientPromptDto,
  ): Promise<BaseResponseDto<ClientPromptResultDto>> {
    return BaseResponseDto.success({
      card: await this.questions.prompt(user, id, messageId),
    });
  }

  @Post(':conversationId/take')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: '«Подхватить»' })
  @ApiOkResponse({ type: ApiResponse(ClientQuestionCardDto) })
  async take(
    @TokenPayload() user: TokenPayloadDto,
    @Param('conversationId', ParseUUIDPipe) id: string,
  ): Promise<BaseResponseDto<ClientQuestionCardDto>> {
    return BaseResponseDto.success(await this.questions.take(user, id));
  }

  @Post(':conversationId/release')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: '«Вернуть боту»' })
  @ApiOkResponse({ type: ApiResponse(ClientQuestionCardDto) })
  async release(
    @TokenPayload() user: TokenPayloadDto,
    @Param('conversationId', ParseUUIDPipe) id: string,
  ): Promise<BaseResponseDto<ClientQuestionCardDto>> {
    return BaseResponseDto.success(await this.questions.release(user, id));
  }

  @Post(':conversationId/close')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: '«Закрыть вопрос»' })
  @ApiOkResponse({ type: ApiResponse(ClientQuestionCardDto) })
  async close(
    @TokenPayload() user: TokenPayloadDto,
    @Param('conversationId', ParseUUIDPipe) id: string,
  ): Promise<BaseResponseDto<ClientQuestionCardDto>> {
    return BaseResponseDto.success(await this.questions.close(user, id));
  }

  @Put(':conversationId/mute')
  @ApiOperation({ summary: '«Не отвечать этому человеку» and back' })
  @ApiOkResponse({ type: ApiResponse(ClientQuestionCardDto) })
  async mute(
    @TokenPayload() user: TokenPayloadDto,
    @Param('conversationId', ParseUUIDPipe) id: string,
    @Body() { muted }: MuteClientDto,
  ): Promise<BaseResponseDto<ClientQuestionCardDto>> {
    return BaseResponseDto.success(await this.questions.mute(user, id, muted));
  }
}
