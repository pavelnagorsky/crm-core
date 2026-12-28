import { HttpStatus, Injectable } from '@nestjs/common';
import { soldAccount } from '../rules/loyalty-sale.rules.js';
import { Sold } from '../interfaces/sold.interface.js';
import { Prisma } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { LocationService } from '../../location/services/location.service.js';
import { LOYALTY_ACCOUNT_INCLUDE } from '../constants/loyalty-account.include.js';
import { LoyaltyAccountStatus } from '../enums/loyalty-account-status.enum.js';
import { LoyaltyAccountType } from '../enums/loyalty-account-type.enum.js';
import { PublicCertificateStatus } from '../enums/public-certificate-status.enum.js';
import { LoyaltyAccountWithLocations } from '../interfaces/loyalty-account-with-locations.interface.js';
import { PublicCertificateCheck } from '../interfaces/public-certificate-check.interface.js';
import { certificateToday } from '../rules/certificate-validity.rules.js';
import {
  CERTIFICATE_UNKNOWN_STATUS,
  publicCertificateStatus,
} from '../rules/public-certificate-status.rules.js';
import { LoyaltyAccountsService } from './loyalty-accounts.service.js';

type Tx = Prisma.TransactionClient;

/** What guests of online booking see and name: code check, booking code, certificates of a client. */
@Injectable()
export class LoyaltyPublicService {
  constructor(
    private readonly db: DatabaseService,
    private readonly accounts: LoyaltyAccountsService,
    private readonly locations: LocationService,
  ) {}

  /** The certificate of the brand of the location by a typed code; 404 CERTIFICATE_NOT_FOUND. */
  async check(
    locationId: string,
    code: string,
    now = new Date(),
  ): Promise<PublicCertificateCheck> {
    const { brandId } = await this.locations.getBookingSettings(locationId);
    const account = await this.accounts.findByCode(brandId, code);
    if (!account)
      throw new AppException(
        ErrorCode.CERTIFICATE_NOT_FOUND,
        HttpStatus.NOT_FOUND,
      );
    return { account, status: this.statusAt(account, locationId, now) };
  }

  /**
   * The code to store on a booking: normalized, of an ACTIVE certificate valid at the
   * location. Otherwise 409 CERTIFICATE_NOT_USABLE `{ status }`: the status, or NOT_FOUND for
   * a code that is no certificate of the brand.
   */
  async assertUsableForBooking(
    locationId: string,
    code: string,
    tx?: Tx,
    now = new Date(),
  ): Promise<string> {
    const { brandId } = await this.locations.getBookingSettings(locationId);
    const account = await this.accounts.findByCode(brandId, code, tx);
    const status = account
      ? this.statusAt(account, locationId, now)
      : CERTIFICATE_UNKNOWN_STATUS;
    if (!account?.code || status !== PublicCertificateStatus.ACTIVE)
      throw new AppException(
        ErrorCode.CERTIFICATE_NOT_USABLE,
        HttpStatus.CONFLICT,
        { status },
      );
    return account.code;
  }

  /** ACTIVE certificates linked to the client that are valid at one of the locations, soonest expiry first. */
  async usableForClient(
    brandId: string,
    clientId: string,
    locationIds: readonly string[],
    now = new Date(),
  ): Promise<Sold<LoyaltyAccountWithLocations>[]> {
    const linked = await this.db.loyaltyAccount.findMany({
      where: {
        brandId,
        clientId,
        type: LoyaltyAccountType.CERTIFICATE,
        status: LoyaltyAccountStatus.ACTIVE,
      },
      include: LOYALTY_ACCOUNT_INCLUDE,
      orderBy: [{ validUntil: 'asc' }, { issuedAt: 'asc' }],
    });
    return linked
      .filter((account) =>
        locationIds.some(
          (id) =>
            this.statusAt(account, id, now) === PublicCertificateStatus.ACTIVE,
        ),
      )
      .map(soldAccount);
  }

  private statusAt(
    account: LoyaltyAccountWithLocations,
    locationId: string,
    now: Date,
  ): PublicCertificateStatus {
    return publicCertificateStatus(
      account,
      locationId,
      certificateToday(now, soldAccount(account).timezone),
    );
  }
}
