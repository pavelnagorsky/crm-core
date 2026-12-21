import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  Res,
  StreamableFile,
} from '@nestjs/common';
import {
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiProduces,
  ApiTags,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { Claim } from '../../access/enums/claim.enum.js';
import {
  assertPermission,
  hasPermission,
} from '../../access/utils/assert-permission.js';
import { Read, Write } from '../../access/utils/permission.js';
import { ApiResponseArray } from '../../../shared/dto/api-response-array.dto.js';
import { ApiResponse } from '../../../shared/dto/api-response.dto.js';
import { BaseResponseDto } from '../../../shared/dto/base-response.dto.js';
import { IdResponseDto } from '../../../shared/dto/id-response.dto.js';
import { XlsxUtils } from '../../../shared/xlsx/xlsx.utils.js';
import { auditActorFromToken } from '../../audit/utils/audit-actor-from-token.js';
import { Permissions } from '../../auth/decorators/permissions.decorator.js';
import { TokenPayload } from '../../auth/decorators/token-payload.decorator.js';
import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';
import { ChangeStaffStatusDto } from '../dto/change-staff-status.dto.js';
import { CreateStaffDto } from '../dto/create-staff.dto.js';
import { GetShiftsRequestDto } from '../dto/get-shifts-request.dto.js';
import { ReplaceShiftsRequestDto } from '../dto/replace-shifts-request.dto.js';
import { ShiftItemDto } from '../dto/shift-item.dto.js';
import { ShiftsResponseDto } from '../dto/shifts-response.dto.js';
import { StaffExportRequestDto } from '../export/dto/staff-export-request.dto.js';
import { StaffResponseDto } from '../dto/staff-response.dto.js';
import { StaffSearchRequestDto } from '../dto/staff-search-request.dto.js';
import { StaffSearchResponseDto } from '../dto/staff-search-response.dto.js';
import { StaffStatusCountResponseDto } from '../dto/staff-status-count-response.dto.js';
import { ReviewsFacade } from '../../reviews/reviews.facade.js';
import { StaffDirectoryItemDto } from '../dto/staff-directory-item.dto.js';
import { UpdateStaffDto } from '../dto/update-staff.dto.js';
import { StaffExportService } from '../export/services/staff-export.service.js';
import { StaffAccessService } from '../services/staff-access.service.js';
import { StaffCreationService } from '../services/staff-creation.service.js';
import { StaffService } from '../services/staff.service.js';
import { ReplaceStaffShiftsRequestDto } from '../dto/replace-staff-shifts-request.dto.js';
import { StaffCreateResponseDto } from '../dto/staff-create-response.dto.js';
import { StaffKindRequestDto } from '../dto/staff-kind-request.dto.js';
import { scopeOfKind } from '../rules/staff-scope.rules.js';

@ApiTags('Staff')
@Controller()
export class StaffController {
  constructor(
    private readonly staffService: StaffService,
    private readonly staffExportService: StaffExportService,
    private readonly access: StaffAccessService,
    private readonly reviews: ReviewsFacade,
    private readonly creation: StaffCreationService,
  ) {}

  @ApiOperation({
    summary: 'List staff names',
    description: 'For the booking calendar and reassignment.',
  })
  @ApiOkResponse({ type: ApiResponseArray(StaffDirectoryItemDto) })
  @Permissions([Read(Claim.BOOKING), Read(Claim.BOOKING_OWN)])
  @Get('locations/:locationId/staff/directory')
  async directory(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Query() { kind }: StaffKindRequestDto,
  ): Promise<BaseResponseDto<StaffDirectoryItemDto[]>> {
    const staff = await this.staffService.listInLocation(
      locationId,
      scopeOfKind(kind),
    );
    const summaries = await this.reviews.getStaffSummaries(
      locationId,
      staff.map((member) => member.id),
    );
    return BaseResponseDto.success(
      staff.map((member) =>
        StaffDirectoryItemDto.fromEntity(
          member,
          summaries.get(member.id) ?? null,
        ),
      ),
    );
  }

  @ApiOperation({
    summary: 'Create a staff member or several resources',
    description:
      'A resource without serviceIds gets the services of the last active resource with the same name, else of the last created resource, else every active service of resources. A card with services takes a plan seat: PLAN_STAFF_LIMIT_REACHED.',
  })
  @ApiCreatedResponse({ type: ApiResponse(StaffCreateResponseDto) })
  @ApiForbiddenResponse({
    description: 'A price level other than base also needs pricing:write',
    type: ForbiddenException,
  })
  @Permissions(Write(Claim.STAFF))
  @Post('locations/:locationId/staff')
  async create(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Body() dto: CreateStaffDto,
    @TokenPayload() tokenPayload: TokenPayloadDto,
  ): Promise<BaseResponseDto<StaffCreateResponseDto>> {
    if (dto.priceLevelId != null)
      assertPermission(tokenPayload, Write(Claim.PRICING), locationId);
    const staff = await this.creation.create(
      locationId,
      dto,
      auditActorFromToken(tokenPayload, locationId),
    );
    return BaseResponseDto.success({ ids: staff.map((member) => member.id) });
  }

  @ApiOperation({ summary: 'Update a staff member' })
  @ApiOkResponse({ type: ApiResponse(IdResponseDto) })
  @ApiNotFoundResponse({ description: 'Staff member not found' })
  @ApiForbiddenResponse({
    description: 'Changing priceLevelId also needs pricing:write',
    type: ForbiddenException,
  })
  @Permissions(Write(Claim.STAFF))
  @Put('locations/:locationId/staff/:id')
  async update(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateStaffDto,
    @TokenPayload() tokenPayload: TokenPayloadDto,
  ): Promise<BaseResponseDto<IdResponseDto>> {
    if (
      dto.priceLevelId !== undefined &&
      !hasPermission(tokenPayload, Write(Claim.PRICING), locationId)
    ) {
      const current = await this.staffService.findWithServiceCountInLocation(
        locationId,
        id,
      );
      if (dto.priceLevelId !== current.priceLevelId)
        assertPermission(tokenPayload, Write(Claim.PRICING), locationId);
    }
    const updated = await this.staffService.update(
      locationId,
      id,
      dto,
      auditActorFromToken(tokenPayload, locationId),
    );
    return BaseResponseDto.success({ id: updated.id });
  }

  @ApiOperation({ summary: 'Get staff counts per status' })
  @ApiOkResponse({ type: ApiResponseArray(StaffStatusCountResponseDto) })
  @Permissions(Read(Claim.STAFF))
  @Get('locations/:locationId/staff/status-counts')
  async getStatusCounts(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Query() { kind }: StaffKindRequestDto,
  ): Promise<BaseResponseDto<StaffStatusCountResponseDto[]>> {
    const counts = await this.staffService.getStatusCounts(
      locationId,
      scopeOfKind(kind),
    );
    return BaseResponseDto.success(counts);
  }

  @ApiOperation({ summary: 'Export staff members as XLSX' })
  @ApiProduces(XlsxUtils.mimeType)
  @ApiOkResponse({ description: 'File stream' })
  @Permissions(Read(Claim.STAFF_EXPORT))
  @Get('locations/:locationId/staff/export')
  async export(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Query() dto: StaffExportRequestDto,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    const { stream, filename } = await this.staffExportService.stream(
      locationId,
      dto,
    );
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    return new StreamableFile(stream, { type: XlsxUtils.mimeType });
  }

  @ApiOperation({ summary: 'Get a staff member' })
  @ApiOkResponse({ type: ApiResponse(StaffResponseDto) })
  @ApiNotFoundResponse({ description: 'Staff member not found' })
  @Permissions([Read(Claim.STAFF), Read(Claim.STAFF_OWN)])
  @Get('locations/:locationId/staff/:id')
  async findById(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<StaffResponseDto>> {
    await this.access.assertStaff(
      token,
      locationId,
      id,
      Read(Claim.STAFF),
      Read(Claim.STAFF_OWN),
    );
    const staff = await this.staffService.findWithServiceCountInLocation(
      locationId,
      id,
    );
    const summaries = await this.reviews.getStaffSummaries(locationId, [id]);
    return BaseResponseDto.success(
      StaffResponseDto.fromEntity(staff, summaries.get(id) ?? null),
    );
  }

  @ApiOperation({ summary: 'Search staff members' })
  @ApiOkResponse({ type: ApiResponse(StaffSearchResponseDto) })
  @Permissions(Read(Claim.STAFF))
  @Get('locations/:locationId/staff')
  async search(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Query() dto: StaffSearchRequestDto,
  ): Promise<BaseResponseDto<StaffSearchResponseDto>> {
    const { items, totalItems } = await this.staffService.search(
      locationId,
      dto,
    );
    const summaries = await this.reviews.getStaffSummaries(
      locationId,
      items.map((member) => member.id),
    );
    const flags = await this.staffService.listScheduleFlags(locationId, items);
    return BaseResponseDto.success(
      new StaffSearchResponseDto(
        items.map((member) =>
          StaffResponseDto.fromEntity(
            member,
            summaries.get(member.id) ?? null,
            flags.get(member.id),
          ),
        ),
        dto.page,
        // All rows make one page.
        dto.isExport ? Math.max(totalItems, 1) : dto.pageSize,
        totalItems,
      ),
    );
  }

  @ApiOperation({ summary: 'Change the status of a staff member' })
  @ApiNoContentResponse()
  @ApiNotFoundResponse({ description: 'Staff member not found' })
  @ApiConflictResponse({ description: 'Staff member already has this status' })
  @Permissions(Write(Claim.STAFF))
  @Patch('locations/:locationId/staff/:id/status')
  @HttpCode(HttpStatus.NO_CONTENT)
  async changeStatus(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ChangeStaffStatusDto,
    @TokenPayload() tokenPayload: TokenPayloadDto,
  ): Promise<void> {
    await this.staffService.changeStatus(
      locationId,
      id,
      dto,
      auditActorFromToken(tokenPayload, locationId),
    );
  }

  @ApiOperation({ summary: 'Delete a staff member' })
  @ApiNoContentResponse()
  @ApiNotFoundResponse({ description: 'Staff member not found' })
  @ApiConflictResponse({ description: 'Staff member has associated bookings' })
  @Permissions(Write(Claim.STAFF))
  @Delete('locations/:locationId/staff/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async delete(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @TokenPayload() tokenPayload: TokenPayloadDto,
  ): Promise<void> {
    await this.staffService.delete(
      locationId,
      id,
      auditActorFromToken(tokenPayload, locationId),
    );
  }

  @ApiOperation({
    summary: 'Get the shifts of a staff member',
    description: 'Shifts within a date range.',
  })
  @ApiOkResponse({ type: ApiResponse(ShiftsResponseDto) })
  @ApiNotFoundResponse({ description: 'Staff member not found' })
  @Permissions([Read(Claim.STAFF), Read(Claim.STAFF_OWN)])
  @Get('locations/:locationId/staff/:id/shifts')
  async getShifts(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() dto: GetShiftsRequestDto,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<ShiftsResponseDto>> {
    await this.access.assertStaff(
      token,
      locationId,
      id,
      Read(Claim.STAFF),
      Read(Claim.STAFF_OWN),
    );
    const shifts = await this.staffService.getShifts(locationId, id, dto);
    return BaseResponseDto.success(
      new ShiftsResponseDto(
        dto.from,
        dto.to,
        shifts.map(ShiftItemDto.fromEntity),
      ),
    );
  }

  @ApiOperation({
    summary: 'Replace the shifts of a staff member',
    description: 'Replaces shifts within a date range.',
  })
  @ApiOkResponse({ type: ApiResponse(ShiftsResponseDto) })
  @ApiNotFoundResponse({ description: 'Staff member not found' })
  @Permissions(Write(Claim.STAFF))
  @Put('locations/:locationId/staff/:id/shifts')
  async replaceShifts(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReplaceShiftsRequestDto,
    @TokenPayload() tokenPayload: TokenPayloadDto,
  ): Promise<BaseResponseDto<ShiftsResponseDto>> {
    const shifts = await this.staffService.replaceShifts(
      locationId,
      id,
      dto,
      auditActorFromToken(tokenPayload, locationId),
    );
    return BaseResponseDto.success(
      new ShiftsResponseDto(
        dto.from,
        dto.to,
        shifts.map(ShiftItemDto.fromEntity),
      ),
    );
  }

  @ApiOperation({
    summary: 'Replace the shifts of several staff members',
    description: 'Replaces shifts within a date range.',
  })
  @ApiNoContentResponse()
  @ApiNotFoundResponse({ description: 'Staff member not found' })
  @Permissions(Write(Claim.STAFF))
  @HttpCode(HttpStatus.NO_CONTENT)
  @Put('locations/:locationId/staff-shifts')
  async replaceStaffShifts(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Body() dto: ReplaceStaffShiftsRequestDto,
    @TokenPayload() tokenPayload: TokenPayloadDto,
  ): Promise<void> {
    await this.staffService.replaceStaffShifts(
      locationId,
      dto,
      auditActorFromToken(tokenPayload, locationId),
    );
  }
}
