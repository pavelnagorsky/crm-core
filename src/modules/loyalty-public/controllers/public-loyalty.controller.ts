import { Controller, Get, Header, Param, ParseUUIDPipe } from '@nestjs/common';
import {
  ApiHeader,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { PublicRateLimit } from '../../../shared/decorators/public-rate-limit.decorator.js';
import { StrictRateLimit } from '../../../shared/decorators/strict-rate-limit.decorator.js';
import { ApiResponse } from '../../../shared/dto/api-response.dto.js';
import { BaseResponseDto } from '../../../shared/dto/base-response.dto.js';
import { LoyaltyFacade } from '../../loyalty/loyalty.facade.js';
import { PublicCertificateCheckDto } from '../dto/public-certificate-check.dto.js';
import { PublicCertificateDto } from '../dto/public-certificate.dto.js';
import { PublicLoyaltyMeDto } from '../dto/public-loyalty-me.dto.js';
import { PhoneTokenHeader } from '../decorators/phone-token-header.decorator.js';
import { PublicLoyaltyService } from '../services/public-loyalty.service.js';

@ApiTags('Public loyalty')
@Controller('public')
export class PublicLoyaltyController {
  constructor(
    private readonly loyalty: LoyaltyFacade,
    private readonly publicLoyalty: PublicLoyaltyService,
  ) {}

  @ApiOperation({
    summary: 'Check a gift certificate code',
    description:
      'A code typed in the booking form. Only the status, balance and last day are shown: no client and no number. A code that is no certificate of the brand is 404 CERTIFICATE_NOT_FOUND.',
  })
  @ApiOkResponse({ type: ApiResponse(PublicCertificateCheckDto) })
  @ApiNotFoundResponse({ description: 'CERTIFICATE_NOT_FOUND' })
  @StrictRateLimit()
  @Get('locations/:locationId/certificates/:code')
  @Header('Cache-Control', 'no-store')
  async check(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Param('code') code: string,
  ): Promise<BaseResponseDto<PublicCertificateCheckDto>> {
    const check = await this.loyalty.checkPublicCode(locationId, code);
    return BaseResponseDto.success(PublicCertificateCheckDto.fromCheck(check));
  }

  @ApiOperation({
    summary: 'List the gift certificates of a confirmed phone',
    description: 'Certificates linked to the phone and valid at the location.',
  })
  @ApiHeader({
    name: 'X-Phone-Token',
    required: true,
    description:
      'phoneToken from the confirm of the phone verification, kept by the form',
  })
  @ApiOkResponse({ type: ApiResponse(PublicLoyaltyMeDto) })
  @ApiUnauthorizedResponse({
    description: 'PHONE_TOKEN_INVALID: the form deletes the token',
  })
  @PublicRateLimit()
  @Get('locations/:locationId/loyalty/me')
  @Header('Cache-Control', 'no-store')
  async me(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @PhoneTokenHeader() phoneToken: string | undefined,
  ): Promise<BaseResponseDto<PublicLoyaltyMeDto>> {
    return BaseResponseDto.success(
      await this.publicLoyalty.me(locationId, phoneToken),
    );
  }

  @ApiOperation({
    summary: 'Get a public gift certificate page',
    description: 'By the token of its link.',
  })
  @ApiOkResponse({ type: ApiResponse(PublicCertificateDto) })
  @ApiNotFoundResponse({ description: 'CERTIFICATE_NOT_FOUND' })
  @PublicRateLimit()
  @Get('certificates/:token')
  @Header('Cache-Control', 'no-store')
  async page(
    @Param('token') token: string,
  ): Promise<BaseResponseDto<PublicCertificateDto>> {
    return BaseResponseDto.success(await this.publicLoyalty.page(token));
  }
}
