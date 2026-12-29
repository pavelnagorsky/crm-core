import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
} from '@nestjs/common';
import {
  ApiAcceptedResponse,
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiForbiddenResponse,
  ApiGoneResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiResponse as ApiAnyResponse,
  ApiTags,
  ApiTooManyRequestsResponse,
} from '@nestjs/swagger';
import { ApiResponse } from '../../../shared/dto/api-response.dto.js';
import { BaseResponseDto } from '../../../shared/dto/base-response.dto.js';
import { Auth } from '../../auth/decorators/auth.decorator.js';
import { TokenPayload } from '../../auth/decorators/token-payload.decorator.js';
import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';
import { AskAssistantDto } from '../dto/ask-assistant.dto.js';
import { AssistantRequestDto } from '../dto/assistant-request.dto.js';
import { AssistantWaitingDto } from '../dto/assistant-waiting.dto.js';
import { StopAssistantDto } from '../dto/stop-assistant.dto.js';
import { questionOf } from '../rules/question-of.js';
import { AssistantAskService } from '../services/assistant-ask.service.js';
import { AssistantRequestsService } from '../services/assistant-requests.service.js';

/** Questions to the AI of Klendo. The answer comes later, to the Telegram of the person. */
@ApiTags('Assistant')
@Controller('assistant')
@Auth()
export class AssistantChatController {
  constructor(
    private readonly asking: AssistantAskService,
    private readonly requests: AssistantRequestsService,
  ) {}

  @Post('messages')
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiOperation({
    summary: 'Ask the AI',
    description:
      'Exactly one of `text`, `choice`, `retry`, `invite` and `reviewCard`.',
  })
  @ApiAcceptedResponse({ type: ApiResponse(AssistantRequestDto) })
  @ApiAnyResponse({
    status: HttpStatus.PAYMENT_REQUIRED,
    description:
      'AI_OFF with `{ brandId }`; AI_ALLOWANCE_OVER with `{ brandId, limit, renewsOn }`',
  })
  @ApiBadRequestResponse({ description: 'None or several of them' })
  @ApiForbiddenResponse({ description: 'No access to the business' })
  @ApiConflictResponse({ description: 'AI_BUSY; REVIEW_ALREADY_REPLIED' })
  @ApiGoneResponse({ description: 'AI_BUTTON_OLD' })
  @ApiTooManyRequestsResponse({ description: 'AI_DAILY_LIMIT' })
  async ask(
    @TokenPayload() user: TokenPayloadDto,
    @Body() dto: AskAssistantDto,
  ): Promise<BaseResponseDto<AssistantRequestDto>> {
    const request = await this.asking.ask(user, questionOf(dto));
    const pressed = dto.choice
      ? await this.asking.pressed(user.sub, dto.choice)
      : null;
    return BaseResponseDto.success(AssistantRequestDto.from(request, pressed));
  }

  @Get('waiting')
  @ApiOperation({
    summary: 'What the AI waits for from the person',
    description:
      'Tells a short word («нет», «завтра») said to the AI from one said to the bot.',
  })
  @ApiOkResponse({ type: ApiResponse(AssistantWaitingDto) })
  async waiting(
    @TokenPayload() user: TokenPayloadDto,
  ): Promise<BaseResponseDto<AssistantWaitingDto>> {
    return BaseResponseDto.success(
      AssistantWaitingDto.from(await this.requests.waiting(user.sub)),
    );
  }

  @Post('stop')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Stop the answer that is being made' })
  @ApiNoContentResponse()
  async stop(
    @TokenPayload() user: TokenPayloadDto,
    @Body() dto: StopAssistantDto,
  ): Promise<void> {
    await this.requests.stop(user.sub, dto.draftId);
  }
}
