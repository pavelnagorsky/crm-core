import { PersonTerm, ResourceTerm } from '@prisma/client';
import { PERSON_TERM_FORMS, RESOURCE_TERM_FORMS } from '../terms/constants/term-forms.constants.js';
import { TermFormsDto } from '../terms/dto/term-forms.dto.js';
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
  Post,
  Put,
} from '@nestjs/common';
import {
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { ApiResponseArray } from '../../../shared/dto/api-response-array.dto.js';
import { ApiResponse } from '../../../shared/dto/api-response.dto.js';
import { BaseResponseDto } from '../../../shared/dto/base-response.dto.js';
import { IdResponseDto } from '../../../shared/dto/id-response.dto.js';
import { COUNTRY_DEFAULTS } from '../../../shared/geo/country-defaults.js';
import { Claim } from '../../access/enums/claim.enum.js';
import { hasPermission } from '../../access/utils/assert-permission.js';
import { Read, Write } from '../../access/utils/permission.js';
import { auditActorFromToken } from '../../audit/utils/audit-actor-from-token.js';
import { Auth } from '../../auth/decorators/auth.decorator.js';
import { Permissions } from '../../auth/decorators/permissions.decorator.js';
import { TokenPayload } from '../../auth/decorators/token-payload.decorator.js';
import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';
import { CreateLocationDto } from '../dto/create-location.dto.js';
import { BusinessTypeResponseDto } from '../dto/business-type-response.dto.js';
import { LocationBusinessTypesResponseDto } from '../dto/location-business-types-response.dto.js';
import { LocationCountryOptionDto } from '../dto/location-country-option.dto.js';
import { LocationOptionsResponseDto } from '../dto/location-options-response.dto.js';
import { LocationPublicResponseDto } from '../dto/location-public-response.dto.js';
import { LocationResponseDto } from '../dto/location-response.dto.js';
import { UpdateLocationDto } from '../dto/update-location.dto.js';
import { LocationGeocodingService } from '../services/location-geocoding.service.js';
import { LocationService } from '../services/location.service.js';
import { BUSINESS_TYPES } from '../constants/business-types.constants.js';

@ApiTags('Locations')
@Controller()
export class LocationController {
  constructor(
    private readonly locationService: LocationService,
    private readonly geocoding: LocationGeocodingService,
  ) {}

  @ApiOperation({
    summary: 'List location countries and locale options',
  })
  @ApiOkResponse({ type: ApiResponse(LocationOptionsResponseDto) })
  @Auth()
  @Get('locations/options')
  async options(): Promise<BaseResponseDto<LocationOptionsResponseDto>> {
    return BaseResponseDto.success({
      countries: Object.entries(COUNTRY_DEFAULTS).map(
        ([countryCode, defaults]) =>
          new LocationCountryOptionDto(countryCode, defaults),
      ),
    });
  }

  @ApiOperation({
    summary: 'List business types',
    description:
      'Business types with their feature presets and words, in the order of the location form, and the words to pick from.',
  })
  @ApiOkResponse({ type: ApiResponse(LocationBusinessTypesResponseDto) })
  @Auth()
  @Get('locations/business-types')
  async businessTypes(): Promise<
    BaseResponseDto<LocationBusinessTypesResponseDto>
  > {
    return BaseResponseDto.success({
      businessTypes: BUSINESS_TYPES.map(BusinessTypeResponseDto.fromEntry),
      personTerms: Object.values(PersonTerm).map((code) => ({
        code,
        forms: TermFormsDto.from(PERSON_TERM_FORMS[code]),
      })),
      resourceTerms: Object.values(ResourceTerm).map((code) => ({
        code,
        forms: TermFormsDto.from(RESOURCE_TERM_FORMS[code]),
      })),
    });
  }

  @ApiOperation({ summary: 'Create a location in a brand' })
  @ApiCreatedResponse({ type: ApiResponse(IdResponseDto) })
  @Permissions(Write(Claim.LOCATION_CREATE))
  @Post('brands/:brandId/locations')
  async create(
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Body() dto: CreateLocationDto,
    @TokenPayload() payload: TokenPayloadDto,
  ): Promise<BaseResponseDto<{ id: string }>> {
    const location = await this.locationService.create(
      brandId,
      dto,
      auditActorFromToken(payload, brandId),
    );
    return BaseResponseDto.success({ id: location.id });
  }

  @ApiOperation({ summary: 'List the locations of a brand' })
  @ApiOkResponse({ type: ApiResponseArray(LocationResponseDto) })
  @Auth()
  @Get('brands/:brandId/locations')
  async listByBrand(
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<LocationResponseDto[]>> {
    const locations = await this.locationService.listByBrand(brandId);
    return BaseResponseDto.success(
      locations
        .filter((location) =>
          hasPermission(token, Read(Claim.LOCATION), location.id),
        )
        .map((location) =>
          LocationResponseDto.fromEntity(location, this.geocoding.enabled),
        ),
    );
  }

  @ApiOperation({ summary: 'Get a location' })
  @ApiOkResponse({ type: ApiResponse(LocationResponseDto) })
  @Permissions(Read(Claim.LOCATION))
  @Get('locations/:locationId')
  async findById(
    @Param('locationId', ParseUUIDPipe) locationId: string,
  ): Promise<BaseResponseDto<LocationResponseDto>> {
    return BaseResponseDto.success(
      LocationResponseDto.fromEntity(
        await this.locationService.findById(locationId),
        this.geocoding.enabled,
      ),
    );
  }

  @ApiOperation({ summary: 'Update a location' })
  @ApiOkResponse({ type: ApiResponse(IdResponseDto) })
  @Permissions(Write(Claim.LOCATION_SETTINGS))
  @Put('locations/:locationId')
  async update(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Body() dto: UpdateLocationDto,
    @Body() rawBody: Record<string, unknown>,
    @TokenPayload() payload: TokenPayloadDto,
  ): Promise<BaseResponseDto<{ id: string }>> {
    const location = await this.locationService.update(
      locationId,
      dto,
      rawBody,
      auditActorFromToken(payload, locationId),
    );
    return BaseResponseDto.success({ id: location.id });
  }

  @ApiOperation({ summary: 'Get public location details' })
  @ApiOkResponse({ type: ApiResponse(LocationPublicResponseDto) })
  @Get('locations/:locationId/public')
  @Header('Cache-Control', 'no-store')
  async findPublic(
    @Param('locationId', ParseUUIDPipe) locationId: string,
  ): Promise<BaseResponseDto<LocationPublicResponseDto>> {
    return BaseResponseDto.success(
      LocationPublicResponseDto.fromEntity(
        await this.locationService.findPublicProfile(locationId),
      ),
    );
  }

  @ApiOperation({ summary: 'Delete a location' })
  @ApiConflictResponse({
    description:
      'BUSINESS_HAS_OPEN_BOOKINGS: cancel or complete open current and upcoming bookings first; responseValue.openBookingsCount contains the count',
  })
  @ApiNoContentResponse()
  @Permissions(Write(Claim.LOCATION_SETTINGS))
  @Delete('locations/:locationId')
  @HttpCode(HttpStatus.NO_CONTENT)
  async delete(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @TokenPayload() payload: TokenPayloadDto,
  ): Promise<void> {
    await this.locationService.delete(
      locationId,
      auditActorFromToken(payload, locationId),
    );
  }
}
