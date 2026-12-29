import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { IFrontendConfig } from '../../../config/interfaces/frontend-config.interface.js';
import { BillingFacade } from '../../billing/billing.facade.js';
import { BookingPageLinksService } from '../../booking-channels/services/booking-page-links.service.js';
import { shortLinkOrigin } from '../../client-notifications/rules/sms-link.rules.js';
import { LocationService } from '../../location/services/location.service.js';
import { BonusProgramFacade } from '../../loyalty-bonuses/program/bonus-program.facade.js';
import { LoyaltyFacade } from '../../loyalty/loyalty.facade.js';
import { AbonementPublicReadsService } from '../../loyalty/services/abonement-public-reads.service.js';
import { BotGuest } from '../interfaces/bot-guest.interface.js';

/** «Мои записи и бонусы» on the site (docs/guest-page-api.md) for a person of a chat. */
@Injectable()
export class BotGuestPage {
  private readonly origin: string;

  constructor(
    private readonly links: BookingPageLinksService,
    private readonly billing: BillingFacade,
    private readonly locations: LocationService,
    private readonly program: BonusProgramFacade,
    private readonly abonements: AbonementPublicReadsService,
    private readonly loyalty: LoyaltyFacade,
    config: ConfigService,
  ) {
    this.origin = shortLinkOrigin(
      config.get<IFrontendConfig>('frontend')!.domain,
    );
  }

  /** The page with bonuses or abonements of this person; null when it would open empty or not at all. */
  async urlFor({ phone, client }: BotGuest): Promise<string | null> {
    // The page finds a client only by the phone, the bot also by a linked card.
    if (!phone || client?.phone !== phone) return null;
    const { brandId } = client;
    const url = await this.publicUrl(brandId);
    return url && (await this.hasLoyalty(brandId, client.id)) ? url : null;
  }

  /** The page of the salon for anybody; null: it is not open. */
  async publicUrl(brandId: string): Promise<string | null> {
    const [slug, isPaid] = await Promise.all([
      this.links.brandPageSlug(brandId),
      this.billing.isOnlineBookingOpen(brandId),
    ]);
    return slug && isPaid ? `${this.origin}/b/${slug}/my` : null;
  }

  private async hasLoyalty(
    brandId: string,
    clientId: string,
  ): Promise<boolean> {
    if (await this.program.isEnabled(brandId)) return true;
    const ids = (await this.locations.listByBrand(brandId)).map(({ id }) => id);
    const [abonements, certificates] = await Promise.all([
      this.abonements.usableForClient(brandId, clientId, ids),
      this.loyalty.findUsableForClient(brandId, clientId, ids),
    ]);
    return abonements.length > 0 || certificates.length > 0;
  }
}
