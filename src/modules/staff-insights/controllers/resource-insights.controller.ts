import {
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Query,
  Res,
  StreamableFile,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiOkResponse,
  ApiOperation,
  ApiProduces,
  ApiTags,
} from '@nestjs/swagger';
import { ApiResponse } from '../../../shared/dto/api-response.dto.js';
import { BaseResponseDto } from '../../../shared/dto/base-response.dto.js';
import type { DownloadResponse } from '../../../shared/export/xlsx-download.js';
import { xlsxDownload } from '../../../shared/export/xlsx-download.js';
import { XlsxUtils } from '../../../shared/xlsx/xlsx.utils.js';
import { Claim } from '../../access/enums/claim.enum.js';
import { Read } from '../../access/utils/permission.js';
import { Permissions } from '../../auth/decorators/permissions.decorator.js';
import { ResourceInsightsRequestDto } from '../dto/resource-insights-request.dto.js';
import { ResourceInsightsResponseDto } from '../dto/resource-insights-response.dto.js';
import { ResourceExportFactory } from '../factories/resource-export.factory.js';
import { ResourceInsightsService } from '../services/resource-insights.service.js';

@ApiTags('Staff insights')
@Controller('locations/:locationId/staff-insights/resources')
export class ResourceInsightsController {
  constructor(
    private readonly insights: ResourceInsightsService,
    private readonly exports: ResourceExportFactory,
  ) {}

  @ApiOperation({
    summary: 'Get the resources report',
    description:
      'Load and revenue of resources. One item per active resource and per inactive one that worked in the period. load is the share of the open time (shift minus blocks) that bookings take, 0 to 100. revenue is the resource lines of completed visits.',
  })
  @ApiOkResponse({ type: ApiResponse(ResourceInsightsResponseDto) })
  @ApiBadRequestResponse({ description: 'Invalid or too long period' })
  @Permissions(Read(Claim.ANALYTICS_LOCATION))
  @Get()
  async read(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Query() dto: ResourceInsightsRequestDto,
  ): Promise<BaseResponseDto<ResourceInsightsResponseDto>> {
    return BaseResponseDto.success(
      ResourceInsightsResponseDto.fromInsights(
        await this.insights.get(locationId, dto.from, dto.to),
      ),
    );
  }

  @ApiOperation({
    summary: 'Export the resources report as XLSX',
    description:
      'Load and revenue of resources. One sheet: the period, then the resources block with the rows of the screen.',
  })
  @ApiProduces(XlsxUtils.mimeType)
  @ApiOkResponse({ description: 'xlsx analitika-resursov-<from>-<to>.xlsx' })
  @ApiBadRequestResponse({ description: 'Invalid or too long period' })
  @Permissions(Read(Claim.ANALYTICS_LOCATION))
  @Get('export')
  async export(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Query() dto: ResourceInsightsRequestDto,
    @Res({ passthrough: true }) res: DownloadResponse,
  ): Promise<StreamableFile> {
    return xlsxDownload(
      res,
      this.exports.build(
        await this.insights.report(locationId, dto.from, dto.to),
      ),
    );
  }
}
