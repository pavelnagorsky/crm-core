import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  ApiConflictResponse,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { ApiResponseArray } from '../../../shared/dto/api-response-array.dto.js';
import { ApiResponse } from '../../../shared/dto/api-response.dto.js';
import { BaseResponseDto } from '../../../shared/dto/base-response.dto.js';
import { Auth } from '../../auth/decorators/auth.decorator.js';
import { PlatformAdminGuard } from '../../auth/guards/platform-admin.guard.js';
import { AdvanceHistoryDto } from '../dto/advance-history.dto.js';
import { HistoryClientsDto } from '../dto/history-clients.dto.js';
import { HistoryCountDto } from '../dto/history-count.dto.js';
import { HistoryImportOpenedDto } from '../dto/history-import-opened.dto.js';
import { HistoryImportStateDto } from '../dto/history-import-state.dto.js';
import { HistoryIntegrityDto } from '../dto/history-integrity.dto.js';
import { HistoryPageStatsDto } from '../dto/history-page-stats.dto.js';
import { HistoryRunDto } from '../dto/history-run.dto.js';
import { HistoryStepResultDto } from '../dto/history-step-result.dto.js';
import { HistoryStepsDto } from '../dto/history-steps.dto.js';
import { OpenHistoryImportDto } from '../dto/open-history-import.dto.js';
import { HistoryBackfillService } from '../services/history-backfill.service.js';
import { HistoryImportsService } from '../services/history-imports.service.js';
import { HistoryIntegrityService } from '../services/history-integrity.service.js';
import { HistoryStepsService } from '../services/history-steps.service.js';

@ApiTags('Platform history import')
@Controller('admin/brands/:brandId/history')
@UseGuards(PlatformAdminGuard)
@Auth()
@ApiForbiddenResponse({ description: 'Only platform administrators' })
export class HistoryImportController {
  constructor(
    private readonly imports: HistoryImportsService,
    private readonly steps: HistoryStepsService,
    private readonly backfill: HistoryBackfillService,
    private readonly integrity: HistoryIntegrityService,
  ) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'How far the business is filled' })
  @ApiOkResponse({ type: ApiResponse(HistoryImportStateDto) })
  @ApiNotFoundResponse({ description: 'The business was never filled' })
  async state(
    @Param('brandId', ParseUUIDPipe) brandId: string,
  ): Promise<BaseResponseDto<HistoryImportStateDto>> {
    return BaseResponseDto.success(
      HistoryImportStateDto.fromEntity(
        await this.imports.find(brandId),
        await this.imports.backlog(brandId),
      ),
    );
  }

  @Post('open')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Start or go on filling a business with a past',
    description:
      'Only a business without visits, or one filled before. The run writes for 2 hours after its last request. Background jobs skip the business until it is closed.',
  })
  @ApiOkResponse({ type: ApiResponse(HistoryImportOpenedDto) })
  @ApiConflictResponse({
    description: 'HISTORY_IMPORT_NOT_EMPTY; HISTORY_IMPORT_RUNNING { openUntil }',
  })
  async open(
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Body() dto: OpenHistoryImportDto,
  ): Promise<BaseResponseDto<HistoryImportOpenedDto>> {
    return BaseResponseDto.success(
      HistoryImportOpenedDto.fromEntity(await this.imports.open(brandId, dto)),
    );
  }

  @Post('advance')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Everything up to a moment is filled',
    description:
      'Abonements, certificates and bonuses expire on the days in between. Nothing earlier is accepted after.',
  })
  @ApiOkResponse({ type: ApiResponse(HistoryImportOpenedDto) })
  @ApiConflictResponse({
    description: 'HISTORY_IMPORT_NOT_OPEN; HISTORY_EVENTS_PENDING { pending, failed }',
  })
  async advance(
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Body() dto: AdvanceHistoryDto,
  ): Promise<BaseResponseDto<HistoryImportOpenedDto>> {
    return BaseResponseDto.success(
      HistoryImportOpenedDto.fromEntity(
        await this.imports.advance(brandId, dto.runId, new Date(dto.to)),
      ),
    );
  }

  @Post('close')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'The history reaches now' })
  @ApiNoContentResponse()
  @ApiConflictResponse({
    description: 'HISTORY_IMPORT_NOT_OPEN; HISTORY_EVENTS_PENDING { pending, failed }',
  })
  async close(
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Body() dto: HistoryRunDto,
  ): Promise<void> {
    await this.imports.close(brandId, dto.runId);
  }

  @Post('clients')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Clients the salon had before; a known phone is passed over' })
  @ApiOkResponse({ type: ApiResponse(HistoryCountDto) })
  @ApiConflictResponse({ description: 'HISTORY_IMPORT_NOT_OPEN' })
  async clients(
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Body() dto: HistoryClientsDto,
  ): Promise<BaseResponseDto<HistoryCountDto>> {
    return BaseResponseDto.success(
      HistoryCountDto.of(await this.backfill.addClients(brandId, dto)),
    );
  }

  @Post('visits')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Steps of visits in the order of time',
    description: 'An answer per step; a refused one does not stop the others.',
  })
  @ApiOkResponse({ type: ApiResponseArray(HistoryStepResultDto) })
  @ApiConflictResponse({ description: 'HISTORY_IMPORT_NOT_OPEN' })
  async visits(
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Body() dto: HistoryStepsDto,
  ): Promise<BaseResponseDto<HistoryStepResultDto[]>> {
    const results = await this.steps.run(brandId, dto);
    return BaseResponseDto.success(results.map(HistoryStepResultDto.fromResult));
  }

  @Post('page-stats')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Visits of the booking pages by hour; a repeat sets the same numbers' })
  @ApiNoContentResponse()
  @ApiConflictResponse({ description: 'HISTORY_IMPORT_NOT_OPEN' })
  async pageStats(
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Body() dto: HistoryPageStatsDto,
  ): Promise<void> {
    await this.backfill.setPageStats(brandId, dto);
  }

  @Get('integrity')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Does everything kept follow from the journals, visits and sales' })
  @ApiOkResponse({ type: ApiResponse(HistoryIntegrityDto) })
  async checkIntegrity(
    @Param('brandId', ParseUUIDPipe) brandId: string,
  ): Promise<BaseResponseDto<HistoryIntegrityDto>> {
    return BaseResponseDto.success(
      HistoryIntegrityDto.from(await this.integrity.check(brandId)),
    );
  }
}
