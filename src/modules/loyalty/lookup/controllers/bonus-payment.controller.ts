import { Controller, Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ApiResponse } from '../../../../shared/dto/api-response.dto.js';
import { BaseResponseDto } from '../../../../shared/dto/base-response.dto.js';
import { Claim } from '../../../access/enums/claim.enum.js';
import { Write } from '../../../access/utils/permission.js';
import { Permissions } from '../../../auth/decorators/permissions.decorator.js';
import { BonusPaymentInfoDto } from '../dto/bonus-payment-info.dto.js';
import { BonusPaymentRequestDto } from '../dto/bonus-payment-request.dto.js';
import { BonusPaymentLookupService } from '../services/bonus-payment-lookup.service.js';

@ApiTags('Loyalty')
@Controller('locations/:locationId/loyalty/bonus-payment')
export class BonusPaymentController {
  constructor(private readonly lookups: BonusPaymentLookupService) {}

  @ApiOperation({
    summary: 'Get the bonus payment options of a visit or sale',
    description:
      'For the payment window. Balance of the client, the most bonuses may pay (certificates aside) and why they cannot. bookingId or orderId (400 without both); 404 for an unknown one.',
  })
  @ApiOkResponse({ type: ApiResponse(BonusPaymentInfoDto) })
  @Permissions([Write(Claim.ORDER), Write(Claim.BOOKING), Write(Claim.BOOKING_OWN)])
  @Get()
  async info(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Query() query: BonusPaymentRequestDto,
  ): Promise<BaseResponseDto<BonusPaymentInfoDto>> {
    return BaseResponseDto.success(
      BonusPaymentInfoDto.from(await this.lookups.info(locationId, query)),
    );
  }
}
