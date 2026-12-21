import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Param,
  ParseUUIDPipe,
  Put,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { ApiResponse } from '../../../shared/dto/api-response.dto.js';
import { BaseResponseDto } from '../../../shared/dto/base-response.dto.js';
import { Claim } from '../../access/enums/claim.enum.js';
import { assertPermission, hasPermission } from '../../access/utils/assert-permission.js';
import { Read, Write } from '../../access/utils/permission.js';
import { IdResponseDto } from '../../../shared/dto/id-response.dto.js';
import { StaffService } from '../../staff/services/staff.service.js';
import { auditActorFromToken } from '../../audit/utils/audit-actor-from-token.js';
import { Permissions } from '../../auth/decorators/permissions.decorator.js';
import { TokenPayload } from '../../auth/decorators/token-payload.decorator.js';
import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';
import { ServicePricesResponseDto } from '../dto/service-prices-response.dto.js';
import { SetServiceLevelPricesDto } from '../dto/set-service-level-prices.dto.js';
import { SetServiceStaffPricesDto } from '../dto/set-service-staff-prices.dto.js';
import { SetStaffServiceSetupDto } from '../dto/set-staff-service-setup.dto.js';
import { SetStaffServicePricesDto } from '../dto/set-staff-service-prices.dto.js';
import { StaffServicePricesResponseDto } from '../dto/staff-service-prices-response.dto.js';
import { ServicePricesService } from '../services/service-prices.service.js';

@ApiTags('Pricing')
@Controller('locations/:locationId')
export class ServicePricesController {
  constructor(
    private readonly prices: ServicePricesService,
    private readonly staff: StaffService,
  ) {}

  @ApiOperation({
    summary: 'Get the prices of a service',
    description: 'Base prices, prices by level and by staff member.',
  })
  @ApiOkResponse({ type: ApiResponse(ServicePricesResponseDto) })
  @ApiNotFoundResponse({ description: 'Service not found' })
  @Permissions(Read(Claim.PRICING))
  @Get('services/:serviceId/prices')
  async getServicePrices(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Param('serviceId', ParseUUIDPipe) serviceId: string,
  ): Promise<BaseResponseDto<ServicePricesResponseDto>> {
    const view = await this.prices.getServicePrices(locationId, serviceId);
    return BaseResponseDto.success(ServicePricesResponseDto.fromView(view));
  }

  @ApiOperation({
    summary: 'Set the level prices of a service',
    description: 'Prices of the non-default levels.',
  })
  @ApiOkResponse({ type: ApiResponse(ServicePricesResponseDto) })
  @ApiNotFoundResponse({
    description: 'Service not found or PRICE_LEVEL_NOT_FOUND',
  })
  @ApiBadRequestResponse({ description: 'PRICE_LEVEL_DEFAULT_PRICE' })
  @Permissions(Write(Claim.PRICING))
  @Put('services/:serviceId/level-prices')
  async setLevelPrices(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Param('serviceId', ParseUUIDPipe) serviceId: string,
    @Body() dto: SetServiceLevelPricesDto,
    @TokenPayload() tokenPayload: TokenPayloadDto,
  ): Promise<BaseResponseDto<ServicePricesResponseDto>> {
    const view = await this.prices.setLevelPrices(
      locationId,
      serviceId,
      dto,
      auditActorFromToken(tokenPayload, locationId),
    );
    return BaseResponseDto.success(ServicePricesResponseDto.fromView(view));
  }

  @ApiOperation({
    summary: 'Set the personal prices for a service',
    description: 'Prices of individual staff members.',
  })
  @ApiOkResponse({ type: ApiResponse(ServicePricesResponseDto) })
  @ApiNotFoundResponse({ description: 'Service not found' })
  @ApiBadRequestResponse({ description: 'STAFF_SERVICE_NOT_ASSIGNED' })
  @Permissions(Write(Claim.PRICING))
  @Put('services/:serviceId/staff-prices')
  async setStaffPrices(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Param('serviceId', ParseUUIDPipe) serviceId: string,
    @Body() dto: SetServiceStaffPricesDto,
    @TokenPayload() tokenPayload: TokenPayloadDto,
  ): Promise<BaseResponseDto<ServicePricesResponseDto>> {
    const view = await this.prices.setStaffPrices(
      locationId,
      serviceId,
      dto,
      auditActorFromToken(tokenPayload, locationId),
    );
    return BaseResponseDto.success(ServicePricesResponseDto.fromView(view));
  }

  @ApiOperation({ summary: 'Get the service prices of a staff member' })
  @ApiOkResponse({ type: ApiResponse(StaffServicePricesResponseDto) })
  @ApiNotFoundResponse({ description: 'Staff member not found' })
  @Permissions(Read(Claim.PRICING))
  @Get('staff/:staffId/service-prices')
  async getStaffServicePrices(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Param('staffId', ParseUUIDPipe) staffId: string,
  ): Promise<BaseResponseDto<StaffServicePricesResponseDto>> {
    const view = await this.prices.getStaffServicePrices(locationId, staffId);
    return BaseResponseDto.success(
      StaffServicePricesResponseDto.fromView(view),
    );
  }

  @ApiOperation({ summary: 'Set the personal prices of a staff member' })
  @ApiOkResponse({ type: ApiResponse(StaffServicePricesResponseDto) })
  @ApiNotFoundResponse({ description: 'Staff member not found' })
  @ApiBadRequestResponse({ description: 'STAFF_SERVICE_NOT_ASSIGNED' })
  @Permissions(Write(Claim.PRICING))
  @Put('staff/:staffId/service-prices')
  async setStaffServicePrices(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Param('staffId', ParseUUIDPipe) staffId: string,
    @Body() dto: SetStaffServicePricesDto,
    @TokenPayload() tokenPayload: TokenPayloadDto,
  ): Promise<BaseResponseDto<StaffServicePricesResponseDto>> {
    const view = await this.prices.setStaffServicePrices(
      locationId,
      staffId,
      dto,
      auditActorFromToken(tokenPayload, locationId),
    );
    return BaseResponseDto.success(
      StaffServicePricesResponseDto.fromView(view),
    );
  }

  @ApiOperation({
    summary: 'Save the services and prices of a staff member',
    description:
      'Sets the full list of services, the price level and the personal prices of the member in one transaction with one audit event. services[].personalPrice absent keeps the price, null resets it. Sending personalPrice, or a price level other than the current one, also needs pricing:write.',
  })
  @ApiOkResponse({ type: ApiResponse(IdResponseDto) })
  @ApiNotFoundResponse({
    description: 'Staff member, service or PRICE_LEVEL_NOT_FOUND',
  })
  @ApiBadRequestResponse({ description: 'STAFF_SERVICE_NOT_ASSIGNED' })
  @ApiForbiddenResponse({
    description: 'Prices or the level need pricing:write',
    type: ForbiddenException,
  })
  @Permissions(Write(Claim.STAFF))
  @Put('staff/:staffId/service-setup')
  async setStaffServiceSetup(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Param('staffId', ParseUUIDPipe) staffId: string,
    @Body() dto: SetStaffServiceSetupDto,
    @TokenPayload() tokenPayload: TokenPayloadDto,
  ): Promise<BaseResponseDto<IdResponseDto>> {
    if (!hasPermission(tokenPayload, Write(Claim.PRICING), locationId)) {
      if (dto.services.some((item) => item.personalPrice !== undefined))
        assertPermission(tokenPayload, Write(Claim.PRICING), locationId);
      if (dto.priceLevelId !== undefined) {
        const current = await this.staff.findWithServiceCountInLocation(
          locationId,
          staffId,
        );
        if (dto.priceLevelId !== current.priceLevelId)
          assertPermission(tokenPayload, Write(Claim.PRICING), locationId);
      }
    }
    await this.prices.setStaffServiceSetup(
      locationId,
      staffId,
      dto,
      auditActorFromToken(tokenPayload, locationId),
    );
    return BaseResponseDto.success({ id: staffId });
  }
}
