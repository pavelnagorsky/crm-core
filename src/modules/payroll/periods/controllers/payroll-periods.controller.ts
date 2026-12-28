import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  HttpStatus,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Res,
  StreamableFile,
} from '@nestjs/common';
import {
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiProduces,
  ApiTags,
} from '@nestjs/swagger';
import { AcceptsHistoryDate } from '../../../../shared/time/accepts-history-date.decorator.js';
import { Claim } from '../../../access/enums/claim.enum.js';
import { Read, Write } from '../../../access/utils/permission.js';
import { ApiResponseArray } from '../../../../shared/dto/api-response-array.dto.js';
import { ApiResponse } from '../../../../shared/dto/api-response.dto.js';
import { BaseResponseDto } from '../../../../shared/dto/base-response.dto.js';
import { IdResponseDto } from '../../../../shared/dto/id-response.dto.js';
import { XlsxUtils } from '../../../../shared/xlsx/xlsx.utils.js';
import { auditActorFromToken } from '../../../audit/utils/audit-actor-from-token.js';
import { Permissions } from '../../../auth/decorators/permissions.decorator.js';
import { TokenPayload } from '../../../auth/decorators/token-payload.decorator.js';
import { TokenPayloadDto } from '../../../auth/dto/token-payload.dto.js';
import { StaffAccessService } from '../../../staff/services/staff-access.service.js';
import { PayrollPeriodEarningsRequestDto } from '../../earnings/dto/payroll-period-earnings-request.dto.js';
import { StaffEarningResponseDto } from '../../earnings/dto/staff-earning-response.dto.js';
import { StaffEarningSearchResponseDto } from '../../earnings/dto/staff-earning-search-response.dto.js';
import { StaffEarningsService } from '../../earnings/services/staff-earnings.service.js';
import { PayrollReportResponseDto } from '../../report/dto/payroll-report-response.dto.js';
import { PayrollReportService } from '../../report/services/payroll-report.service.js';
import { TimeUtils } from '../../../../shared/time/time.utils.js';
import { ClosedPayrollRangesRequestDto } from '../dto/closed-payroll-ranges-request.dto.js';
import { CreatePayrollCorrectionDto } from '../dto/create-payroll-correction.dto.js';
import { CreatePayrollPeriodDto } from '../dto/create-payroll-period.dto.js';
import { ExportPayslipsRequestDto } from '../dto/export-payslips-request.dto.js';
import { LockedPayrollRangeDto } from '../dto/locked-payroll-range.dto.js';
import { PayrollPeriodResponseDto } from '../dto/payroll-period-response.dto.js';
import { PayrollPeriodSearchRequestDto } from '../dto/payroll-period-search-request.dto.js';
import { PayrollPeriodSearchResponseDto } from '../dto/payroll-period-search-response.dto.js';
import { PayrollPeriodStatusCountResponseDto } from '../dto/payroll-period-status-count-response.dto.js';
import { PayrollUncountedEarningsResponseDto } from '../dto/payroll-uncounted-earnings-response.dto.js';
import { PayrollPeriodService } from '../services/payroll-period.service.js';

@ApiTags('Payroll')
@Controller('locations/:locationId/payroll')
export class PayrollPeriodsController {
  constructor(
    private readonly payroll: PayrollPeriodService,
    private readonly reports: PayrollReportService,
    private readonly earnings: StaffEarningsService,
    private readonly access: StaffAccessService,
  ) {}

  @ApiOperation({ summary: 'Create a payroll period' })
  @ApiCreatedResponse({ type: ApiResponse(IdResponseDto) })
  @Permissions(Write(Claim.PAYROLL))
  @AcceptsHistoryDate()
  @Post('periods')
  async create(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Body() dto: CreatePayrollPeriodDto,
    @TokenPayload() tokenPayload: TokenPayloadDto,
  ): Promise<BaseResponseDto<IdResponseDto>> {
    const period = await this.payroll.create(
      locationId,
      dto,
      auditActorFromToken(tokenPayload, locationId),
    );
    return BaseResponseDto.success({ id: period.id });
  }

  @ApiOperation({
    summary: 'List date ranges closed for new earnings',
    description:
      'Approved and paid periods. A manual earning whose date falls inside one of these ranges is rejected.',
  })
  @ApiOkResponse({ type: ApiResponseArray(LockedPayrollRangeDto) })
  @Permissions(Read(Claim.PAYROLL))
  @Get('locked-ranges')
  async lockedRanges(
    @Param('locationId', ParseUUIDPipe) locationId: string,
  ): Promise<BaseResponseDto<LockedPayrollRangeDto[]>> {
    const ranges = await this.payroll.listLockedRanges(locationId);
    return BaseResponseDto.success(
      ranges.map(LockedPayrollRangeDto.fromEntity),
    );
  }

  @ApiOperation({
    summary: 'List closed payroll periods for a visit or sale change',
    description:
      'Approved and paid periods that touch [from, to], for the warning before a change: a change of a visit or a sale of a day inside is not refused, its commission correction goes to the first open day with `correctsEarnedOn`. Readable by whoever edits visits, sales or certificates.',
  })
  @ApiOkResponse({ type: ApiResponseArray(LockedPayrollRangeDto) })
  @Permissions([
    Read(Claim.PAYROLL),
    Write(Claim.BOOKING),
    Write(Claim.BOOKING_OWN),
    Write(Claim.ORDER),
    Write(Claim.ORDER_RETURN),
    Write(Claim.ORDER_VOID),
    Write(Claim.LOYALTY_MANAGE),
  ])
  @Get('closed-ranges')
  async closedRanges(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Query() dto: ClosedPayrollRangesRequestDto,
  ): Promise<BaseResponseDto<LockedPayrollRangeDto[]>> {
    const ranges = await this.payroll.listLockedRanges(
      locationId,
      dto.from ? TimeUtils.dateOnly(dto.from.slice(0, 10)) : undefined,
      dto.to ? TimeUtils.dateOnly(dto.to.slice(0, 10)) : undefined,
    );
    return BaseResponseDto.success(
      ranges.map(LockedPayrollRangeDto.fromEntity),
    );
  }

  @ApiOperation({ summary: 'Search payroll periods' })
  @ApiOkResponse({ type: ApiResponse(PayrollPeriodSearchResponseDto) })
  @Permissions(Read(Claim.PAYROLL))
  @Get('periods')
  async search(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Query() dto: PayrollPeriodSearchRequestDto,
  ): Promise<BaseResponseDto<PayrollPeriodSearchResponseDto>> {
    const { items, totalItems } = await this.payroll.search(locationId, dto);
    return BaseResponseDto.success(
      new PayrollPeriodSearchResponseDto(
        items.map((item) => PayrollPeriodResponseDto.fromEntity(item)),
        dto.page,
        dto.pageSize,
        totalItems,
      ),
    );
  }

  @ApiOperation({ summary: 'Get payroll period counts per status' })
  @ApiOkResponse({
    type: ApiResponseArray(PayrollPeriodStatusCountResponseDto),
  })
  @Permissions(Read(Claim.PAYROLL))
  @Get('periods/status-counts')
  async getStatusCounts(
    @Param('locationId', ParseUUIDPipe) locationId: string,
  ): Promise<BaseResponseDto<PayrollPeriodStatusCountResponseDto[]>> {
    const counts = await this.payroll.getStatusCounts(locationId);
    return BaseResponseDto.success(
      counts.map((r) =>
        Object.assign(new PayrollPeriodStatusCountResponseDto(), r),
      ),
    );
  }

  @ApiOperation({ summary: 'Get a payroll period with its results' })
  @ApiOkResponse({ type: ApiResponse(PayrollPeriodResponseDto) })
  @ApiNotFoundResponse({ description: 'Payroll period not found' })
  @Permissions(Read(Claim.PAYROLL))
  @Get('periods/:id')
  async findById(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<BaseResponseDto<PayrollPeriodResponseDto>> {
    const period = await this.payroll.findById(id);
    this.assertPeriodInLocation(period, locationId);
    return BaseResponseDto.success(PayrollPeriodResponseDto.fromEntity(period));
  }

  @ApiOperation({
    summary: 'List uncounted earnings of a payroll period',
    description:
      'Earnings a calculated period does not count yet. Rows of the period days written after its calculation (a visit changed, a manual earning), per staff member. Empty unless the period is CALCULATED. Recalculating counts them; approving moves them to the next open period as corrections (correctsEarnedOn = the day they were dated).',
  })
  @ApiOkResponse({ type: ApiResponse(PayrollUncountedEarningsResponseDto) })
  @Permissions(Read(Claim.PAYROLL))
  @Get('periods/:id/uncounted-earnings')
  async uncounted(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<BaseResponseDto<PayrollUncountedEarningsResponseDto>> {
    const period = await this.payroll.findById(id);
    this.assertPeriodInLocation(period, locationId);
    return BaseResponseDto.success(
      PayrollUncountedEarningsResponseDto.fromEntities(
        await this.payroll.uncounted(id),
      ),
    );
  }

  @ApiOperation({
    summary: 'Get the payroll report',
    description: 'The payment statement and the payslips.',
  })
  @ApiOkResponse({ type: ApiResponse(PayrollReportResponseDto) })
  @Permissions(Read(Claim.PAYROLL))
  @Get('periods/:id/report')
  async report(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<BaseResponseDto<PayrollReportResponseDto>> {
    const period = await this.payroll.findById(id);
    this.assertPeriodInLocation(period, locationId);
    return BaseResponseDto.success(await this.reports.build(id));
  }

  @ApiOperation({ summary: 'List the earnings of a payroll period' })
  @ApiOkResponse({ type: ApiResponse(StaffEarningSearchResponseDto) })
  @Permissions(Read(Claim.PAYROLL))
  @Get('periods/:id/earnings')
  async listPeriodEarnings(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() dto: PayrollPeriodEarningsRequestDto,
  ): Promise<BaseResponseDto<StaffEarningSearchResponseDto>> {
    const period = await this.payroll.findById(id);
    this.assertPeriodInLocation(period, locationId);
    const { items, totalItems } = await this.earnings.searchByPeriod(id, dto);
    return BaseResponseDto.success(
      new StaffEarningSearchResponseDto(
        items.map(StaffEarningResponseDto.fromEntity),
        dto.page,
        dto.pageSize,
        totalItems,
      ),
    );
  }

  @ApiOperation({ summary: 'Export the payment statement as XLSX' })
  @ApiProduces(XlsxUtils.mimeType)
  @Permissions(Read(Claim.PAYROLL_EXPORT))
  @Get('periods/:id/export/vedomost')
  async exportVedomost(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Res({ passthrough: true })
    res: { setHeader: (name: string, value: string) => void },
  ): Promise<StreamableFile> {
    const period = await this.payroll.findById(id);
    this.assertPeriodInLocation(period, locationId);
    const { stream, filename } = await this.reports.exportVedomost(id);
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    return new StreamableFile(stream, { type: XlsxUtils.mimeType });
  }

  @ApiOperation({
    summary: 'Export payslips as XLSX',
    description:
      'staffId: the payslip of one member only. Without payroll.export:read a member gets only their own payslip: staffId has to be their card in this location, otherwise 403. A period without a result of theirs answers 404.',
  })
  @ApiProduces(XlsxUtils.mimeType)
  @Permissions([Read(Claim.PAYROLL_EXPORT), Read(Claim.PAYROLL_OWN)])
  @Get('periods/:id/export/payslips')
  async exportPayslips(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: ExportPayslipsRequestDto,
    @TokenPayload() token: TokenPayloadDto,
    @Res({ passthrough: true })
    res: { setHeader: (name: string, value: string) => void },
  ): Promise<StreamableFile> {
    const ownId = await this.access.resolveStaffId(
      token,
      locationId,
      Read(Claim.PAYROLL_EXPORT),
      Read(Claim.PAYROLL_OWN),
    );
    if (ownId && query.staffId !== ownId)
      throw new ForbiddenException('Access denied');
    const period = await this.payroll.findById(id);
    this.assertPeriodInLocation(period, locationId);
    if (ownId) this.assertStaffInPeriod(period, ownId);
    const { stream, filename } = await this.reports.exportPayslips(
      id,
      undefined,
      query.staffId,
    );
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    return new StreamableFile(stream, { type: XlsxUtils.mimeType });
  }

  @ApiOperation({
    summary: 'Calculate a payroll period',
    description: 'Calculates or recalculates the period.',
  })
  @ApiOkResponse({ type: ApiResponse(IdResponseDto) })
  @Permissions(Write(Claim.PAYROLL))
  @AcceptsHistoryDate()
  @Post('periods/:id/calculate')
  @HttpCode(HttpStatus.OK)
  async calculate(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @TokenPayload() tokenPayload: TokenPayloadDto,
  ): Promise<BaseResponseDto<IdResponseDto>> {
    const period = await this.payroll.findById(id);
    this.assertPeriodInLocation(period, locationId);
    const updated = await this.payroll.calculate(
      id,
      auditActorFromToken(tokenPayload, period.locationId),
    );
    return BaseResponseDto.success({ id: updated.id });
  }

  @ApiOperation({
    summary: 'Approve a payroll period',
    description:
      'Only a calculated period can be approved. Approves what was calculated. Earnings of the period days written after the calculation (see uncounted-earnings) move to the next open period as corrections, so the approved period equals its payslips. 409 PAYROLL_SYNC_PENDING while commissions of the location are still being written; events the payroll sync gave up do not block (see sync-failures).',
  })
  @ApiOkResponse({ type: ApiResponse(IdResponseDto) })
  @Permissions(Write(Claim.PAYROLL))
  @AcceptsHistoryDate()
  @Post('periods/:id/approve')
  @HttpCode(HttpStatus.OK)
  async approve(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @TokenPayload() tokenPayload: TokenPayloadDto,
  ): Promise<BaseResponseDto<IdResponseDto>> {
    const period = await this.payroll.findById(id);
    this.assertPeriodInLocation(period, locationId);
    const updated = await this.payroll.approve(
      id,
      auditActorFromToken(tokenPayload, period.locationId),
    );
    return BaseResponseDto.success({ id: updated.id });
  }

  @ApiOperation({
    summary: 'Mark a payroll period as paid',
    description: 'Only an approved period can be paid.',
  })
  @ApiOkResponse({ type: ApiResponse(IdResponseDto) })
  @Permissions(Write(Claim.PAYROLL))
  @AcceptsHistoryDate()
  @Post('periods/:id/pay')
  @HttpCode(HttpStatus.OK)
  async pay(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @TokenPayload() tokenPayload: TokenPayloadDto,
  ): Promise<BaseResponseDto<IdResponseDto>> {
    const period = await this.payroll.findById(id);
    this.assertPeriodInLocation(period, locationId);
    const updated = await this.payroll.pay(
      id,
      auditActorFromToken(tokenPayload, period.locationId),
    );
    return BaseResponseDto.success({ id: updated.id });
  }

  @ApiOperation({
    summary: 'Delete a payroll period',
    description: 'Only a draft or calculated period can be deleted.',
  })
  @ApiNoContentResponse()
  @Permissions(Write(Claim.PAYROLL))
  @Delete('periods/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async delete(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @TokenPayload() tokenPayload: TokenPayloadDto,
  ): Promise<void> {
    const period = await this.payroll.findById(id);
    this.assertPeriodInLocation(period, locationId);
    await this.payroll.delete(
      id,
      auditActorFromToken(tokenPayload, period.locationId),
    );
  }

  @ApiOperation({
    summary: 'Add a payroll correction',
    description:
      'Made after the approval; it lands in the next open period. idempotencyKey: a retry with the same key and values returns the first correction; the key with other values: 409 STAFF_EARNING_IDEMPOTENCY_CONFLICT.',
  })
  @ApiCreatedResponse({ type: ApiResponse(IdResponseDto) })
  @Permissions(Write(Claim.PAYROLL))
  @Post('results/:id/corrections')
  async correct(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreatePayrollCorrectionDto,
    @TokenPayload() tokenPayload: TokenPayloadDto,
  ): Promise<BaseResponseDto<IdResponseDto>> {
    const result = await this.payroll.findResultById(id);
    this.assertResultInLocation(result, locationId);
    const earning = await this.payroll.correct(
      id,
      dto,
      auditActorFromToken(tokenPayload, result.locationId),
    );
    return BaseResponseDto.success({ id: earning.id });
  }

  private assertPeriodInLocation(
    period: { locationId: string },
    locationId: string,
  ): void {
    if (period.locationId !== locationId) {
      throw new NotFoundException('Payroll period not found');
    }
  }

  /** The own pay tab lists only periods with a result of the member; any other one stays unknown. */
  private assertStaffInPeriod(
    period: { results: { staffId: string }[] },
    staffId: string,
  ): void {
    if (!period.results.some((result) => result.staffId === staffId)) {
      throw new NotFoundException('Payroll period not found');
    }
  }

  private assertResultInLocation(
    result: { locationId: string },
    locationId: string,
  ): void {
    if (result.locationId !== locationId) {
      throw new NotFoundException('Payroll result not found');
    }
  }
}
