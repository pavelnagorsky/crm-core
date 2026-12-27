import { Body, Controller, Get, Header, Put, UseGuards } from '@nestjs/common';
import {
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { ApiResponse } from '../../../../shared/dto/api-response.dto.js';
import { BaseResponseDto } from '../../../../shared/dto/base-response.dto.js';
import { Auth } from '../../../auth/decorators/auth.decorator.js';
import { TokenPayload } from '../../../auth/decorators/token-payload.decorator.js';
import { TokenPayloadDto } from '../../../auth/dto/token-payload.dto.js';
import { PlatformAdminGuard } from '../../../auth/guards/platform-admin.guard.js';
import { BillingSettingsResponseDto } from '../../dto/billing-settings-response.dto.js';
import { EnforcementPreviewDto } from '../../dto/enforcement-preview.dto.js';
import { UpdateBillingSettingsDto } from '../../dto/update-billing-settings.dto.js';
import { BillingSettingsService } from '../../settings/services/billing-settings.service.js';
import { EnforcementPreviewService } from '../services/enforcement-preview.service.js';

@ApiTags('Billing administration')
@Controller('admin/billing/settings')
@UseGuards(PlatformAdminGuard)
@Auth()
@ApiForbiddenResponse({
  description: 'Only platform administrators can manage billing',
})
export class AdminBillingSettingsController {
  constructor(
    private readonly settings: BillingSettingsService,
    private readonly enforcement: EnforcementPreviewService,
  ) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'Get the billing settings',
  })
  @ApiOkResponse({ type: ApiResponse(BillingSettingsResponseDto) })
  async findSettings(): Promise<BaseResponseDto<BillingSettingsResponseDto>> {
    const settings = await this.settings.get();
    return BaseResponseDto.success(
      BillingSettingsResponseDto.fromEntity(settings),
    );
  }

  @Get('enforcement-preview')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'Count the businesses that switching the blocking on affects',
    description: 'As if it were on now, whatever the setting is.',
  })
  @ApiOkResponse({ type: ApiResponse(EnforcementPreviewDto) })
  async enforcementPreview(): Promise<BaseResponseDto<EnforcementPreviewDto>> {
    return BaseResponseDto.success(
      EnforcementPreviewDto.of(await this.enforcement.count()),
    );
  }

  @Put()
  @ApiOperation({
    summary: 'Update the billing settings',
  })
  @ApiOkResponse({ type: ApiResponse(BillingSettingsResponseDto) })
  async updateSettings(
    @Body() dto: UpdateBillingSettingsDto,
    @TokenPayload() payload: TokenPayloadDto,
  ): Promise<BaseResponseDto<BillingSettingsResponseDto>> {
    const settings = await this.settings.update(dto, payload.sub);
    return BaseResponseDto.success(
      BillingSettingsResponseDto.fromEntity(settings),
    );
  }
}
