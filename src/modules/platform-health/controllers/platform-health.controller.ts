import { Controller, Get, Header, Query, UseGuards } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { IMonitoringConfig } from '../../../config/interfaces/monitoring-config.interface.js';
import { ApiResponse } from '../../../shared/dto/api-response.dto.js';
import { BaseResponseDto } from '../../../shared/dto/base-response.dto.js';
import { Auth } from '../../auth/decorators/auth.decorator.js';
import { PlatformAdminGuard } from '../../auth/guards/platform-admin.guard.js';
import { HealthHistoryRequestDto } from '../dto/health-history-request.dto.js';
import { HealthHistoryDto } from '../dto/health-history.dto.js';
import { PlatformHealthDto } from '../dto/platform-health.dto.js';
import { PlatformHealthService } from '../services/platform-health.service.js';

@ApiTags('Platform health')
@Controller('admin/platform/health')
@UseGuards(PlatformAdminGuard)
@Auth()
@ApiForbiddenResponse({ description: 'Only platform administrators' })
export class PlatformHealthController {
  constructor(
    private readonly health: PlatformHealthService,
    private readonly config: ConfigService,
  ) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: '«Состояние системы»',
    description:
      'Up to 30 seconds old. A source that fails gives «Нет данных».',
  })
  @ApiOkResponse({ type: ApiResponse(PlatformHealthDto) })
  async report(): Promise<BaseResponseDto<PlatformHealthDto>> {
    return BaseResponseDto.success(
      PlatformHealthDto.fromReport(
        await this.health.report(),
        this.config.getOrThrow<IMonitoringConfig>('monitoring'),
      ),
    );
  }

  @Get('history')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Problems of the last days, newest first' })
  @ApiOkResponse({ type: ApiResponse(HealthHistoryDto) })
  async history(
    @Query() dto: HealthHistoryRequestDto,
  ): Promise<BaseResponseDto<HealthHistoryDto>> {
    return BaseResponseDto.success(
      HealthHistoryDto.fromHistory(await this.health.history(dto.days)),
    );
  }
}
