import { Injectable } from '@nestjs/common';
import { LocationService } from '../../location/services/location.service.js';
import { LoyaltyFacade } from '../../loyalty/loyalty.facade.js';
import { SendCertificateDto } from '../dto/send-certificate.dto.js';
import { CertificateSendResult } from '../../client-notifications/loyalty/interfaces/certificate-send-result.interface.js';
import {
  assertSendable,
  assertSendContacts,
} from '../rules/certificate-send.rules.js';
import { CertificateNoticesService } from '../../client-notifications/loyalty/services/certificate-notices.service.js';
import { CertificateReadService } from './certificate-read.service.js';

/** The «Отправить» action: the link to a typed phone and address, from the location of the administrator. */
@Injectable()
export class CertificateSendService {
  constructor(
    private readonly locations: LocationService,
    private readonly reads: CertificateReadService,
    private readonly notices: CertificateNoticesService,
    private readonly loyalty: LoyaltyFacade,
  ) {}

  /** Whether SMS are connected at the location. 404 for an unknown location. */
  async channels(locationId: string): Promise<{ sms: boolean }> {
    await this.locations.findById(locationId);
    return { sms: await this.notices.smsReady(locationId) };
  }

  /**
   * The link by each given channel. Only an ACTIVE certificate of the brand of the location;
   * 409 SMS_NOT_CONNECTED for a phone without a connection, and then the email does not go either.
   * The number and the address are not saved and create no client.
   */
  async send(
    locationId: string,
    accountId: string,
    dto: SendCertificateDto,
  ): Promise<CertificateSendResult> {
    assertSendContacts(dto);
    const location = await this.locations.findById(locationId);
    const row = await this.reads.findRow(location.brandId, accountId);
    assertSendable(row, this.loyalty.accountDay(row, new Date()));
    return this.notices.sendLink(row, locationId, dto);
  }
}
