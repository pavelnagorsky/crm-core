import {
  Body,
  Controller,
  Delete,
  Param,
  ParseEnumPipe,
  ParseUUIDPipe,
  Put,
  Req,
} from '@nestjs/common';
import {
  ApiConflictResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';
import type { Request } from 'express';
import { ApiResponse } from '../../../../shared/dto/api-response.dto.js';
import { BaseResponseDto } from '../../../../shared/dto/base-response.dto.js';
import { clientIp } from '../../../../shared/http/request-context.js';
import { Claim } from '../../../access/enums/claim.enum.js';
import { Write } from '../../../access/utils/permission.js';
import { Auth } from '../../../auth/decorators/auth.decorator.js';
import { Permissions } from '../../../auth/decorators/permissions.decorator.js';
import { TokenPayload } from '../../../auth/decorators/token-payload.decorator.js';
import { TokenPayloadDto } from '../../../auth/dto/token-payload.dto.js';
import { BrandSubscriptionResponseDto } from '../../dto/brand-subscription-response.dto.js';
import { RenewalAgreementDto } from '../../dto/renewal-agreement.dto.js';
import { RENEWAL_PURPOSES } from '../../renewals/constants/renewal-purposes.js';
import type { RenewalPurpose } from '../../renewals/interfaces/renewal-purpose.type.js';
import { AutoRenewalService } from '../../renewals/services/auto-renewal.service.js';
import { BrandSubscriptionQueryService } from '../services/brand-subscription-query.service.js';

@ApiTags('Subscription')
@Controller('brands/:brandId/subscription')
@Auth()
export class BrandAutoRenewalController {
  constructor(
    private readonly renewals: AutoRenewalService,
    private readonly query: BrandSubscriptionQueryService,
  ) {}

  @Put('auto-renewal/:purpose')
  @Permissions(Write(Claim.BILLING))
  @ApiOperation({
    summary: 'Switch auto-renewal on',
    description:
      'With the saved card of the business. Also agrees to new terms when problem is TERMS_CHANGED.',
  })
  @ApiParam({ name: 'purpose', enum: RENEWAL_PURPOSES })
  @ApiOkResponse({ type: ApiResponse(BrandSubscriptionResponseDto) })
  @ApiConflictResponse({
    description:
      'RENEWAL_NO_CARD, RENEWAL_NOT_AVAILABLE. PAYMENT_QUOTE_CHANGED: the next charge is not expectedAmount any more',
  })
  async enable(
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Param('purpose', new ParseEnumPipe(RENEWAL_PURPOSES))
    purpose: RenewalPurpose,
    @Body() dto: RenewalAgreementDto,
    @TokenPayload() { sub: userId }: TokenPayloadDto,
    @Req() req: Request,
  ): Promise<BaseResponseDto<BrandSubscriptionResponseDto>> {
    await this.renewals.enable(brandId, purpose, {
      ...dto,
      userId,
      ip: clientIp(req),
    });
    return this.details(brandId);
  }

  @Delete('auto-renewal/:purpose')
  @Permissions(Write(Claim.BILLING))
  @ApiOperation({
    summary: 'Switch auto-renewal off',
    description: 'What is paid stays. The card is deleted with the last one.',
  })
  @ApiParam({ name: 'purpose', enum: RENEWAL_PURPOSES })
  @ApiOkResponse({ type: ApiResponse(BrandSubscriptionResponseDto) })
  async disable(
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Param('purpose', new ParseEnumPipe(RENEWAL_PURPOSES))
    purpose: RenewalPurpose,
    @TokenPayload() { sub: userId }: TokenPayloadDto,
  ): Promise<BaseResponseDto<BrandSubscriptionResponseDto>> {
    await this.renewals.disable(brandId, purpose, userId);
    return this.details(brandId);
  }

  @Delete('card')
  @Permissions(Write(Claim.BILLING))
  @ApiOperation({
    summary: 'Delete the saved card',
    description: 'All auto-renewal is switched off with it.',
  })
  @ApiOkResponse({ type: ApiResponse(BrandSubscriptionResponseDto) })
  async deleteCard(
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @TokenPayload() { sub: userId }: TokenPayloadDto,
  ): Promise<BaseResponseDto<BrandSubscriptionResponseDto>> {
    await this.renewals.deleteCard(brandId, userId);
    return this.details(brandId);
  }

  private async details(
    brandId: string,
  ): Promise<BaseResponseDto<BrandSubscriptionResponseDto>> {
    return BaseResponseDto.success(
      BrandSubscriptionResponseDto.fromEntity(
        await this.query.details(brandId),
      ),
    );
  }
}
