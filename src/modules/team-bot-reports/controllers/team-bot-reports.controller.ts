import { Controller, Get, Header, Query } from '@nestjs/common';
import {
  ApiConflictResponse,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { ApiResponseArray } from '../../../shared/dto/api-response-array.dto.js';
import { ApiResponse } from '../../../shared/dto/api-response.dto.js';
import { BaseResponseDto } from '../../../shared/dto/base-response.dto.js';
import { LocaleService } from '../../../shared/i18n/locale.service.js';
import { Auth } from '../../auth/decorators/auth.decorator.js';
import { TokenPayload } from '../../auth/decorators/token-payload.decorator.js';
import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';
import { TeamBotBrandDto } from '../../team-bot/dto/team-bot-brand.dto.js';
import { EarningsReportDto } from '../dto/earnings-report.dto.js';
import { ReadStockDto } from '../dto/read-stock.dto.js';
import { ReadTotalsDto } from '../dto/read-totals.dto.js';
import { StockReportDto } from '../dto/stock-report.dto.js';
import { TotalsReportDto } from '../dto/totals-report.dto.js';
import { TeamBotEarnings } from '../services/team-bot-earnings.service.js';
import { TeamBotStock } from '../services/team-bot-stock.service.js';
import { TeamBotTotals } from '../services/team-bot-totals.service.js';

@ApiTags('Telegram bot')
@ApiForbiddenResponse({ description: 'The person does not see these numbers' })
@ApiConflictResponse({ description: 'TELEGRAM_BRAND_CLOSED' })
@Controller('telegram/reports')
@Auth()
export class TeamBotReportsController {
  constructor(
    private readonly totals: TeamBotTotals,
    private readonly earnings: TeamBotEarnings,
    private readonly stock: TeamBotStock,
    private readonly locale: LocaleService,
  ) {}

  @ApiOperation({ summary: 'Totals of the business for a period' })
  @ApiOkResponse({ type: ApiResponse(TotalsReportDto) })
  @Get('totals')
  @Header('Cache-Control', 'no-store')
  async readTotals(
    @Query() { brandId, period }: ReadTotalsDto,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<TotalsReportDto>> {
    return BaseResponseDto.success(
      TotalsReportDto.from(await this.totals.read(brandId, period, token)),
    );
  }

  @ApiOperation({ summary: 'What is accrued to the person, by location' })
  @ApiOkResponse({ type: ApiResponseArray(EarningsReportDto) })
  @Get('earnings')
  @Header('Cache-Control', 'no-store')
  async readEarnings(
    @Query() { brandId }: TeamBotBrandDto,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<EarningsReportDto[]>> {
    const reports = await this.earnings.read(brandId, token);
    return BaseResponseDto.success(
      reports.map((report) => EarningsReportDto.from(report)),
    );
  }

  @ApiOperation({ summary: 'Products at their minimum or below' })
  @ApiOkResponse({ type: ApiResponse(StockReportDto) })
  @Get('stock')
  @Header('Cache-Control', 'no-store')
  async readStock(
    @Query() { locationId }: ReadStockDto,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<StockReportDto>> {
    return BaseResponseDto.success(
      StockReportDto.from(
        await this.stock.read(locationId, token),
        this.locale.get().productUnit,
      ),
    );
  }
}
