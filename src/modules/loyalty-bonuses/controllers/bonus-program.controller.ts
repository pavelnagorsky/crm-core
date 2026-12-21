import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Put,
} from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ApiResponse } from '../../../shared/dto/api-response.dto.js';
import { BaseResponseDto } from '../../../shared/dto/base-response.dto.js';
import { Claim } from '../../access/enums/claim.enum.js';
import { Read, Write } from '../../access/utils/permission.js';
import { auditActorFromToken } from '../../audit/utils/audit-actor-from-token.js';
import { Permissions } from '../../auth/decorators/permissions.decorator.js';
import { TokenPayload } from '../../auth/decorators/token-payload.decorator.js';
import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';
import { BonusPreviewStatsDto } from '../dto/bonus-preview-stats.dto.js';
import { BonusProgramResponseDto } from '../dto/bonus-program-response.dto.js';
import { SaveBonusProgramDto } from '../dto/save-bonus-program.dto.js';
import { BonusPreviewStatsService } from '../services/bonus-preview-stats.service.js';
import { BonusProgramService } from '../services/bonus-program.service.js';

@ApiTags('Loyalty')
@Controller('brands/:brandId/loyalty/bonus-program')
export class BonusProgramController {
  constructor(
    private readonly programs: BonusProgramService,
    private readonly previewStats: BonusPreviewStatsService,
  ) {}

  @ApiOperation({
    summary: 'Get the bonus program of a brand',
    description: 'With its levels.',
  })
  @ApiOkResponse({ type: ApiResponse(BonusProgramResponseDto) })
  @Permissions(Read(Claim.LOYALTY))
  @Get()
  async get(
    @Param('brandId', ParseUUIDPipe) brandId: string,
  ): Promise<BaseResponseDto<BonusProgramResponseDto>> {
    return BaseResponseDto.success(
      BonusProgramResponseDto.from(await this.programs.get(brandId)),
    );
  }

  @ApiOperation({
    summary: 'Save the bonus program of a brand',
    description:
      'The program is saved as a whole. 400 LOYALTY_LEVELS_INVALID { reason }; 400 VALIDATION_ERROR for a new countPurchasesFrom outside [today - 12 months, today]; 409 LOYALTY_CURRENCY_MIXED: locations of the brand use different currencies. A switch-on or new thresholds raise client levels in the background.',
  })
  @ApiOkResponse({ type: ApiResponse(BonusProgramResponseDto) })
  @Permissions(Write(Claim.LOYALTY_SETTINGS))
  @Put()
  async save(
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Body() body: SaveBonusProgramDto,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<BonusProgramResponseDto>> {
    const view = await this.programs.save(
      brandId,
      body.toData(),
      auditActorFromToken(token, brandId),
    );
    return BaseResponseDto.success(BonusProgramResponseDto.from(view));
  }

  @ApiOperation({
    summary: 'Get the numbers for the bonus program setup',
    description:
      'Raw numbers of the setup hints. Active purchases of the active locations: the last 3 full months and the last full month in the brand timezone. Works with the program off and before its first save.',
  })
  @ApiOkResponse({ type: ApiResponse(BonusPreviewStatsDto) })
  @Permissions(Write(Claim.LOYALTY_SETTINGS))
  @Get('preview-stats')
  async getPreviewStats(
    @Param('brandId', ParseUUIDPipe) brandId: string,
  ): Promise<BaseResponseDto<BonusPreviewStatsDto>> {
    return BaseResponseDto.success(
      BonusPreviewStatsDto.from(await this.previewStats.get(brandId)),
    );
  }
}
