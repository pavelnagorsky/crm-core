import {
  certificateColumns,
  certificateValidUntilOf,
} from '../../loyalty/rules/certificate-columns.rules.js';
import { HttpStatus, Injectable } from '@nestjs/common';
import { BookingVisibility } from '@prisma/client';
import { FileResponseDto } from '../../../shared/dto/file-response.dto.js';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { BookingPageLinksService } from '../../booking-channels/services/booking-page-links.service.js';
import { BrandService } from '../../brand/services/brand.service.js';
import { ClientsService } from '../../clients/services/clients.service.js';
import { LocationService } from '../../location/services/location.service.js';
import { LoyaltyAccountStatus } from '../../loyalty/enums/loyalty-account-status.enum.js';
import { LoyaltyAccountWithLocations } from '../../loyalty/interfaces/loyalty-account-with-locations.interface.js';
import { Sold } from '../../loyalty/interfaces/sold.interface.js';
import { LoyaltyFacade } from '../../loyalty/loyalty.facade.js';
import { AbonementPublicReadsService } from '../../loyalty/services/abonement-public-reads.service.js';
import { PhoneTokenService } from '../../phone-verification/services/phone-token.service.js';
import { PublicCertificateLocationDto } from '../dto/public-certificate-location.dto.js';
import { PublicCertificateDto } from '../dto/public-certificate.dto.js';
import { PublicLoyaltyAbonementDto } from '../dto/public-loyalty-abonement.dto.js';
import { PublicLoyaltyCertificateDto } from '../dto/public-loyalty-certificate.dto.js';
import { PublicLoyaltyMeDto } from '../dto/public-loyalty-me.dto.js';
import { ClientBonusView } from '../../loyalty/services/client-bonus-view.service.js';

/** Certificates as guests see them: by link, and by a confirmed phone (docs/loyalty-stage1-api.md, section 7). */
@Injectable()
export class PublicLoyaltyService {
  constructor(
    private readonly loyalty: LoyaltyFacade,
    private readonly abonements: AbonementPublicReadsService,
    private readonly locations: LocationService,
    private readonly brands: BrandService,
    private readonly bookingLinks: BookingPageLinksService,
    private readonly clients: ClientsService,
    private readonly phoneTokens: PhoneTokenService,
    private readonly bonuses: ClientBonusView,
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
    const columns = certificateColumns(account);
    return {
      code: this.loyalty.formatCode(account.code),
      name: account.name,
      status,
      expiringSoon: this.loyalty.isExpiringSoon({ ...account, status }, now),
      initialAmount: MoneyUtils.format(account.initialAmount),
      balance: MoneyUtils.format(account.balance),
      currency: account.currency,
      validUntil: TimeUtils.dateOnlyStr(columns.validUntil),
      forServices: columns.forServices,
      forProducts: columns.forProducts,
      terms: columns.terms,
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
    const { brandId } = await this.locations.getBookingSettings(locationId);
    const phone = await this.phoneTokens.resolve(phoneToken, brandId);
    const client = await this.clients.findByPhoneForBooking(brandId, phone);
    if (!client) return { certificates: [], abonements: [], bonus: null, level: null };
    const [accounts, abonements, bonuses] = await Promise.all([
      this.loyalty.findUsableForClient(brandId, client.id, [locationId]),
      this.abonements.usableForClient(brandId, client.id, [locationId]),
      this.bonuses.of(brandId, client.id),
    ]);
    const now = new Date();
    return {
      bonus: bonuses && { balance: bonuses.balance, burnOn: bonuses.burnOn },
      level: bonuses?.hasLevels ? bonuses.level : null,
      certificates: accounts.flatMap((account) =>
        account.code ? [this.listed(account, account.code, now)] : [],
      ),
      abonements: abonements.map(
        ({ reserved: _, locationIds: __, ...abonement }): PublicLoyaltyAbonementDto =>
          abonement,
      ),
    };
  }

  private listed(
    account: Sold<LoyaltyAccountWithLocations>,
    code: string,
    now: Date,
  ): PublicLoyaltyCertificateDto {
    return {
      code: this.loyalty.formatCode(code),
      name: account.name,
      balance: MoneyUtils.format(account.balance),
      initialAmount: MoneyUtils.format(account.initialAmount),
      currency: account.currency,
      validUntil: TimeUtils.dateOnlyStr(certificateValidUntilOf(account)),
      expiringSoon: this.loyalty.isExpiringSoon(account, now),
    };
  }

  /** The stored status, EXPIRED once the last day has passed even before the hourly job runs. */
  private pageStatus(
    account: Sold<LoyaltyAccountWithLocations>,
    now: Date,
  ): LoyaltyAccountStatus {
    const pastLastDay =
      TimeUtils.dateOnlyStr(certificateValidUntilOf(account)) <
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
    const links = await this.bookingLinks.pathsByLocation(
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
      bookingPagePath: links.get(location.id)?.path ?? null,
    }));
  }
}
