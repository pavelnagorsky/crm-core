import { Body, Controller, Get, Param, ParseEnumPipe, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiTooManyRequestsResponse,
} from '@nestjs/swagger';
import { MailingScenarioType } from '@prisma/client';
import { ApiResponse } from '../../../shared/dto/api-response.dto.js';
import { ApiResponseArray } from '../../../shared/dto/api-response-array.dto.js';
import { BaseResponseDto } from '../../../shared/dto/base-response.dto.js';
import { Claim } from '../../access/enums/claim.enum.js';
import { Read, Write } from '../../access/utils/permission.js';
import { auditActorFromToken } from '../../audit/utils/audit-actor-from-token.js';
import { Permissions } from '../../auth/decorators/permissions.decorator.js';
import { TokenPayload } from '../../auth/decorators/token-payload.decorator.js';
import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';
import { SmsMessageDto } from '../../client-notifications/dto/sms-message.dto.js';
import { MailingOverviewDto } from '../dto/mailing-overview.dto.js';
import { MailingPromotionOptionDto } from '../dto/mailing-promotion-option.dto.js';
import { MailingScenarioDto } from '../dto/mailing-scenario.dto.js';
import { MailingSettingsDto } from '../dto/mailing-settings.dto.js';
import { SendMailingTestDto } from '../dto/send-mailing-test.dto.js';
import { UpdateMailingScenarioDto } from '../dto/update-mailing-scenario.dto.js';
import { UpdateMailingSettingsDto } from '../dto/update-mailing-settings.dto.js';
import { MailingOverviewService } from '../services/mailing-overview.service.js';
import { MailingScenariosService } from '../services/mailing-scenarios.service.js';
import { MailingSettingsService } from '../services/mailing-settings.service.js';
import { MailingTestService } from '../services/mailing-test.service.js';

@ApiTags('Mailings')
@Controller('brands/:brandId/mailings')
export class MailingsController {
  constructor(
    private readonly overviews: MailingOverviewService,
    private readonly settings: MailingSettingsService,
    private readonly scenarios: MailingScenariosService,
    private readonly tests: MailingTestService,
  ) {}

  @ApiOperation({
    summary: 'Get the mailings overview',
    description:
      'Settings, three scenarios with their 30-day report, locations, warnings and texts.',
  })
  @ApiOkResponse({ type: ApiResponse(MailingOverviewDto) })
  @Permissions(Read(Claim.MAILING))
  @Get('overview')
  async overview(
    @Param('brandId', ParseUUIDPipe) brandId: string,
  ): Promise<BaseResponseDto<MailingOverviewDto>> {
    return BaseResponseDto.success(await this.overviews.overview(brandId));
  }

  @ApiOperation({
    summary: 'Save the mailing settings of a brand',
    description: 'The frequency cap: at most once in N days.',
  })
  @ApiOkResponse({ type: ApiResponse(MailingSettingsDto) })
  @Permissions(Write(Claim.MAILING))
  @Put('settings')
  async updateSettings(
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Body() dto: UpdateMailingSettingsDto,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<MailingSettingsDto>> {
    const frequencyDays = await this.settings.update(
      brandId,
      dto.frequencyDays,
      auditActorFromToken(token, brandId),
    );
    return BaseResponseDto.success(MailingSettingsDto.of(frequencyDays));
  }

  @ApiOperation({
    summary: 'Save a mailing scenario',
    description:
      'Turning it on moves enabledAt to now: occasions before that day do not fire. A text equal to the default one is stored as null.',
  })
  @ApiOkResponse({ type: ApiResponse(MailingScenarioDto) })
  @ApiBadRequestResponse({
    description:
      'VALIDATION_ERROR (days, locationIds), SMS_TEXT_EMPTY | SMS_TEXT_UNKNOWN_VARIABLE | SMS_TEXT_TOO_LONG ({ field: "text" }), MAILING_PROMOTION_INVALID',
  })
  @Permissions(Write(Claim.MAILING))
  @Put('scenarios/:type')
  async updateScenario(
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Param('type', new ParseEnumPipe(MailingScenarioType)) type: MailingScenarioType,
    @Body() dto: UpdateMailingScenarioDto,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<MailingScenarioDto>> {
    const row = await this.scenarios.update(brandId, type, dto, auditActorFromToken(token, brandId));
    return BaseResponseDto.success(await this.overviews.scenario(brandId, row));
  }

  @ApiOperation({
    summary: 'List promotions for a mailing link',
    description: 'Promotions of every location of the brand. Live online promotions reaching a service: running now or starting later.',
  })
  @ApiOkResponse({ type: ApiResponseArray(MailingPromotionOptionDto) })
  @Permissions(Read(Claim.MAILING))
  @Get('promotions')
  async promotions(
    @Param('brandId', ParseUUIDPipe) brandId: string,
  ): Promise<BaseResponseDto<MailingPromotionOptionDto[]>> {
    return BaseResponseDto.success(await this.overviews.promotionOptions(brandId));
  }

  @ApiOperation({
    summary: 'Send a test mailing to yourself',
    description:
      'Sends the text to the phone of your profile at once. Values: your name, the first service of the location with an interval (else the first active one), you as the staff if you are one at the location (else the first active staff), a real /r/ link with the promotion of the location. Not in the frequency cap, the report or the mailing log; 10 a day per brand.',
  })
  @ApiOkResponse({ type: ApiResponse(SmsMessageDto) })
  @ApiBadRequestResponse({ description: 'SMS_TEXT_*, MAILING_PROMOTION_INVALID' })
  @ApiConflictResponse({ description: 'MAILING_TEST_NO_PHONE, SMS_NOT_READY, MAILING_NO_BOOKING_PAGE' })
  @ApiTooManyRequestsResponse({ description: 'MAILING_TEST_LIMIT' })
  @Permissions(Write(Claim.MAILING))
  @Post('test')
  async test(
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Body() dto: SendMailingTestDto,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<SmsMessageDto>> {
    return BaseResponseDto.success(await this.tests.send(brandId, token.sub, dto));
  }
}
