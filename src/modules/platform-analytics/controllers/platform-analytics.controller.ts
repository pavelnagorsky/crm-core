import { Controller, Get, Header, Query, UseGuards } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { ApiResponse } from '../../../shared/dto/api-response.dto.js';
import { BaseResponseDto } from '../../../shared/dto/base-response.dto.js';
import { Auth } from '../../auth/decorators/auth.decorator.js';
import { PlatformAdminGuard } from '../../auth/guards/platform-admin.guard.js';
import { PlatformBusinessDto } from '../../platform-businesses/dto/platform-business.dto.js';
import { PlatformBusinessesResponseDto } from '../../platform-businesses/dto/platform-businesses-response.dto.js';
import { PlatformAnalyticsClientsDto } from '../dto/platform-analytics-clients.dto.js';
import { PlatformAnalyticsDrillRequestDto } from '../dto/platform-analytics-drill-request.dto.js';
import { PlatformAnalyticsDrillDto } from '../dto/platform-analytics-drill.dto.js';
import { PlatformAnalyticsGrowthDto } from '../dto/platform-analytics-growth.dto.js';
import { PlatformAnalyticsLeadsRequestDto } from '../dto/platform-analytics-leads-request.dto.js';
import { PlatformAnalyticsMoneyDto } from '../dto/platform-analytics-money.dto.js';
import { PlatformAnalyticsRequestDto } from '../dto/platform-analytics-request.dto.js';
import { PlatformAnalyticsServicesRequestDto } from '../dto/platform-analytics-services-request.dto.js';
import { PlatformAnalyticsServicesResponseDto } from '../dto/platform-analytics-services-response.dto.js';
import { PlatformAnalyticsUsageDto } from '../dto/platform-analytics-usage.dto.js';
import { AnalyticsClientsService } from '../services/analytics-clients.service.js';
import { AnalyticsGrowthService } from '../services/analytics-growth.service.js';
import { PlatformAnalyticsService } from '../services/platform-analytics.service.js';

/** Test businesses are in no number. The numbers are up to 10 minutes old. */
@ApiTags('Platform analytics')
@Controller('admin/platform/analytics')
@UseGuards(PlatformAdminGuard)
@Auth()
@ApiForbiddenResponse({ description: 'Only platform administrators' })
export class PlatformAnalyticsController {
  constructor(
    private readonly growthNumbers: AnalyticsGrowthService,
    private readonly clientNumbers: AnalyticsClientsService,
    private readonly analytics: PlatformAnalyticsService,
  ) {}

  @Get('growth')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'Registrations, working businesses and the way of a newcomer',
  })
  @ApiOkResponse({ type: ApiResponse(PlatformAnalyticsGrowthDto) })
  async growth(
    @Query() { period }: PlatformAnalyticsRequestDto,
  ): Promise<BaseResponseDto<PlatformAnalyticsGrowthDto>> {
    return BaseResponseDto.success(
      PlatformAnalyticsGrowthDto.fromSnapshot(
        await this.growthNumbers.snapshot(period),
      ),
    );
  }

  @Get('money')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'Received and regular money, plans and the lost businesses',
  })
  @ApiOkResponse({ type: ApiResponse(PlatformAnalyticsMoneyDto) })
  async money(
    @Query() { period }: PlatformAnalyticsRequestDto,
  ): Promise<BaseResponseDto<PlatformAnalyticsMoneyDto>> {
    return BaseResponseDto.success(
      PlatformAnalyticsMoneyDto.of(await this.analytics.money(period)),
    );
  }

  @Get('clients')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'Kinds of business, sizes of teams, locations and cities',
  })
  @ApiOkResponse({ type: ApiResponse(PlatformAnalyticsClientsDto) })
  async clients(
    @Query() { period }: PlatformAnalyticsRequestDto,
  ): Promise<BaseResponseDto<PlatformAnalyticsClientsDto>> {
    return BaseResponseDto.success(
      PlatformAnalyticsClientsDto.fromSnapshot(
        await this.clientNumbers.snapshot(period),
      ),
    );
  }

  @Get('services')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'Popular services',
    description:
      'Of at least two businesses, grouped by the name without case and punctuation. The most booked first.',
  })
  @ApiOkResponse({ type: ApiResponse(PlatformAnalyticsServicesResponseDto) })
  async services(
    @Query()
    {
      period,
      businessType,
      page,
      pageSize,
    }: PlatformAnalyticsServicesRequestDto,
  ): Promise<BaseResponseDto<PlatformAnalyticsServicesResponseDto>> {
    return BaseResponseDto.success(
      new PlatformAnalyticsServicesResponseDto(
        await this.clientNumbers.services(period, businessType),
        page,
        pageSize,
      ),
    );
  }

  @Get('usage')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'Features in use, «Где дожать» and the most active businesses',
  })
  @ApiOkResponse({ type: ApiResponse(PlatformAnalyticsUsageDto) })
  async usage(
    @Query() { period }: PlatformAnalyticsRequestDto,
  ): Promise<BaseResponseDto<PlatformAnalyticsUsageDto>> {
    return BaseResponseDto.success(
      PlatformAnalyticsUsageDto.of(await this.analytics.usage(period)),
    );
  }

  @Get('leads')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'A list of «Где дожать»',
    description:
      'WORKING_NOT_PAYING: whose access ends sooner is first; the others: the most active first.',
  })
  @ApiOkResponse({ type: ApiResponse(PlatformBusinessesResponseDto) })
  async leads(
    @Query() { list, page, pageSize }: PlatformAnalyticsLeadsRequestDto,
  ): Promise<BaseResponseDto<PlatformBusinessesResponseDto>> {
    const { items, totalItems } = await this.analytics.leads(
      list,
      page,
      pageSize,
    );
    return BaseResponseDto.success(
      new PlatformBusinessesResponseDto(
        items.map((row) => PlatformBusinessDto.fromRow(row)),
        page,
        pageSize,
        totalItems,
      ),
    );
  }

  @Get('drill')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'The list behind a number',
    description:
      'Registrations open people, received money opens payments, the rest opens businesses. The length equals the number.',
  })
  @ApiOkResponse({ type: ApiResponse(PlatformAnalyticsDrillDto) })
  @ApiBadRequestResponse({ description: 'The metric needs a bucket' })
  async drill(
    @Query()
    {
      metric,
      bucket,
      period,
      page,
      pageSize,
    }: PlatformAnalyticsDrillRequestDto,
  ): Promise<BaseResponseDto<PlatformAnalyticsDrillDto>> {
    return BaseResponseDto.success(
      PlatformAnalyticsDrillDto.of(
        await this.analytics.drill(metric, bucket, period, page, pageSize),
        page,
        pageSize,
      ),
    );
  }
}
