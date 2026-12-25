import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import {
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
import { AssistantActionDto } from '../dto/assistant-action.dto.js';
import { ConfirmActionDto } from '../dto/confirm-action.dto.js';
import { AssistantActionsService } from '../services/assistant-actions.service.js';

/** Buttons under an action the AI offers. Each answers how the action looks now. */
@ApiTags('Assistant')
@Controller('assistant/actions/:id')
@Auth()
@ApiNotFoundResponse({ description: 'Unknown, erased or of another person' })
export class AssistantActionsController {
  constructor(private readonly actions: AssistantActionsService) {}

  @Post('confirm')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Do the offered action',
    description:
      'With the rights the person has now. A repeat does nothing and answers the outcome.',
  })
  @ApiOkResponse({ type: ApiResponse(AssistantActionDto) })
  async confirm(
    @TokenPayload() user: TokenPayloadDto,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { index }: ConfirmActionDto,
  ): Promise<BaseResponseDto<AssistantActionDto>> {
    return BaseResponseDto.success(
      AssistantActionDto.from(await this.actions.confirm(user.sub, id, index)),
    );
  }

  @Post('drop')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Leave everything as it is' })
  @ApiOkResponse({ type: ApiResponse(AssistantActionDto) })
  async drop(
    @TokenPayload() user: TokenPayloadDto,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<BaseResponseDto<AssistantActionDto>> {
    return BaseResponseDto.success(
      AssistantActionDto.from(await this.actions.drop(user.sub, id)),
    );
  }

  @Post('check')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Check an old action again',
    description: 'It gets fresh buttons, or the reason why it is not possible.',
  })
  @ApiOkResponse({ type: ApiResponse(AssistantActionDto) })
  async check(
    @TokenPayload() user: TokenPayloadDto,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<BaseResponseDto<AssistantActionDto>> {
    return BaseResponseDto.success(
      AssistantActionDto.from(await this.actions.check(user.sub, id)),
    );
  }
}
