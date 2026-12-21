import { Controller, Get, Param, ParseUUIDPipe, Query, Res, StreamableFile } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiProduces, ApiTags } from '@nestjs/swagger';
import { ApiResponse } from '../../../shared/dto/api-response.dto.js';
import { BaseResponseDto } from '../../../shared/dto/base-response.dto.js';
import { XlsxUtils } from '../../../shared/xlsx/xlsx.utils.js';
import { Claim } from '../../access/enums/claim.enum.js';
import { Read } from '../../access/utils/permission.js';
import { Permissions } from '../../auth/decorators/permissions.decorator.js';
import { DashboardRangeDto } from '../../dashboard/dto/dashboard-range.dto.js';
import { BonusAccountExportRequestDto } from '../dto/bonus-account-export-request.dto.js';
import { BonusAccountListItemDto } from '../dto/bonus-account-list-item.dto.js';
import { BonusAccountSearchResponseDto } from '../dto/bonus-account-search-response.dto.js';
import { BonusAccountSearchDto } from '../dto/bonus-account-search.dto.js';
import { BonusReachDto } from '../dto/bonus-reach.dto.js';
import { BonusSummaryDto } from '../dto/bonus-summary.dto.js';
import { BonusExportService } from '../services/bonus-export.service.js';
import { BonusReadService } from '../services/bonus-read.service.js';

/** The «Бонусы» tab of a brand (docs/loyalty-stage2-api.md, sections 10 and 12). */
@ApiTags('Loyalty')
@Controller('brands/:brandId/loyalty/bonuses')
export class BonusesController {
  constructor(
    private readonly reads: BonusReadService,
    private readonly exports: BonusExportService,
  ) {}

  @ApiOperation({
    summary: 'Get the bonuses summary',
    description:
      'outstanding as of now; earned, spent and expired over the period in the brand zone. compareWithPrevious is ignored. 400 when the locations of the brand differ in currency, or in zone without timezone.',
  })
  @ApiOkResponse({ type: ApiResponse(BonusSummaryDto) })
  @Permissions(Read(Claim.LOYALTY))
  @Get('summary')
  async summary(
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Query() dto: DashboardRangeDto,
  ): Promise<BaseResponseDto<BonusSummaryDto>> {
    return BaseResponseDto.success(BonusSummaryDto.from(await this.reads.summary(brandId, dto)));
  }

  @ApiOperation({
    summary: 'Search bonus accounts',
    description:
      'One per client with bonuses, a journal or a level. Search: name or phone. balance EXPIRING: burns in the next 14 days. Default sort balance, largest first.',
  })
  @ApiOkResponse({ type: ApiResponse(BonusAccountSearchResponseDto) })
  @Permissions(Read(Claim.LOYALTY))
  @Get('accounts')
  async accounts(
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Query() dto: BonusAccountSearchDto,
  ): Promise<BaseResponseDto<BonusAccountSearchResponseDto>> {
    const { items, totalItems } = await this.reads.list(brandId, dto, {
      skip: (dto.page - 1) * dto.pageSize,
      take: dto.pageSize,
    });
    return BaseResponseDto.success(
      new BonusAccountSearchResponseDto(
        items.map((view) => BonusAccountListItemDto.from(view)),
        dto.page,
        dto.pageSize,
        totalItems,
      ),
    );
  }

  @ApiOperation({ summary: 'Export bonus accounts as XLSX' })
  @ApiProduces(XlsxUtils.mimeType)
  @ApiOkResponse({ description: 'File stream' })
  @Permissions(Read(Claim.LOYALTY))
  @Get('accounts/export')
  async export(
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Query() dto: BonusAccountExportRequestDto,
    @Res({ passthrough: true })
    res: { setHeader: (name: string, value: string) => void },
  ): Promise<StreamableFile> {
    const { stream, filename } = await this.exports.file(brandId, dto);
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    return new StreamableFile(stream, { type: XlsxUtils.mimeType });
  }

  @ApiOperation({
    summary: 'Get the reach of bonus notices',
    description: 'Who the notices reach. Clients with active purchases over 12 months and their emails; active locations and those with SMS about bonuses on.',
  })
  @ApiOkResponse({ type: ApiResponse(BonusReachDto) })
  @Permissions(Read(Claim.LOYALTY))
  @Get('reach')
  async reach(
    @Param('brandId', ParseUUIDPipe) brandId: string,
  ): Promise<BaseResponseDto<BonusReachDto>> {
    return BaseResponseDto.success(BonusReachDto.from(await this.reads.reach(brandId)));
  }
}
