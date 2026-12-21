import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Header,
  Headers,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import {
  ApiConflictResponse,
  ApiForbiddenResponse,
  ApiHeader,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { ApiResponse } from '../../../shared/dto/api-response.dto.js';
import { BaseResponseDto } from '../../../shared/dto/base-response.dto.js';
import { Claim } from '../../access/enums/claim.enum.js';
import { hasPermission } from '../../access/utils/assert-permission.js';
import { Read, Write } from '../../access/utils/permission.js';
import { Permissions } from '../../auth/decorators/permissions.decorator.js';
import { OptionalAuth } from '../../auth/decorators/optional-auth.decorator.js';
import {
  OptionalTokenPayload,
} from '../../auth/decorators/optional-token-payload.decorator.js';
import {
  AbonementChoiceMode,
} from '../../pricing/engine/enums/abonement-choice-mode.enum.js';
import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';
import { BookingsFacade } from '../bookings.facade.js';
import { BookingSetupService } from '../services/setup/booking-setup.service.js';
import {
  BookingPricingRequestDto,
} from '../dto/booking-pricing-request.dto.js';
import {
  BookingPricingResponseDto,
} from '../dto/booking-pricing-response.dto.js';
import {
  BookingResolveRequestDto,
} from '../dto/booking-resolve-request.dto.js';
import {
  BookingResolveResponseDto,
} from '../dto/booking-resolve-response.dto.js';
import { BookingSetupResponseDto } from '../dto/booking-setup-response.dto.js';
import { locationTerms } from '../../location/terms/rules/location-terms.rules.js';
import { LocationService } from '../../location/services/location.service.js';
import { ReviewsFacade } from '../../reviews/reviews.facade.js';
import { BookingAccessService } from '../services/booking-access.service.js';
import {
  assertDiscountChoicePermission,
} from '../rules/discount-choice-permission.rules.js';
import {
  BookingSelectionService,
} from '../services/booking-selection.service.js';

/** The booking screen: services and staff, a partial selection and the price preview. */
@ApiTags('Bookings')
@Controller()
export class BookingSetupController {
  constructor(
    private readonly bookings: BookingsFacade,
    private readonly selection: BookingSelectionService,
    private readonly access: BookingAccessService,
    private readonly locations: LocationService,
    private readonly reviews: ReviewsFacade,
    private readonly setup: BookingSetupService,
  ) {}

  @ApiOperation({
    summary: 'Get the public booking setup',
    description: 'Public. Services, staff and products for the booking screen.',
  })
  @ApiOkResponse({ type: ApiResponse(BookingSetupResponseDto) })
  @Get('public/locations/:locationId/booking-setup')
  @Header('Cache-Control', 'no-store')
  async getBookingSetup(
    @Param('locationId', ParseUUIDPipe) locationId: string,
  ): Promise<BaseResponseDto<BookingSetupResponseDto>> {
    return BaseResponseDto.success(await this.bookingSetup(locationId, false));
  }

  @ApiOperation({
    summary:
      'Get the booking setup for the cabinet',
    description:
      'Services, staff and products for the cabinet booking dialog: the public booking setup plus price-list ranges. Same as GET /public/locations/{locationId}/booking-setup; every service and bundle also has listPriceFrom / listPriceTo - the price-list range by staff on the location today, without surcharges and promotions.',
  })
  @ApiOkResponse({ type: ApiResponse(BookingSetupResponseDto) })
  @ApiNotFoundResponse({ description: 'Location not found' })
  @Permissions([Read(Claim.BOOKING), Read(Claim.BOOKING_OWN)])
  @Get('locations/:locationId/booking-setup')
  @Header('Cache-Control', 'no-store')
  async getCabinetBookingSetup(
    @Param('locationId', ParseUUIDPipe) locationId: string,
  ): Promise<BaseResponseDto<BookingSetupResponseDto>> {
    return BaseResponseDto.success(await this.bookingSetup(locationId, true));
  }

  @ApiOperation({
    summary: 'Resolve available services and staff',
    description: 'Public. For a partial booking selection.',
  })
  @ApiOkResponse({ type: ApiResponse(BookingResolveResponseDto) })
  @Post('public/locations/:locationId/booking-resolve')
  async resolveBooking(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Body() dto: BookingResolveRequestDto,
  ): Promise<BaseResponseDto<BookingResolveResponseDto>> {
    return BaseResponseDto.success(
      BookingResolveResponseDto.fromResult(
        await this.setup.resolveBookingSelection(locationId, dto),
      ),
    );
  }

  @ApiOperation({
    summary: 'Preview the price of a booking',
    description:
      'Public. With promotions and the client discount (docs/pricing-stage4-api.md). A token that may book in the location (booking or booking.own write) makes it the booking dialog: channel ADMIN, clientId, items[].promotion, internal titles and eligible/ineligible menus. Otherwise channel ONLINE and the client is found by clientPhone.',
  })
  @ApiOkResponse({ type: ApiResponse(BookingPricingResponseDto) })
  @ApiNotFoundResponse({
    description:
      'Location, service, or product not found; BOOKING_CLIENT_NOT_FOUND: clientId is not a client of the brand; bookingId is not a booking of the location',
  })
  @ApiConflictResponse({
    description:
      'PROMOTION_NOT_APPLICABLE { lineIndex, ruleId, reason }: the discount picked for a line does not apply to it. ABONEMENT_NOT_APPLICABLE { lineIndex, accountId, reason }: the abonement picked for a line (ACCOUNT) does not fit it; reason NO_FREE_VISITS, NOT_CLIENT_SHARE, LEVEL, FROZEN, ENDS_BEFORE or NOT_COVERED (not in the abonement, a fixed-price bundle, no such active abonement of the client)',
  })
  @ApiForbiddenResponse({
    description:
      'clientId, bookingId, items[].promotion or items[].abonement ACCOUNT without a cabinet token; a promotion mode other than AUTO without sale.price.override:write',
    type: ForbiddenException,
  })
  @ApiHeader({
    name: 'X-Phone-Token',
    required: false,
    description:
      'Online: phoneToken of the confirmed phone. With the same number as clientPhone the lines go by the guest abonements (docs/loyalty-stage3-api.md, section 9); without it no abonement applies',
  })
  @OptionalAuth()
  @Post('public/locations/:locationId/pricing')
  async priceBooking(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Body() dto: BookingPricingRequestDto,
    @OptionalTokenPayload() tokenPayload: TokenPayloadDto | null,
    @Headers('x-phone-token') phoneToken: string | undefined,
  ): Promise<BaseResponseDto<BookingPricingResponseDto>> {
    const token = tokenPayload ?? undefined;
    const cabinet =
      hasPermission(token, Write(Claim.BOOKING), locationId) ||
      hasPermission(token, Write(Claim.BOOKING_OWN), locationId);
    const promotions = [
      ...(dto.items?.map((item) => item.promotion) ?? []),
      ...(dto.products?.map((product) => product.promotion) ?? []),
    ];
    const pickedAccount = dto.items?.some(
      (item) => item.abonement?.mode === AbonementChoiceMode.ACCOUNT,
    );
    if (
      !cabinet &&
      (dto.clientId ||
        dto.bookingId ||
        promotions.some(Boolean) ||
        pickedAccount)
    )
      throw new ForbiddenException('Access denied');
    assertDiscountChoicePermission(token, locationId, promotions);
    const pricing = await this.selection.price(locationId, dto, {
      cabinet,
      canReadPurchaseCost:
        cabinet && hasPermission(token, Read(Claim.INVENTORY), locationId),
      // A master booking for themselves is ranked first, as on manual creation.
      ownStaffId:
        cabinet && token
          ? await this.access.createStaffId(token, locationId)
          : undefined,
      phoneToken: cabinet ? undefined : phoneToken,
    });
    return BaseResponseDto.success(
      BookingPricingResponseDto.fromResult(pricing),
    );
  }

  /** The booking setup with staff review summaries; `listPrices` for the cabinet. */
  private async bookingSetup(
    locationId: string,
    listPrices: boolean,
  ): Promise<BookingSetupResponseDto> {
    const [setup, settings] = await Promise.all([
      this.bookings.getBookingSetup(locationId, { listPrices }),
      this.locations.getBookingSettings(locationId),
    ]);
    const staffSummaries = settings.reviewsEnabled
      ? await this.reviews.getStaffSummaries(
          locationId,
          setup.staff.map((staff) => staff.id),
        )
      : undefined;
    return BookingSetupResponseDto.fromEntity(
      setup,
      locationTerms(settings),
      staffSummaries,
    );
  }
}
