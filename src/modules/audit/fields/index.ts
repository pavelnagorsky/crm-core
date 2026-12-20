import type { FieldType } from '../utils/diff-fields.js';
import { BOOKING_AUDIT_FIELDS } from '../../bookings/fields/booking.fields.js';
import { CLIENT_AUDIT_FIELDS } from '../../clients/fields/client.fields.js';
import { STAFF_AUDIT_FIELDS } from '../../staff/fields/staff.fields.js';
import { SERVICE_AUDIT_FIELDS } from '../../services/fields/service.fields.js';
import { SERVICE_BUNDLE_AUDIT_FIELDS } from '../../services/fields/service-bundle.fields.js';
import { SERVICE_CATEGORY_AUDIT_FIELDS } from '../../services/fields/service-category.fields.js';
import { BUSINESS_AUDIT_FIELDS } from '../../brand/fields/business.fields.js';
import { PRICE_LEVEL_AUDIT_FIELDS } from './price-level.fields.js';
import { PRICE_RULE_AUDIT_FIELDS } from './price-rule.fields.js';
import { SERVICE_PRICE_CHANGE_AUDIT_FIELDS } from './service-price-change.fields.js';
import { PRODUCT_AUDIT_FIELDS } from '../../products/fields/product.fields.js';
import { LOCATION_AUDIT_FIELDS } from '../../location/fields/location.fields.js';
import { CALENDAR_AUDIT_FIELDS } from '../../calendar/fields/calendar.fields.js';
import { GROUP_SESSION_AUDIT_FIELDS } from '../../group-sessions/fields/group-session.fields.js';
import { REVIEW_AUDIT_FIELDS } from '../../reviews/fields/review.fields.js';
import {
  ABONEMENT_SETTINGS_AUDIT_FIELDS,
  ABONEMENT_TEMPLATE_AUDIT_FIELDS,
} from '../../loyalty-abonements/fields/loyalty.fields.js';
import { BONUS_PROGRAM_AUDIT_FIELDS } from '../../loyalty-bonuses/fields/bonus-program.fields.js';
import { MAILING_CAMPAIGN_AUDIT_FIELDS } from '../../mailings/fields/mailing-campaign.fields.js';
import { MAILING_SCENARIO_AUDIT_FIELDS } from '../../mailings/fields/mailing-scenario.fields.js';

const allFields = [
  ...BOOKING_AUDIT_FIELDS,
  ...CLIENT_AUDIT_FIELDS,
  ...STAFF_AUDIT_FIELDS,
  ...SERVICE_AUDIT_FIELDS,
  ...SERVICE_BUNDLE_AUDIT_FIELDS,
  ...SERVICE_CATEGORY_AUDIT_FIELDS,
  ...PRICE_LEVEL_AUDIT_FIELDS,
  ...PRICE_RULE_AUDIT_FIELDS,
  ...SERVICE_PRICE_CHANGE_AUDIT_FIELDS,
  ...BUSINESS_AUDIT_FIELDS,
  ...PRODUCT_AUDIT_FIELDS,
  ...LOCATION_AUDIT_FIELDS,
  ...CALENDAR_AUDIT_FIELDS,
  ...GROUP_SESSION_AUDIT_FIELDS,
  ...REVIEW_AUDIT_FIELDS,
  ...ABONEMENT_TEMPLATE_AUDIT_FIELDS,
  ...ABONEMENT_SETTINGS_AUDIT_FIELDS,
  ...BONUS_PROGRAM_AUDIT_FIELDS,
  ...MAILING_SCENARIO_AUDIT_FIELDS,
  ...MAILING_CAMPAIGN_AUDIT_FIELDS,
];

export const AUDIT_FIELD_TYPES: Record<string, FieldType> = Object.fromEntries(
  allFields.filter((f) => f.type).map((f) => [String(f.key), f.type!]),
);

export const AUDIT_FIELD_I18N: Record<string, string> = Object.fromEntries(
  allFields.filter((f) => f.i18n).map((f) => [String(f.key), f.i18n!]),
);
