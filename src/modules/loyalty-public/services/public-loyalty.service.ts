import { HttpStatus, Injectable } from '@nestjs/common';
import { BookingVisibility } from '@prisma/client';
import { FileResponseDto } from '../../../shared/dto/file-response.dto.js';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { BookingPagesService } from '../../booking-channels/services/booking-pages.service.js';
import { BrandService } from '../../brand/services/brand.service.js';
import { ClientsService } from '../../clients/services/clients.service.js';
import { LocationService } from '../../location/services/location.service.js';
import { LoyaltyAccountStatus } from '../../loyalty/enums/loyalty-account-status.enum.js';
import { LoyaltyAccountWithLocations } from '../../loyalty/interfaces/loyalty-account-with-locations.interface.js';
import { LoyaltyFacade } from '../../loyalty/loyalty.facade.js';
import { PhoneTokenService } from '../../phone-verification/services/phone-token.service.js';
import { PublicCertificateLocationDto } from '../dto/public-certificate-location.dto.js';
import { PublicCertificateDto } from '../dto/public-certificate.dto.js';
import { PublicLoyaltyCertificateDto } from '../dto/public-loyalty-certificate.dto.js';
import { PublicLoyaltyMeDto } from '../dto/public-loyalty-me.dto.js';

/** Certificates as guests see them: by link, and by a confirmed phone (docs/loyalty-stage1-api.md, section 7). */
@Injectable()
export class PublicLoyaltyService {
  constructor(
    private readonly loyalty: LoyaltyFacade,
    private readonly locations: LocationService,
    private readonly brands: BrandService,
    private readonly bookingPages: BookingPagesService,
    private readonly clients: ClientsService,
    private readonly phoneTokens: PhoneTokenService,
  ) {}

  /** The page of a certificate by the token of its link; 404 CERTIFICATE_NOT_FOUND. */
  async page(token: string, now = new Date()): Promise<PublicCertificateDto> {
    const account = await this.loyalty.findByPublicToken(token);
    if (!account?.code)
      throw new AppException(
        ErrorCode.CERTIFICATE_NOT_FOUND,
        HttpStatus.NOT_FOUND,
      );
    const brand = await this.brands.findPublicProfile(account.brandId);
    const status = this.pageStatus(account, now);
    return {
      code: this.loyalty.formatCode(account.code),
      name: account.name,
      status,
      expiringSoon: this.loyalty.isExpiringSoon({ ...account, status }, now),
      initialAmount: MoneyUtils.format(account.initialAmount),
      balance: MoneyUtils.format(account.balance),
      currency: account.currency,
      validUntil: TimeUtils.dateOnlyStr(account.validUntil),
      forServices: account.forServices,
      forProducts: account.forProducts,
      terms: account.terms,
      brand: {
        name: brand.name,
        logo: brand.logoFile
          ? FileResponseDto.fromEntity(brand.logoFile)
          : null,
      },
      locations: await this.validLocations(account),
    };
  }

  /** Certificates of the client with the confirmed phone that can be named in a booking at the location. */
  async me(
    locationId: string,
    phoneToken: string | undefined,
  ): Promise<PublicLoyaltyMeDto> {
    const phone = await this.phoneTokens.resolve(phoneToken);
    const { brandId } = await this.locations.getBookingSettings(locationId);
    const client = await this.clients.findByPhoneForBooking(brandId, phone);
    if (!client) return { certificates: [] };
    const accounts = await this.loyalty.findUsableForClient(
      brandId,
      client.id,
      locationId,
    );
    const now = new Date();
    return {
      certificates: accounts.flatMap((account) =>
        account.code ? [this.listed(account, account.code, now)] : [],
      ),
    };
  }

  private listed(
    account: LoyaltyAccountWithLocations,
    code: string,
    now: Date,
  ): PublicLoyaltyCertificateDto {
    return {
      code: this.loyalty.formatCode(code),
      name: account.name,
      balance: MoneyUtils.format(account.balance),
      initialAmount: MoneyUtils.format(account.initialAmount),
      currency: account.currency,
      validUntil: TimeUtils.dateOnlyStr(account.validUntil),
      expiringSoon: this.loyalty.isExpiringSoon(account, now),
    };
  }

  /** The stored status, EXPIRED once the last day has passed even before the hourly job runs. */
  private pageStatus(
    account: LoyaltyAccountWithLocations,
    now: Date,
  ): LoyaltyAccountStatus {
    const pastLastDay =
      TimeUtils.dateOnlyStr(account.validUntil) <
      this.loyalty.accountDay(account, now);
    return account.status === LoyaltyAccountStatus.ACTIVE && pastLastDay
      ? LoyaltyAccountStatus.EXPIRED
      : account.status;
  }

  private async validLocations(
    account: LoyaltyAccountWithLocations,
  ): Promise<PublicCertificateLocationDto[]> {
    const brandLocations = (
      await this.locations.listByBrand(account.brandId)
    ).filter((location) =>
      this.loyalty.isValidAtLocation(account, location.id),
    );
    const slugs = await this.bookingPages.publishedSlugsByLocation(
      brandLocations
        .filter(
          (location) => location.bookingVisibility === BookingVisibility.PUBLIC,
        )
        .map((location) => location.id),
    );
    return brandLocations.map((location) => ({
      id: location.id,
      name: location.name,
      city: location.city,
      addressLine: location.addressLine,
      phone: location.phone,
      bookingPageSlug: slugs.get(location.id) ?? null,
    }));
  }
}
