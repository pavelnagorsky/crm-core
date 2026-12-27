import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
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
import { TokenPayload } from '../../auth/decorators/token-payload.decorator.js';
import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';
import { PlatformAdminGuard } from '../../auth/guards/platform-admin.guard.js';
import { NotRenewingDto } from '../dto/not-renewing.dto.js';
import { PlatformActivityRequestDto } from '../dto/platform-activity-request.dto.js';
import { PlatformActivityWeekDto } from '../dto/platform-activity-week.dto.js';
import { PlatformBusinessCardDto } from '../dto/platform-business-card.dto.js';
import { PlatformBusinessCountsDto } from '../dto/platform-business-counts.dto.js';
import { PlatformBusinessFilterDto } from '../dto/platform-business-filter.dto.js';
import { PlatformBusinessMemberDto } from '../dto/platform-business-member.dto.js';
import { PlatformBusinessDto } from '../dto/platform-business.dto.js';
import { PlatformBusinessesRequestDto } from '../dto/platform-businesses-request.dto.js';
import { PlatformBusinessesResponseDto } from '../dto/platform-businesses-response.dto.js';
import { UpdatePlatformBusinessProfileDto } from '../dto/update-platform-business-profile.dto.js';
import { PlatformBusinessProfilesService } from '../services/platform-business-profiles.service.js';
import { PlatformBusinessesService } from '../services/platform-businesses.service.js';

@ApiTags('Platform businesses')
@Controller('admin/platform/businesses')
@UseGuards(PlatformAdminGuard)
@Auth()
@ApiForbiddenResponse({ description: 'Only platform administrators' })
export class PlatformBusinessesController {
  constructor(
    private readonly businesses: PlatformBusinessesService,
    private readonly profiles: PlatformBusinessProfilesService,
  ) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'Businesses of the platform',
    description: 'The newest first. Test and deleted ones only on request.',
  })
  @ApiOkResponse({ type: ApiResponse(PlatformBusinessesResponseDto) })
  async search(
    @Query() dto: PlatformBusinessesRequestDto,
  ): Promise<BaseResponseDto<PlatformBusinessesResponseDto>> {
    const { items, totalItems } = await this.businesses.search(
      dto,
      dto.page,
      dto.pageSize,
      dto.orderBy,
      dto.orderDirection,
    );
    return BaseResponseDto.success(
      new PlatformBusinessesResponseDto(
        items.map((row) => PlatformBusinessDto.fromRow(row)),
        dto.page,
        dto.pageSize,
        totalItems,
      ),
    );
  }

  @Get('counts')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Numbers of the tabs with the same filters' })
  @ApiOkResponse({ type: ApiResponse(PlatformBusinessCountsDto) })
  async counts(
    @Query() dto: PlatformBusinessFilterDto,
  ): Promise<BaseResponseDto<PlatformBusinessCountsDto>> {
    return BaseResponseDto.success(
      PlatformBusinessCountsDto.fromCounts(await this.businesses.counts(dto)),
    );
  }

  @Get(':brandId')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'A business, a deleted one too' })
  @ApiOkResponse({ type: ApiResponse(PlatformBusinessCardDto) })
  @ApiNotFoundResponse({ description: 'Business not found' })
  async card(
    @Param('brandId', ParseUUIDPipe) brandId: string,
  ): Promise<BaseResponseDto<PlatformBusinessCardDto>> {
    return BaseResponseDto.success(
      PlatformBusinessCardDto.fromCard(await this.businesses.card(brandId)),
    );
  }

  @Get(':brandId/activity')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Bookings and sales by week, empty weeks included' })
  @ApiOkResponse({ type: ApiResponseArray(PlatformActivityWeekDto) })
  async activity(
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Query() dto: PlatformActivityRequestDto,
  ): Promise<BaseResponseDto<PlatformActivityWeekDto[]>> {
    return BaseResponseDto.success(
      await this.businesses.activity(brandId, dto.weeks),
    );
  }

  @Get(':brandId/members')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'People with access to the business' })
  @ApiOkResponse({ type: ApiResponseArray(PlatformBusinessMemberDto) })
  async members(
    @Param('brandId', ParseUUIDPipe) brandId: string,
  ): Promise<BaseResponseDto<PlatformBusinessMemberDto[]>> {
    const members = await this.businesses.members(brandId);
    return BaseResponseDto.success(
      members.map((member) => PlatformBusinessMemberDto.fromMember(member)),
    );
  }

  @Patch(':brandId/profile')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'The test mark, the contact and how they found us' })
  @ApiNoContentResponse()
  @ApiNotFoundResponse({ description: 'Business not found' })
  updateProfile(
    @TokenPayload() payload: TokenPayloadDto,
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Body() dto: UpdatePlatformBusinessProfileDto,
  ): Promise<void> {
    return this.profiles.update(payload.sub, brandId, dto);
  }

  @Put(':brandId/not-renewing')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Mark that the business does not renew',
    description: 'A payment for the plan or more days remove the mark.',
  })
  @ApiNoContentResponse()
  @ApiNotFoundResponse({ description: 'Business not found' })
  markNotRenewing(
    @TokenPayload() payload: TokenPayloadDto,
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Body() dto: NotRenewingDto,
  ): Promise<void> {
    return this.profiles.markNotRenewing(
      payload.sub,
      brandId,
      dto.reason,
      dto.note?.trim() || null,
    );
  }

  @Delete(':brandId/not-renewing')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Remove the mark' })
  @ApiNoContentResponse()
  clearNotRenewing(
    @TokenPayload() payload: TokenPayloadDto,
    @Param('brandId', ParseUUIDPipe) brandId: string,
  ): Promise<void> {
    return this.profiles.clearNotRenewing(payload.sub, brandId);
  }
}
