import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiHeader,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { ApiResponse } from '../../../shared/dto/api-response.dto.js';
import { BaseResponseDto } from '../../../shared/dto/base-response.dto.js';
import { PaginationRequestDto } from '../../../shared/dto/pagination-request.dto.js';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { Claim } from '../../access/enums/claim.enum.js';
import { Read, Write } from '../../access/utils/permission.js';
import { auditActorFromToken } from '../../audit/utils/audit-actor-from-token.js';
import { Permissions } from '../../auth/decorators/permissions.decorator.js';
import { TokenPayload } from '../../auth/decorators/token-payload.decorator.js';
import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';
import { MailingCampaignPreviewRequestDto } from '../dto/mailing-campaign-preview-request.dto.js';
import { MailingCampaignPreviewDto } from '../dto/mailing-campaign-preview.dto.js';
import { MailingCampaignSearchResponseDto } from '../dto/mailing-campaign-search-response.dto.js';
import { MailingCampaignDto } from '../dto/mailing-campaign.dto.js';
import { SaveMailingCampaignDto } from '../dto/save-mailing-campaign.dto.js';
import { MailingCampaignRulesService } from '../services/mailing-campaign-rules.service.js';
import { MailingCampaignsService } from '../services/mailing-campaigns.service.js';

const KEY_MAX_LENGTH = 120;
const SAVE_ERRORS =
  'VALIDATION_ERROR (filters), SMS_TEXT_* ({ field: "text" }), MAILING_PROMOTION_INVALID, MAILING_CAMPAIGN_SCHEDULE_INVALID';

@ApiTags('Mailings')
@Controller('brands/:brandId/mailings/campaigns')
export class MailingCampaignsController {
  constructor(
    private readonly campaigns: MailingCampaignsService,
    private readonly rules: MailingCampaignRulesService,
  ) {}

  @ApiOperation({
    summary: 'Preview the audience of a one-off mailing',
    description: 'How many clients it reaches now, and why the others are skipped.',
  })
  @ApiOkResponse({ type: ApiResponse(MailingCampaignPreviewDto) })
  @ApiBadRequestResponse({ description: 'VALIDATION_ERROR (filters)' })
  @Permissions(Write(Claim.MAILING))
  @Post('preview')
  @HttpCode(HttpStatus.OK)
  async preview(
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Body() dto: MailingCampaignPreviewRequestDto,
  ): Promise<BaseResponseDto<MailingCampaignPreviewDto>> {
    return BaseResponseDto.success(await this.rules.preview(brandId, dto.filters));
  }

  @ApiOperation({
    summary: 'Create a one-off mailing',
    description:
      'Sent now or planned. Without scheduledAt the mailing goes into the SMS queue in this request, in batches of 500 clients (status SENDING while they go, then SENT). With scheduledAt it is SCHEDULED. A repeat with the same Idempotency-Key returns the first mailing and sends nothing.',
  })
  @ApiHeader({ name: 'Idempotency-Key', required: true, description: 'Up to 120 characters.' })
  @ApiOkResponse({ type: ApiResponse(MailingCampaignDto) })
  @ApiBadRequestResponse({ description: `${SAVE_ERRORS}, MAILING_AUDIENCE_EMPTY, VALIDATION_ERROR (Idempotency-Key)` })
  @Permissions(Write(Claim.MAILING))
  @Post()
  @HttpCode(HttpStatus.OK)
  async create(
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() dto: SaveMailingCampaignDto,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<MailingCampaignDto>> {
    const key = idempotencyKey?.trim();
    if (!key || key.length > KEY_MAX_LENGTH)
      throw new AppException(ErrorCode.VALIDATION_ERROR, HttpStatus.BAD_REQUEST, [
        { field: 'Idempotency-Key', error: 'Idempotency-Key must be 1 to 120 characters' },
      ]);
    return BaseResponseDto.success(
      await this.campaigns.create(brandId, key, dto, auditActorFromToken(token, brandId), token.sub),
    );
  }

  @ApiOperation({
    summary: 'List one-off mailings',
    description: 'Planned ones first by their moment, then the newest.',
  })
  @ApiOkResponse({ type: ApiResponse(MailingCampaignSearchResponseDto) })
  @Permissions(Read(Claim.MAILING))
  @Get()
  async list(
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Query() query: PaginationRequestDto,
  ): Promise<BaseResponseDto<MailingCampaignSearchResponseDto>> {
    return BaseResponseDto.success(await this.campaigns.page(brandId, query.page, query.pageSize));
  }

  @ApiOperation({ summary: 'Get a one-off mailing' })
  @ApiOkResponse({ type: ApiResponse(MailingCampaignDto) })
  @Permissions(Read(Claim.MAILING))
  @Get(':id')
  async get(
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<BaseResponseDto<MailingCampaignDto>> {
    return BaseResponseDto.success(await this.campaigns.get(brandId, id));
  }

  @ApiOperation({
    summary: 'Update a planned mailing',
    description: 'scheduledAt stays required.',
  })
  @ApiOkResponse({ type: ApiResponse(MailingCampaignDto) })
  @ApiBadRequestResponse({ description: SAVE_ERRORS })
  @ApiConflictResponse({ description: 'MAILING_CAMPAIGN_NOT_SCHEDULED' })
  @Permissions(Write(Claim.MAILING))
  @Put(':id')
  async update(
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SaveMailingCampaignDto,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<MailingCampaignDto>> {
    return BaseResponseDto.success(
      await this.campaigns.update(brandId, id, dto, auditActorFromToken(token, brandId)),
    );
  }

  @ApiOperation({ summary: 'Cancel a planned mailing' })
  @ApiOkResponse({ type: ApiResponse(MailingCampaignDto) })
  @ApiConflictResponse({ description: 'MAILING_CAMPAIGN_NOT_SCHEDULED' })
  @Permissions(Write(Claim.MAILING))
  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  async cancel(
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<MailingCampaignDto>> {
    return BaseResponseDto.success(
      await this.campaigns.cancel(brandId, id, auditActorFromToken(token, brandId)),
    );
  }
}
