import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { ApiResponse } from '../../../../shared/dto/api-response.dto.js';
import { BaseResponseDto } from '../../../../shared/dto/base-response.dto.js';
import { Claim } from '../../../access/enums/claim.enum.js';
import { Read, Write } from '../../../access/utils/permission.js';
import { auditActorFromToken } from '../../../audit/utils/audit-actor-from-token.js';
import { Permissions } from '../../../auth/decorators/permissions.decorator.js';
import { TokenPayload } from '../../../auth/decorators/token-payload.decorator.js';
import { TokenPayloadDto } from '../../../auth/dto/token-payload.dto.js';
import { HoursOverrideInputDto } from '../dto/hours-override-input.dto.js';
import { HoursOverrideResponseDto } from '../dto/hours-override-response.dto.js';
import { LocationHoursResponseDto } from '../dto/location-hours-response.dto.js';
import { ReplaceWeekHoursDto } from '../dto/replace-week-hours.dto.js';
import { LocationHoursService } from '../services/location-hours.service.js';

const INVALID_HOURS =
  'LOCATION_HOURS_INVALID: a weekday twice, close not after open or past 24:00, dateTo before dateFrom or in the past, more than 50 upcoming special hours';

/** Location hours (docs/resources-rental-tech.md, 8.2). New hours never move or cancel bookings. */
@ApiTags('Locations')
@Controller('locations/:locationId/hours')
export class LocationHoursController {
  constructor(private readonly hours: LocationHoursService) {}

  @ApiOperation({
    summary: 'Get the working hours of a location',
    description: 'The usual week and all special hours.',
  })
  @ApiOkResponse({ type: ApiResponse(LocationHoursResponseDto) })
  @Permissions(Read(Claim.LOCATION))
  @Get()
  async get(
    @Param('locationId', ParseUUIDPipe) locationId: string,
  ): Promise<BaseResponseDto<LocationHoursResponseDto>> {
    return BaseResponseDto.success(
      LocationHoursResponseDto.from(await this.hours.read(locationId)),
    );
  }

  @ApiOperation({ summary: 'Replace the usual working week' })
  @ApiOkResponse({ type: ApiResponse(LocationHoursResponseDto) })
  @ApiBadRequestResponse({ description: INVALID_HOURS })
  @Permissions(Write(Claim.LOCATION_SETTINGS))
  @Put()
  async replaceWeek(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Body() dto: ReplaceWeekHoursDto,
    @TokenPayload() payload: TokenPayloadDto,
  ): Promise<BaseResponseDto<LocationHoursResponseDto>> {
    return BaseResponseDto.success(
      LocationHoursResponseDto.from(
        await this.hours.replaceWeek(
          locationId,
          dto.week,
          auditActorFromToken(payload, locationId),
        ),
      ),
    );
  }

  @ApiOperation({ summary: 'Add special hours' })
  @ApiCreatedResponse({ type: ApiResponse(HoursOverrideResponseDto) })
  @ApiBadRequestResponse({ description: INVALID_HOURS })
  @Permissions(Write(Claim.LOCATION_SETTINGS))
  @Post('overrides')
  async createOverride(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Body() dto: HoursOverrideInputDto,
    @TokenPayload() payload: TokenPayloadDto,
  ): Promise<BaseResponseDto<HoursOverrideResponseDto>> {
    return BaseResponseDto.success(
      HoursOverrideResponseDto.from(
        await this.hours.createOverride(
          locationId,
          dto,
          auditActorFromToken(payload, locationId),
        ),
      ),
    );
  }

  @ApiOperation({
    summary: 'Replace special hours',
    description: 'The entry is replaced as a whole.',
  })
  @ApiOkResponse({ type: ApiResponse(HoursOverrideResponseDto) })
  @ApiBadRequestResponse({ description: INVALID_HOURS })
  @ApiNotFoundResponse({ description: 'LOCATION_HOURS_OVERRIDE_NOT_FOUND' })
  @Permissions(Write(Claim.LOCATION_SETTINGS))
  @Patch('overrides/:overrideId')
  async updateOverride(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Param('overrideId', ParseUUIDPipe) overrideId: string,
    @Body() dto: HoursOverrideInputDto,
    @TokenPayload() payload: TokenPayloadDto,
  ): Promise<BaseResponseDto<HoursOverrideResponseDto>> {
    return BaseResponseDto.success(
      HoursOverrideResponseDto.from(
        await this.hours.updateOverride(
          locationId,
          overrideId,
          dto,
          auditActorFromToken(payload, locationId),
        ),
      ),
    );
  }

  @ApiOperation({ summary: 'Delete special hours' })
  @ApiNoContentResponse()
  @ApiNotFoundResponse({ description: 'LOCATION_HOURS_OVERRIDE_NOT_FOUND' })
  @Permissions(Write(Claim.LOCATION_SETTINGS))
  @Delete('overrides/:overrideId')
  @HttpCode(HttpStatus.NO_CONTENT)
  async deleteOverride(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Param('overrideId', ParseUUIDPipe) overrideId: string,
    @TokenPayload() payload: TokenPayloadDto,
  ): Promise<void> {
    await this.hours.deleteOverride(
      locationId,
      overrideId,
      auditActorFromToken(payload, locationId),
    );
  }
}
