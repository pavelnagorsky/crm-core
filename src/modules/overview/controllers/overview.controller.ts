import { Controller, Get, Param, ParseUUIDPipe } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ApiResponse } from '../../../shared/dto/api-response.dto.js';
import { BaseResponseDto } from '../../../shared/dto/base-response.dto.js';
import { Claim } from '../../access/enums/claim.enum.js';
import { Read } from '../../access/utils/permission.js';
import { Permissions } from '../../auth/decorators/permissions.decorator.js';
import { TokenPayload } from '../../auth/decorators/token-payload.decorator.js';
import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';
import { LocationService } from '../../location/services/location.service.js';
import { AttentionResponseDto } from '../dto/attention-response.dto.js';
import { OverviewAttentionService } from '../services/overview-attention.service.js';
import { attentionScope } from '../utils/attention-scope.js';

@ApiTags('Overview')
@Controller('locations/:locationId/overview')
export class OverviewController {
  constructor(
    private readonly overview: OverviewAttentionService,
    private readonly locations: LocationService,
  ) {}

  @ApiOperation({ summary: 'List items that need attention today' })
  @ApiOkResponse({ type: ApiResponse(AttentionResponseDto) })
  @Permissions(Read(Claim.BOOKING))
  @Get('attention')
  async attention(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<AttentionResponseDto>> {
    const location = await this.locations.findById(locationId);
    return BaseResponseDto.success(
      new AttentionResponseDto(
        await this.overview.attention(
          locationId,
          attentionScope(token, locationId, location.brandId),
        ),
      ),
    );
  }
}
