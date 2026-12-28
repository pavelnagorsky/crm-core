import {
  Body,
  Controller,
  Header,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiForbiddenResponse,
  ApiGoneResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiTooManyRequestsResponse,
} from '@nestjs/swagger';
import { BookingVisibility } from '@prisma/client';
import type { Request } from 'express';
import { PublicRateLimit } from '../../../shared/decorators/public-rate-limit.decorator.js';
import { ApiResponse } from '../../../shared/dto/api-response.dto.js';
import { BaseResponseDto } from '../../../shared/dto/base-response.dto.js';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { clientIp } from '../../../shared/http/request-context.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { BookingPageLinksService } from '../../booking-channels/services/booking-page-links.service.js';
import { BillingFacade } from '../../billing/billing.facade.js';
import { LocationService } from '../../location/services/location.service.js';
import { ConfirmPhoneCodeResponseDto } from '../dto/confirm-phone-code-response.dto.js';
import { ConfirmPhoneCodeDto } from '../dto/confirm-phone-code.dto.js';
import { PhoneVerificationResponseDto } from '../dto/phone-verification-response.dto.js';
import { StartPhoneVerificationDto } from '../dto/start-phone-verification.dto.js';
import { PhoneCodePurpose } from '../enums/phone-code-purpose.enum.js';
import { PhoneTokenService } from '../services/phone-token.service.js';
import { PhoneVerificationService } from '../services/phone-verification.service.js';

@ApiTags('Phone verification')
@Controller('public/locations/:locationId/phone-verifications')
@PublicRateLimit()
export class PublicPhoneVerificationController {
  constructor(
    private readonly verifications: PhoneVerificationService,
    private readonly tokens: PhoneTokenService,
    private readonly locations: LocationService,
    private readonly billing: BillingFacade,
    private readonly pages: BookingPageLinksService,
  ) {}

  @ApiOperation({
    summary: 'Send a phone verification code',
    description:
      'An SMS code to confirm the phone of an online booking or to open «Мои записи» (purpose). Without verificationId, within the pause after the last SMS, the newest live code of the phone at this location is returned as CODE_SENT without a new SMS (a reloaded page). PHONE_CODE_TOO_EARLY only when there is no such code.',
  })
  @ApiOkResponse({ type: ApiResponse(PhoneVerificationResponseDto) })
  @ApiNotFoundResponse({ description: 'Location not found' })
  @ApiForbiddenResponse({
    description:
      'The location takes no online bookings; for GUEST_PAGE, it has no published page',
  })
  @ApiTooManyRequestsResponse({
    description: 'PHONE_CODE_TOO_EARLY, payload { resendAt }',
  })
  @Post()
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  async start(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Body() dto: StartPhoneVerificationDto,
    @Req() req: Request,
  ): Promise<BaseResponseDto<PhoneVerificationResponseDto>> {
    await this.assertServed(locationId, dto.purpose);
    const result = await this.verifications.start({
      locationId,
      phone: dto.phone,
      verificationId: dto.verificationId,
      purpose: dto.purpose,
      ip: clientIp(req),
    });
    return BaseResponseDto.success(
      PhoneVerificationResponseDto.fromResult(result),
    );
  }

  @ApiOperation({
    summary: 'Confirm a phone with the SMS code',
    description:
      'Answers with a phone token. Confirmed on the Klendo site it opens the data of the phone in every brand, on any other site (the widget) only in the brand of the location. A phone confirmed before may confirm again.',
  })
  @ApiOkResponse({ type: ApiResponse(ConfirmPhoneCodeResponseDto) })
  @ApiBadRequestResponse({
    description: 'PHONE_CODE_INVALID, payload { attemptsLeft }',
  })
  @ApiGoneResponse({
    description:
      'PHONE_CODE_EXPIRED: expired, replaced, out of attempts or unknown',
  })
  @ApiNotFoundResponse({ description: 'Location not found' })
  @Post(':verificationId/confirm')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  async confirm(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Param('verificationId', ParseUUIDPipe) verificationId: string,
    @Body() dto: ConfirmPhoneCodeDto,
    @Req() req: Request,
  ): Promise<BaseResponseDto<ConfirmPhoneCodeResponseDto>> {
    const { brandId } = await this.locations.getBookingSettings(locationId);
    await this.verifications.confirm({
      locationId,
      verificationId,
      phone: dto.phone,
      code: dto.code,
    });
    return BaseResponseDto.success({
      verified: true,
      phoneToken: this.tokens.issue({
        phone: dto.phone,
        brandId,
        origin: req.headers.origin,
      }),
    });
  }

  private async assertServed(
    locationId: string,
    purpose: PhoneCodePurpose,
  ): Promise<void> {
    const { brandId, bookingVisibility } =
      await this.locations.findById(locationId);
    const isServed =
      purpose === PhoneCodePurpose.GUEST_PAGE
        ? (await this.pages.pathsByLocation([locationId])).has(locationId)
        : bookingVisibility !== BookingVisibility.PRIVATE;
    if (!isServed)
      throw new AppException(
        ErrorCode.BOOKING_NOT_AVAILABLE,
        HttpStatus.FORBIDDEN,
      );
    if (!(await this.billing.isOnlineBookingOpen(brandId)))
      throw new AppException(
        ErrorCode.ONLINE_BOOKING_UNAVAILABLE,
        HttpStatus.FORBIDDEN,
      );
  }
}
