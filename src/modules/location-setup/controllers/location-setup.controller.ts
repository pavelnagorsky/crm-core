import {
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseEnumPipe,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import {
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';
import { ApiResponse } from '../../../shared/dto/api-response.dto.js';
import { BaseResponseDto } from '../../../shared/dto/base-response.dto.js';
import { Claim } from '../../access/enums/claim.enum.js';
import { hasPermission } from '../../access/utils/assert-permission.js';
import { Read, Write } from '../../access/utils/permission.js';
import { Permissions } from '../../auth/decorators/permissions.decorator.js';
import { TokenPayload } from '../../auth/decorators/token-payload.decorator.js';
import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';
import { LocationSetupResponseDto } from '../dto/location-setup-response.dto.js';
import { SetupRecommendation } from '../enums/setup-recommendation.enum.js';
import { LocationSetupService } from '../services/location-setup.service.js';

@ApiTags('Location setup')
@Controller('locations/:locationId/setup')
export class LocationSetupController {
  constructor(private readonly setup: LocationSetupService) {}

  @ApiOperation({
    summary: 'Get the setup state of a location',
    description:
      'The launch steps, the booking page readiness and recommendations.',
  })
  @ApiOkResponse({ type: ApiResponse(LocationSetupResponseDto) })
  @Permissions(Read(Claim.BOOKING))
  @Get()
  async read(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<LocationSetupResponseDto>> {
    const includeSms = hasPermission(
      token,
      Write(Claim.LOCATION_SETTINGS),
      locationId,
      true,
    );
    return BaseResponseDto.success(
      await this.setup.read(locationId, includeSms),
    );
  }

  @ApiOperation({
    summary: 'Dismiss a setup recommendation',
    description: 'A brand recommendation is dismissed for every location.',
  })
  @ApiParam({
    name: 'recommendation',
    enum: SetupRecommendation,
    enumName: 'SetupRecommendation',
  })
  @ApiNoContentResponse()
  @Permissions(Write(Claim.LOCATION_SETTINGS))
  @HttpCode(HttpStatus.NO_CONTENT)
  @Post('dismissals/:recommendation')
  async dismiss(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Param('recommendation', new ParseEnumPipe(SetupRecommendation))
    recommendation: SetupRecommendation,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<void> {
    await this.setup.dismiss(locationId, recommendation, token.sub);
  }

  @ApiOperation({ summary: 'Restore a dismissed setup recommendation' })
  @ApiParam({
    name: 'recommendation',
    enum: SetupRecommendation,
    enumName: 'SetupRecommendation',
  })
  @ApiNoContentResponse()
  @Permissions(Write(Claim.LOCATION_SETTINGS))
  @HttpCode(HttpStatus.NO_CONTENT)
  @Delete('dismissals/:recommendation')
  async restore(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Param('recommendation', new ParseEnumPipe(SetupRecommendation))
    recommendation: SetupRecommendation,
  ): Promise<void> {
    await this.setup.restore(locationId, recommendation);
  }
}
