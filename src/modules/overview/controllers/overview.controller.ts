import { Controller, Get, Param, ParseUUIDPipe } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ApiResponse } from '../../../shared/dto/api-response.dto.js';
import { BaseResponseDto } from '../../../shared/dto/base-response.dto.js';
import { Claim } from '../../access/enums/claim.enum.js';
import { hasPermission } from '../../access/utils/assert-permission.js';
import { Read, Write } from '../../access/utils/permission.js';
import { Permissions } from '../../auth/decorators/permissions.decorator.js';
import { TokenPayload } from '../../auth/decorators/token-payload.decorator.js';
import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';
import { LocationService } from '../../location/services/location.service.js';
import { AttentionResponseDto } from '../dto/attention-response.dto.js';
import { LocationSetupDto } from '../dto/location-setup.dto.js';
import { OverviewAttentionService } from '../services/overview-attention.service.js';

@ApiTags('Overview')
@Controller('locations/:locationId/overview')
export class OverviewController {
  constructor(
    private readonly overview: OverviewAttentionService,
    private readonly locations: LocationService,
  ) {}

  @ApiOperation({ summary: 'Read items that need attention today' })
  @ApiOkResponse({ type: ApiResponse(AttentionResponseDto) })
  @Permissions(Read(Claim.BOOKING))
  @Get('attention')
  async attention(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<AttentionResponseDto>> {
    const location = await this.locations.findById(locationId);
    const scope = {
      booking: hasPermission(token, Read(Claim.BOOKING), locationId, true),
      locationSettings: hasPermission(token, Write(Claim.LOCATION_SETTINGS), locationId, true),
      review: hasPermission(token, Read(Claim.REVIEW), locationId, true),
      inventory: hasPermission(token, Read(Claim.INVENTORY), locationId, true),
      staff: hasPermission(token, Write(Claim.STAFF), locationId, true),
      loyalty: hasPermission(token, Read(Claim.LOYALTY), location.brandId),
      billing: hasPermission(token, Read(Claim.BILLING), location.brandId),
    };
    return BaseResponseDto.success(
      new AttentionResponseDto(await this.overview.attention(locationId, scope)),
    );
  }

  @ApiOperation({ summary: 'Read location setup progress' })
  @ApiOkResponse({ type: ApiResponse(LocationSetupDto) })
  @Permissions(Read(Claim.BOOKING))
  @Get('setup')
  async setup(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<LocationSetupDto>> {
    const includeSms = hasPermission(
      token,
      Write(Claim.LOCATION_SETTINGS),
      locationId,
      true,
    );
    return BaseResponseDto.success(await this.overview.setup(locationId, includeSms));
  }
}
