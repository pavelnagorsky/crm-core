import { BookingCancelledPayload } from '../../bookings/interfaces/booking-cancelled-payload.interface.js';
import { BookingCreatedPayload } from '../../bookings/interfaces/booking-created-payload.interface.js';
import { BookingDeletedPayload } from '../../bookings/interfaces/booking-deleted-payload.interface.js';
import { BookingStatusChangedPayload } from '../../bookings/interfaces/booking-status-changed-payload.interface.js';
import { BookingUpdatedPayload } from '../../bookings/interfaces/booking-updated-payload.interface.js';
import { BrandUpdatedPayload } from '../../brand/interfaces/brand-updated-payload.interface.js';
import { EntityAuditPayload } from './entity-audit-payload.interface.js';
import { BrandCreatedPayload } from '../../brand/interfaces/brand-created-payload.interface.js';
import { BrandDeletedPayload } from '../../brand/interfaces/brand-deleted-payload.interface.js';
import { LocationCreatedPayload } from '../../location/interfaces/location-created-payload.interface.js';
import { LocationUpdatedPayload } from '../../location/interfaces/location-updated-payload.interface.js';
import { LocationHoursUpdatedPayload } from '../../location/hours/interfaces/location-hours-updated-payload.interface.js';
import { LocationFeatureSwitchedPayload } from '../../location/interfaces/location-feature-switched-payload.interface.js';
import { LocationDeletedPayload } from '../../location/interfaces/location-deleted-payload.interface.js';
import { ClientBotAuditPayload } from '../../client-bot/interfaces/client-bot-audit-payload.interface.js';
import { ClientCreatedPayload } from '../../clients/interfaces/client-created-payload.interface.js';
import { ClientDeletedPayload } from '../../clients/interfaces/client-deleted-payload.interface.js';
import { ClientUpdatedPayload } from '../../clients/interfaces/client-updated-payload.interface.js';
import { ClientMailingsOptOutPayload } from '../../clients/interfaces/client-mailings-opt-out-payload.interface.js';
import { MailingCampaignAuditPayload } from '../../mailings/interfaces/mailing-campaign-audit-payload.interface.js';
import { MailingScenarioAuditPayload } from '../../mailings/interfaces/mailing-scenario-audit-payload.interface.js';
import { MailingSettingsAuditPayload } from '../../mailings/interfaces/mailing-settings-audit-payload.interface.js';
import { GroupSessionAuditPayload } from '../../group-sessions/interfaces/group-session-audit-payload.interface.js';
import { PaymentAuditPayload } from '../../payments/interfaces/payment-audit-payload.interface.js';
import { PayrollPeriodAuditPayload } from '../../payroll/periods/interfaces/payroll-period-audit-payload.interface.js';
import { PriceLevelCreatedPayload } from './price-level-created-payload.interface.js';
import { PriceLevelDeletedPayload } from './price-level-deleted-payload.interface.js';
import { PriceLevelUpdatedPayload } from './price-level-updated-payload.interface.js';
import { PriceLevelPricesFilledPayload } from './price-level-prices-filled-payload.interface.js';
import { PriceRuleCreatedPayload } from './price-rule-created-payload.interface.js';
import { PriceRuleStatePayload } from './price-rule-state-payload.interface.js';
import { PriceRuleUpdatedPayload } from './price-rule-updated-payload.interface.js';
import { ProductPackagingAuditPayload } from '../../products/interfaces/product-packaging-audit-payload.interface.js';
import { ProductsImportedPayload } from '../../product-import/interfaces/products-imported-payload.interface.js';
import { ReviewImportCompletedPayload } from '../../reviews/interfaces/review-import-completed-payload.interface.js';
import { ServiceBundleCreatedPayload } from '../../services/interfaces/service-bundle-created-payload.interface.js';
import { ServiceBundleDeletedPayload } from '../../services/interfaces/service-bundle-deleted-payload.interface.js';
import { ServiceBundleUpdatedPayload } from '../../services/interfaces/service-bundle-updated-payload.interface.js';
import { ServiceCategoryCreatedPayload } from '../../services/interfaces/service-category-created-payload.interface.js';
import { ServiceCategoryDeletedPayload } from '../../services/interfaces/service-category-deleted-payload.interface.js';
import { ServiceCategoryUpdatedPayload } from '../../services/interfaces/service-category-updated-payload.interface.js';
import { ServiceCreatedPayload } from '../../services/interfaces/service-created-payload.interface.js';
import { ServiceDeletedPayload } from '../../services/interfaces/service-deleted-payload.interface.js';
import { ServiceUpdatedPayload } from '../../services/interfaces/service-updated-payload.interface.js';
import { ServicePriceChangeAuditPayload } from './service-price-change-audit-payload.interface.js';
import { ProductPriceChangeAuditPayload } from './product-price-change-audit-payload.interface.js';
import { ServicePricesUpdatedPayload } from './service-prices-updated-payload.interface.js';
import { StaffCompensationUpdatedPayload } from '../../payroll/compensation/interfaces/staff-compensation-updated-payload.interface.js';
import { StaffCreatedPayload } from '../../staff/interfaces/staff-created-payload.interface.js';
import { StaffDeletedPayload } from '../../staff/interfaces/staff-deleted-payload.interface.js';
import { StaffEarningAuditPayload } from '../../payroll/earnings/interfaces/staff-earning-audit-payload.interface.js';
import { StaffPricesUpdatedPayload } from './staff-prices-updated-payload.interface.js';
import { StaffShiftsUpdatedPayload } from '../../staff/interfaces/staff-shifts-updated-payload.interface.js';
import { StaffUpdatedPayload } from '../../staff/interfaces/staff-updated-payload.interface.js';

// ─── Union ───────────────────────────────────────────────────────────────────

export type AuditPayload =
  | EntityAuditPayload
  | ClientBotAuditPayload
  | ProductPackagingAuditPayload
  | BookingCreatedPayload
  | BookingUpdatedPayload
  | BookingCancelledPayload
  | BookingStatusChangedPayload
  | BookingDeletedPayload
  | ClientCreatedPayload
  | ClientUpdatedPayload
  | ClientDeletedPayload
  | ClientMailingsOptOutPayload
  | MailingScenarioAuditPayload
  | MailingSettingsAuditPayload
  | MailingCampaignAuditPayload
  | StaffCreatedPayload
  | StaffUpdatedPayload
  | StaffDeletedPayload
  | StaffShiftsUpdatedPayload
  | StaffCompensationUpdatedPayload
  | StaffEarningAuditPayload
  | ServiceCreatedPayload
  | ServiceUpdatedPayload
  | ServiceDeletedPayload
  | ServiceCategoryCreatedPayload
  | ServiceCategoryUpdatedPayload
  | ServiceCategoryDeletedPayload
  | ServiceBundleCreatedPayload
  | ServiceBundleUpdatedPayload
  | ServiceBundleDeletedPayload
  | ServicePricesUpdatedPayload
  | StaffPricesUpdatedPayload
  | PriceLevelCreatedPayload
  | PriceLevelUpdatedPayload
  | PriceLevelDeletedPayload
  | PriceLevelPricesFilledPayload
  | PriceRuleCreatedPayload
  | PriceRuleUpdatedPayload
  | PriceRuleStatePayload
  | ServicePriceChangeAuditPayload
  | ProductPriceChangeAuditPayload
  | BrandUpdatedPayload
  | BrandCreatedPayload
  | BrandDeletedPayload
  | LocationCreatedPayload
  | LocationUpdatedPayload
  | LocationFeatureSwitchedPayload
  | LocationHoursUpdatedPayload
  | LocationDeletedPayload
  | PayrollPeriodAuditPayload
  | PaymentAuditPayload
  | GroupSessionAuditPayload
  | ReviewImportCompletedPayload
  | ProductsImportedPayload;
