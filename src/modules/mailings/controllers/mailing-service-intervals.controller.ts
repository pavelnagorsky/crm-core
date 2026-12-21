import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Put, Query } from '@nestjs/common';
import { ApiNoContentResponse, ApiNotFoundResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ApiResponse } from '../../../shared/dto/api-response.dto.js';
import { BaseResponseDto } from '../../../shared/dto/base-response.dto.js';
import { Claim } from '../../access/enums/claim.enum.js';
import { Read, Write } from '../../access/utils/permission.js';
import { auditActorFromToken } from '../../audit/utils/audit-actor-from-token.js';
import { Permissions } from '../../auth/decorators/permissions.decorator.js';
import { TokenPayload } from '../../auth/decorators/token-payload.decorator.js';
import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';
import { MailingServiceIntervalsRequestDto } from '../dto/mailing-service-intervals-request.dto.js';
import { MailingServiceIntervalsDto } from '../dto/mailing-service-intervals.dto.js';
import { UpdateMailingServiceIntervalsDto } from '../dto/update-mailing-service-intervals.dto.js';
import { MailingServiceIntervalsService } from '../services/mailing-service-intervals.service.js';

@ApiTags('Mailings')
@Controller('brands/:brandId/mailings/service-intervals')
export class MailingServiceIntervalsController {
  constructor(private readonly intervals: MailingServiceIntervalsService) {}

  @ApiOperation({
    summary: 'List the repeat reminder intervals of services',
    description: 'Services of a location, in catalog order.',
  })
  @ApiOkResponse({ type: ApiResponse(MailingServiceIntervalsDto) })
  @ApiNotFoundResponse({ description: 'The location is not an active location of the brand' })
  @Permissions(Read(Claim.MAILING))
  @Get()
  async list(
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Query() query: MailingServiceIntervalsRequestDto,
  ): Promise<BaseResponseDto<MailingServiceIntervalsDto>> {
    return BaseResponseDto.success(await this.intervals.list(brandId, query.locationId));
  }

  @ApiOperation({
    summary: 'Save the repeat reminder intervals of services',
    description:
      'Up to 500 services of a location. One transaction; each changed service gets its own service.updated with the audit.',
  })
  @ApiNoContentResponse()
  @ApiNotFoundResponse({ description: 'The location or a service is not of the brand' })
  @Permissions(Write(Claim.MAILING))
  @Put()
  @HttpCode(HttpStatus.NO_CONTENT)
  async update(
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Body() dto: UpdateMailingServiceIntervalsDto,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<void> {
    await this.intervals.update(brandId, dto, auditActorFromToken(token, brandId));
  }
}
