import { Controller, Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ApiResponse } from '../../../../shared/dto/api-response.dto.js';
import { BaseResponseDto } from '../../../../shared/dto/base-response.dto.js';
import { PublicRateLimit } from '../../../../shared/decorators/public-rate-limit.decorator.js';
import { Claim } from '../../../access/enums/claim.enum.js';
import { Write } from '../../../access/utils/permission.js';
import { Permissions } from '../../../auth/decorators/permissions.decorator.js';
import { certificateLookupBrief } from '../rules/certificate-lookup-brief.rules.js';
import { CertificateLookupRequestDto } from '../dto/certificate-lookup-request.dto.js';
import { CertificateLookupDto } from '../dto/certificate-lookup.dto.js';
import { CertificateLookupService } from '../services/certificate-lookup.service.js';

@ApiTags('Loyalty')
@Controller('locations/:locationId/certificates')
export class CertificateLookupController {
  constructor(private readonly lookups: CertificateLookupService) {}

  @ApiOperation({
    summary: 'Look up a gift certificate for a payment',
    description:
      'By its code. With orderId or bookingId: maxAmount, WRONG_SCOPE and the client of the order. 404 CERTIFICATE_NOT_FOUND.',
  })
  @ApiOkResponse({ type: ApiResponse(CertificateLookupDto) })
  @Permissions([
    Write(Claim.ORDER),
    Write(Claim.BOOKING),
    Write(Claim.BOOKING_OWN),
  ])
  @PublicRateLimit()
  @Get('lookup')
  async lookup(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Query() query: CertificateLookupRequestDto,
  ): Promise<BaseResponseDto<CertificateLookupDto>> {
    const result = await this.lookups.lookup(locationId, query);
    return BaseResponseDto.success({
      certificate: certificateLookupBrief(result.certificate),
      usable: result.unusableReason === null,
      unusableReason: result.unusableReason,
      maxAmount: result.maxAmount,
      linkOnPayment: result.linkOnPayment,
      linkedToOtherClient: result.linkedToOtherClient,
    });
  }
}
