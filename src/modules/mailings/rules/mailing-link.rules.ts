import { MailingScenarioType } from '@prisma/client';
import { MAILING_UTM_MEDIUM, MAILING_UTM_SOURCE } from '../constants/mailing.constants.js';
import { MailingResolvedLink } from '../interfaces/mailing-resolved-link.interface.js';

/** `utm_campaign` of a mailing link: the scenario, or `campaign-<id>`. */
export function mailingUtmCampaign(
  source: { scenario: MailingScenarioType } | { campaignId: string },
): string {
  return 'scenario' in source ? source.scenario.toLowerCase() : `campaign-${source.campaignId}`;
}

/**
 * Where a mailing link leads (docs/mailings-api.md, section 6). `path` leads to the location in the
 * published page of the link, or in another published page of the location; null when there is
 * none (404).
 * An expired link opens the page without a choice; a promotion that is no longer live is
 * dropped.
 */
export function resolveMailingLink(
  link: {
    serviceId: string | null;
    staffId: string | null;
    utmCampaign: string;
    expiresAt: Date;
  },
  path: string | null,
  promotion: { id: string; code: string | null } | null,
  now: Date,
): MailingResolvedLink | null {
  if (path === null) return null;
  const utm = { source: MAILING_UTM_SOURCE, medium: MAILING_UTM_MEDIUM, campaign: link.utmCampaign };
  if (link.expiresAt <= now)
    return { path, serviceId: null, staffId: null, promotion: null, utm };
  return { path, serviceId: link.serviceId, staffId: link.staffId, promotion, utm };
}
