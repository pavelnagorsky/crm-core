import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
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
import { AttentionRequestDto } from '../dto/attention-request.dto.js';
import { AttentionSubjectDto } from '../dto/attention-subject.dto.js';
import { AttentionDto } from '../dto/attention.dto.js';
import { PlatformExpiringRequestDto } from '../dto/platform-expiring-request.dto.js';
import { ExpiringDto } from '../dto/expiring.dto.js';
import { PlatformBadgesDto } from '../dto/platform-badges.dto.js';
import { PlatformKpisDto } from '../dto/platform-kpis.dto.js';
import { PlatformSearchRequestDto } from '../dto/platform-search-request.dto.js';
import { PlatformSearchDto } from '../dto/platform-search.dto.js';
import { SnoozeAttentionDto } from '../dto/snooze-attention.dto.js';
import { SnoozedAttentionDto } from '../dto/snoozed-attention.dto.js';
import { SnoozedUntilDto } from '../dto/snoozed-until.dto.js';
import { AttentionService } from '../services/attention.service.js';
import { PlatformKpisService } from '../services/platform-kpis.service.js';
import { PlatformOverviewService } from '../services/platform-overview.service.js';

@ApiTags('Platform overview')
@Controller('admin/platform')
@UseGuards(PlatformAdminGuard)
@Auth()
@ApiForbiddenResponse({ description: 'Only platform administrators' })
export class PlatformOverviewController {
  constructor(
    private readonly attentions: AttentionService,
    private readonly numbers: PlatformKpisService,
    private readonly overview: PlatformOverviewService,
  ) {}

  @Get('attention')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: '«Требует внимания»',
    description: 'One business is one line with its most urgent reason.',
  })
  @ApiOkResponse({ type: ApiResponse(AttentionDto) })
  async attention(
    @Query() dto: AttentionRequestDto,
  ): Promise<BaseResponseDto<AttentionDto>> {
    return BaseResponseDto.success(
      AttentionDto.fromReport(await this.attentions.report(dto.brandId)),
    );
  }

  @Get('attention/snoozed')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Reasons that were put off' })
  @ApiOkResponse({ type: ApiResponseArray(SnoozedAttentionDto) })
  async snoozed(): Promise<BaseResponseDto<SnoozedAttentionDto[]>> {
    const { snoozed } = await this.attentions.report();
    return BaseResponseDto.success(
      snoozed.map((signal) => SnoozedAttentionDto.fromSignal(signal)),
    );
  }

  @Put('attention/snooze')
  @ApiOperation({ summary: 'Put one reason off' })
  @ApiOkResponse({ type: ApiResponse(SnoozedUntilDto) })
  @ApiBadRequestResponse({ description: 'The moment is not in the future' })
  @ApiNotFoundResponse({ description: 'There is no such reason now' })
  @ApiConflictResponse({ description: 'ATTENTION_CANNOT_BE_SNOOZED' })
  async snooze(
    @Body() dto: SnoozeAttentionDto,
  ): Promise<BaseResponseDto<SnoozedUntilDto>> {
    const until = await this.attentions.snooze(
      dto.subjectId,
      dto.reason,
      new Date(dto.until),
    );
    return BaseResponseDto.success({ until });
  }

  @Delete('attention/snooze')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Show the reason again' })
  @ApiNoContentResponse()
  wake(@Query() dto: AttentionSubjectDto): Promise<void> {
    return this.attentions.wake(dto.subjectId, dto.reason);
  }

  @Get('kpis')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Four numbers with what they were' })
  @ApiOkResponse({ type: ApiResponse(PlatformKpisDto) })
  async kpis(): Promise<BaseResponseDto<PlatformKpisDto>> {
    return BaseResponseDto.success(
      PlatformKpisDto.fromKpis(await this.numbers.kpis()),
    );
  }

  @Get('expiring')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'Whose access ends soon',
    description: 'Without the businesses «Требует внимания» already shows.',
  })
  @ApiOkResponse({ type: ApiResponse(ExpiringDto) })
  async expiring(
    @Query() dto: PlatformExpiringRequestDto,
  ): Promise<BaseResponseDto<ExpiringDto>> {
    return BaseResponseDto.success(
      ExpiringDto.fromExpiring(await this.overview.expiring(dto.days)),
    );
  }

  @Get('badges')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Counters of the menu' })
  @ApiOkResponse({ type: ApiResponse(PlatformBadgesDto) })
  async badges(): Promise<BaseResponseDto<PlatformBadgesDto>> {
    return BaseResponseDto.success(await this.overview.badges());
  }

  @Get('search')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'Search in the header',
    description: 'Up to 5 businesses, 5 people and 3 payments.',
  })
  @ApiOkResponse({ type: ApiResponse(PlatformSearchDto) })
  async search(
    @Query() dto: PlatformSearchRequestDto,
  ): Promise<BaseResponseDto<PlatformSearchDto>> {
    return BaseResponseDto.success(
      PlatformSearchDto.fromResult(await this.overview.search(dto.q)),
    );
  }
}
