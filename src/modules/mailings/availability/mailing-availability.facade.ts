import { Injectable } from '@nestjs/common';
import { MailingCampaignStatus } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { MAILING_AVAILABLE_CAMPAIGN_DAYS } from '../constants/mailing.constants.js';

const DAY_MS = 86_400_000;

/**
 * Whether a brand sends mailings at all (docs/mailings-api.md, section 6): the booking management
 * page shows «Не получать рассылки» only then. A low module with no imports, so booking channels
 * read it without the mailing machinery.
 */
@Injectable()
export class MailingAvailabilityFacade {
  constructor(private readonly db: DatabaseService) {}

  /** A scenario of the brand is on, or a one-off mailing went out in the last 90 days. */
  async available(brandId: string, now = new Date()): Promise<boolean> {
    const [scenario, campaign] = await Promise.all([
      this.db.mailingScenario.findFirst({
        where: { brandId, enabled: true },
        select: { id: true },
      }),
      this.db.mailingCampaign.findFirst({
        where: {
          brandId,
          status: MailingCampaignStatus.SENT,
          sentAt: {
            gte: new Date(now.getTime() - MAILING_AVAILABLE_CAMPAIGN_DAYS * DAY_MS),
          },
        },
        select: { id: true },
      }),
    ]);
    return scenario !== null || campaign !== null;
  }
}
