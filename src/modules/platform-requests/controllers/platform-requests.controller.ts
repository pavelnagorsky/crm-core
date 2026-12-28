import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiForbiddenResponse,
  ApiHeader,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { ApiResponse } from '../../../shared/dto/api-response.dto.js';
import { BaseResponseDto } from '../../../shared/dto/base-response.dto.js';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { Auth } from '../../auth/decorators/auth.decorator.js';
import { TokenPayload } from '../../auth/decorators/token-payload.decorator.js';
import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';
import { PlatformAdminGuard } from '../../auth/guards/platform-admin.guard.js';
import { REPLY_KEY_MAX_LENGTH } from '../constants/platform-requests.constants.js';
import { PlatformRequestCountsDto } from '../dto/platform-request-counts.dto.js';
import { PlatformRequestDetailsDto } from '../dto/platform-request-details.dto.js';
import { PlatformRequestDto } from '../dto/platform-request.dto.js';
import { PlatformRequestsFilterDto } from '../dto/platform-requests-filter.dto.js';
import { PlatformRequestsRequestDto } from '../dto/platform-requests-request.dto.js';
import { PlatformRequestsResponseDto } from '../dto/platform-requests-response.dto.js';
import { RequestTextDto } from '../dto/request-text.dto.js';
import { UpdatePlatformRequestDto } from '../dto/update-platform-request.dto.js';
import { PlatformRequestsService } from '../services/platform-requests.service.js';
import { RequestDetailsService } from '../services/request-details.service.js';
import { RequestListService } from '../services/request-list.service.js';
import { RequestRepliesService } from '../services/request-replies.service.js';

@ApiTags('Platform requests')
@Controller('admin/platform/requests')
@UseGuards(PlatformAdminGuard)
@Auth()
@ApiForbiddenResponse({ description: 'Only platform administrators' })
export class PlatformRequestsController {
  constructor(
    private readonly list: RequestListService,
    private readonly details: RequestDetailsService,
    private readonly requests: PlatformRequestsService,
    private readonly replies: RequestRepliesService,
  ) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'Requests from every channel',
    description: 'The newest first.',
  })
  @ApiOkResponse({ type: ApiResponse(PlatformRequestsResponseDto) })
  async search(
    @Query() dto: PlatformRequestsRequestDto,
  ): Promise<BaseResponseDto<PlatformRequestsResponseDto>> {
    const { items, totalItems } = await this.list.search(
      dto,
      dto.page,
      dto.pageSize,
      dto.orderBy,
      dto.orderDirection,
    );
    return BaseResponseDto.success(
      new PlatformRequestsResponseDto(
        items.map((item) => PlatformRequestDto.fromItem(item)),
        dto.page,
        dto.pageSize,
        totalItems,
      ),
    );
  }

  @Get('counts')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Numbers of the tabs under the same filters' })
  @ApiOkResponse({ type: ApiResponse(PlatformRequestCountsDto) })
  async counts(
    @Query() dto: PlatformRequestsFilterDto,
  ): Promise<BaseResponseDto<PlatformRequestCountsDto>> {
    return BaseResponseDto.success(
      PlatformRequestCountsDto.fromCounts(await this.list.counts(dto)),
    );
  }

  @Get(':id')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'A request: the conversation, the person, earlier requests',
  })
  @ApiOkResponse({ type: ApiResponse(PlatformRequestDetailsDto) })
  @ApiNotFoundResponse({ description: 'PLATFORM_REQUEST_NOT_FOUND' })
  async findOne(
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<BaseResponseDto<PlatformRequestDetailsDto>> {
    return BaseResponseDto.success(
      PlatformRequestDetailsDto.fromDetails(await this.details.find(id)),
    );
  }

  @Patch(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Change the status, the person or the business',
  })
  @ApiNoContentResponse()
  @ApiBadRequestResponse({ description: 'Nothing to change' })
  @ApiNotFoundResponse({
    description:
      'PLATFORM_REQUEST_NOT_FOUND, PLATFORM_REQUEST_LINK_NOT_FOUND: no such person or business',
  })
  @ApiConflictResponse({
    description:
      'PLATFORM_REQUEST_LED_BY_TELEGRAM: the bot leads the status of a talk',
  })
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdatePlatformRequestDto,
  ): Promise<void> {
    return this.requests.update(id, dto);
  }

  @Post(':id/replies')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Answer by email',
    description:
      'The request starts to wait for the client. A repeat with the same Idempotency-Key sends nothing.',
  })
  @ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    description: 'Up to 120 characters',
  })
  @ApiNoContentResponse()
  @ApiBadRequestResponse({ description: 'VALIDATION_ERROR' })
  @ApiNotFoundResponse({ description: 'PLATFORM_REQUEST_NOT_FOUND' })
  @ApiConflictResponse({
    description:
      'PLATFORM_REQUEST_HAS_NO_EMAIL, PLATFORM_REQUEST_LED_BY_TELEGRAM',
  })
  reply(
    @TokenPayload() payload: TokenPayloadDto,
    @Param('id', ParseUUIDPipe) id: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() dto: RequestTextDto,
  ): Promise<void> {
    const key = idempotencyKey?.trim();
    if (!key || key.length > REPLY_KEY_MAX_LENGTH)
      throw new AppException(
        ErrorCode.VALIDATION_ERROR,
        HttpStatus.BAD_REQUEST,
        [
          {
            field: 'Idempotency-Key',
            error: 'Idempotency-Key must be 1 to 120 characters',
          },
        ],
      );
    return this.replies.reply(id, payload.sub, dto.text, key);
  }

  @Post(':id/client-messages')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Write down what the client answered',
    description: 'The request goes back to work.',
  })
  @ApiNoContentResponse()
  @ApiNotFoundResponse({ description: 'PLATFORM_REQUEST_NOT_FOUND' })
  @ApiConflictResponse({ description: 'PLATFORM_REQUEST_LED_BY_TELEGRAM' })
  addClientMessage(
    @TokenPayload() payload: TokenPayloadDto,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RequestTextDto,
  ): Promise<void> {
    return this.replies.addClientMessage(id, payload.sub, dto.text);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Delete a request with its files and notes' })
  @ApiNoContentResponse()
  @ApiNotFoundResponse({ description: 'PLATFORM_REQUEST_NOT_FOUND' })
  remove(@Param('id', ParseUUIDPipe) id: string): Promise<void> {
    return this.requests.remove(id);
  }
}
