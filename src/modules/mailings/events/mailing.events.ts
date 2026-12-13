import { MailingScenarioType } from '@prisma/client';
import { defineDomainEvent } from '../../domain-events/define-domain-event.js';

/**
 * Facts of the mailings module (docs/mailings-plan.md, section 7.1). No subscribers in the first
 * release: they are there for the bell, a Telegram bot and webhooks. Subjects:
 * `MAILING_SCENARIO`, `MAILING_SETTINGS` (brand id), `MAILING_CAMPAIGN`, `LOCATION`.
 */

/** A scenario was turned on or off, or its days, locations, text or promotions changed. */
export const MailingScenarioChanged = defineDomainEvent<{
  scenario: MailingScenarioType;
  enabled: boolean;
}>('mailing.scenario-changed');

/** The frequency cap of the brand changed. */
export const MailingSettingsChanged = defineDomainEvent<{
  frequencyDays: number;
}>('mailing.settings-changed');

/** A one-off mailing went into the SMS queue: every client got a message or a skip. */
export const MailingCampaignSent = defineDomainEvent<{
  campaignId: string;
  queued: number;
  skipped: number;
}>('mailing.campaign-sent');

/** A one-off mailing was planned for later. */
export const MailingCampaignScheduled = defineDomainEvent<{
  campaignId: string;
  scheduledAt: string;
}>('mailing.campaign-scheduled');

/** A planned one-off mailing was changed. */
export const MailingCampaignUpdated = defineDomainEvent<{
  campaignId: string;
}>('mailing.campaign-updated');

/** A planned one-off mailing was cancelled. */
export const MailingCampaignCancelled = defineDomainEvent<{
  campaignId: string;
}>('mailing.campaign-cancelled');

/** The daily scenario pass of a location ended with at least one message or skip. No audit. */
export const MailingScenarioPassDone = defineDomainEvent<{
  locationId: string;
  date: string;
  queued: number;
  skipped: number;
}>('mailing.scenario-pass-done');
