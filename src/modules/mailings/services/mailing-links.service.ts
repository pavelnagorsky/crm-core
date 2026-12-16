import { HttpStatus, Injectable } from '@nestjs/common';
import { DatabaseService } from '../../../database/database.service.js';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { BookingPageLinksService } from '../../booking-channels/services/booking-page-links.service.js';
import { isShortLinkCode } from '../../client-notifications/rules/sms-link.rules.js';
import { LocationService } from '../../location/services/location.service.js';
import { PromotionPublicService } from '../../pricing/services/promotion-public.service.js';
import { MailingLinkDto } from '../dto/mailing-link.dto.js';
import { resolveMailingLink } from '../rules/mailing-link.rules.js';

/** `/r/<code>` of a mailing message (docs/mailings-api.md, section 6). */
@Injectable()
export class MailingLinksService {
  constructor(
    private readonly db: DatabaseService,
    private readonly links: BookingPageLinksService,
    private readonly locations: LocationService,
    private readonly promotions: PromotionPublicService,
  ) {}

  /**
   * Where the link leads now: its booking page or another published page of the location, the
   * service, staff and promotion while it has not expired and the promotion is live. 404
   * MAILING_LINK_NOT_FOUND for an unknown code or a location without a published page.
   */
  async resolve(code: string): Promise<MailingLinkDto> {
    const link = isShortLinkCode(code)
      ? await this.db.mailingLink.findUnique({ where: { code } })
      : null;
    if (!link) throw this.notFound();
    const locale = (await this.locations.getLocalesByIds([link.locationId])).get(link.locationId);
    if (!locale) throw this.notFound();
    const now = new Date();
    const path =
      (link.bookingPageId ? await this.links.pathFor(link.bookingPageId, link.locationId) : null) ??
      (await this.links.pathsByLocation([link.locationId])).get(link.locationId)?.path ??
      null;
    const promotion =
      link.priceRuleId && link.expiresAt > now
        ? (
            await this.promotions.listForMailings(
              link.locationId,
              TimeUtils.zonedDateStr(now, locale.timezone),
            )
          ).find((option) => option.id === link.priceRuleId)
        : undefined;
    const resolved = resolveMailingLink(
      link,
      path,
      promotion ? { id: promotion.id, code: promotion.promoCode } : null,
      now,
    );
    if (!resolved) throw this.notFound();
    return resolved;
  }

  private notFound(): AppException {
    return new AppException(ErrorCode.MAILING_LINK_NOT_FOUND, HttpStatus.NOT_FOUND);
  }
}
