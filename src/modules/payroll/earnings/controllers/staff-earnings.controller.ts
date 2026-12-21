import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiCreatedResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { Claim } from '../../../access/enums/claim.enum.js';
import { Read, Write } from '../../../access/utils/permission.js';
import { ApiResponse } from '../../../../shared/dto/api-response.dto.js';
import { BaseResponseDto } from '../../../../shared/dto/base-response.dto.js';
import { IdResponseDto } from '../../../../shared/dto/id-response.dto.js';
import { auditActorFromToken } from '../../../audit/utils/audit-actor-from-token.js';
import { Permissions } from '../../../auth/decorators/permissions.decorator.js';
import { TokenPayload } from '../../../auth/decorators/token-payload.decorator.js';
import { TokenPayloadDto } from '../../../auth/dto/token-payload.dto.js';
import { StaffPayrollResultItemDto } from '../../periods/dto/staff-payroll-result-item.dto.js';
import { StaffPayrollResultSearchResponseDto } from '../../periods/dto/staff-payroll-result-search-response.dto.js';
import { StaffPayrollSummaryRequestDto } from '../../periods/dto/staff-payroll-summary-request.dto.js';
import { StaffPayrollSummaryResponseDto } from '../../periods/dto/staff-payroll-summary-response.dto.js';
import { StaffPayrollSummaryService } from '../../periods/services/staff-payroll-summary.service.js';
import { PaginationRequestDto } from '../../../../shared/dto/pagination-request.dto.js';
import { StaffAccessService } from '../../../staff/services/staff-access.service.js';
import { CreateManualEarningDto } from '../dto/create-manual-earning.dto.js';
import { StaffEarningResponseDto } from '../dto/staff-earning-response.dto.js';
import { StaffEarningSearchRequestDto } from '../dto/staff-earning-search-request.dto.js';
import { StaffEarningSearchResponseDto } from '../dto/staff-earning-search-response.dto.js';
import { StaffEarningsByStaffRequestDto } from '../dto/staff-earnings-by-staff-request.dto.js';
import { StaffEarningsService } from '../services/staff-earnings.service.js';

@ApiTags('Payroll')
@Controller()
export class StaffEarningsController {
  constructor(
    private readonly earnings: StaffEarningsService,
    private readonly access: StaffAccessService,
    private readonly summaries: StaffPayrollSummaryService,
  ) {}

  @ApiOperation({ summary: 'Search staff earnings' })
  @ApiOkResponse({ type: ApiResponse(StaffEarningSearchResponseDto) })
  @Permissions([Read(Claim.PAYROLL), Read(Claim.PAYROLL_OWN)])
  @Get('locations/:locationId/payroll/earnings')
  async search(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Query() dto: StaffEarningSearchRequestDto,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<StaffEarningSearchResponseDto>> {
    const staffId = await this.access.resolveStaffId(
      token,
      locationId,
      Read(Claim.PAYROLL),
      Read(Claim.PAYROLL_OWN),
    );
    const { items, totalItems } = await this.earnings.search(
      locationId,
      staffId ? { ...dto, staffId } : dto,
    );
    return BaseResponseDto.success(
      new StaffEarningSearchResponseDto(
        items.map(StaffEarningResponseDto.fromEntity),
        dto.page,
        dto.pageSize,
        totalItems,
      ),
    );
  }

  @ApiOperation({ summary: 'List the earnings of a staff member' })
  @ApiOkResponse({ type: ApiResponse(StaffEarningSearchResponseDto) })
  @Permissions([Read(Claim.PAYROLL), Read(Claim.PAYROLL_OWN)])
  @Get('locations/:locationId/staff/:id/earnings')
  async listForStaff(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() dto: StaffEarningsByStaffRequestDto,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<StaffEarningSearchResponseDto>> {
    await this.access.assertStaff(
      token,
      locationId,
      id,
      Read(Claim.PAYROLL),
      Read(Claim.PAYROLL_OWN),
    );
    const { items, totalItems } = await this.earnings.search(locationId, {
      ...dto,
      staffId: id,
    });
    return BaseResponseDto.success(
      new StaffEarningSearchResponseDto(
        items.map(StaffEarningResponseDto.fromEntity),
        dto.page,
        dto.pageSize,
        totalItems,
      ),
    );
  }

  @ApiOperation({
    summary: 'Get the payroll summary of a staff member',
    description:
      'Accrued for a range and the last payout. accrued: earnings of the range (location days, both ends included) with how many of them lie on days no payroll period covers yet. lastPaid: the latest paid period with a result of the member, null if none.',
  })
  @ApiOkResponse({ type: ApiResponse(StaffPayrollSummaryResponseDto) })
  @Permissions([Read(Claim.PAYROLL), Read(Claim.PAYROLL_OWN)])
  @Get('locations/:locationId/staff/:id/payroll-summary')
  async summary(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() dto: StaffPayrollSummaryRequestDto,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<StaffPayrollSummaryResponseDto>> {
    await this.access.assertStaff(
      token,
      locationId,
      id,
      Read(Claim.PAYROLL),
      Read(Claim.PAYROLL_OWN),
    );
    const summary = await this.summaries.summary(
      locationId,
      id,
      dto.from,
      dto.to,
    );
    return BaseResponseDto.success(
      StaffPayrollSummaryResponseDto.fromSummary(summary),
    );
  }

  @ApiOperation({
    summary: 'List the payroll results of a staff member',
    description:
      'One row per calculated period the member is in, newest period first (orderDirection ASC reverses it).',
  })
  @ApiOkResponse({ type: ApiResponse(StaffPayrollResultSearchResponseDto) })
  @Permissions([Read(Claim.PAYROLL), Read(Claim.PAYROLL_OWN)])
  @Get('locations/:locationId/staff/:id/payroll-results')
  async results(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() dto: PaginationRequestDto,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<StaffPayrollResultSearchResponseDto>> {
    await this.access.assertStaff(
      token,
      locationId,
      id,
      Read(Claim.PAYROLL),
      Read(Claim.PAYROLL_OWN),
    );
    const { items, totalItems } = await this.summaries.results(
      locationId,
      id,
      dto.page,
      dto.pageSize,
      dto.orderDirection,
    );
    return BaseResponseDto.success(
      new StaffPayrollResultSearchResponseDto(
        items.map(StaffPayrollResultItemDto.fromEntity),
        dto.page,
        dto.pageSize,
        totalItems,
      ),
    );
  }

  @ApiOperation({
    summary: 'Add a manual earning',
    description:
      'A bonus, a deduction or a correction. idempotencyKey: a retry with the same key and values returns the first earning; the key with other values: 409 STAFF_EARNING_IDEMPOTENCY_CONFLICT.',
  })
  @ApiCreatedResponse({ type: ApiResponse(IdResponseDto) })
  @ApiNotFoundResponse({ description: 'Staff member not found' })
  @Permissions(Write(Claim.PAYROLL))
  @Post('locations/:locationId/staff/:id/earnings')
  async createManual(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateManualEarningDto,
    @TokenPayload() tokenPayload: TokenPayloadDto,
  ): Promise<BaseResponseDto<IdResponseDto>> {
    const earning = await this.earnings.createManual(
      locationId,
      id,
      dto,
      auditActorFromToken(tokenPayload, locationId),
    );
    return BaseResponseDto.success({ id: earning.id });
  }
}
