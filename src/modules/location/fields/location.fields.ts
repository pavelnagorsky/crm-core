import type {
  BusinessType,
  Location,
  PersonTerm,
  Prisma,
  ResourceTerm,
} from '@prisma/client';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import type { FieldDescriptor } from '../../audit/interfaces/field-descriptor.interface.js';
import { defaultFormat } from '../../audit/utils/diff-fields.js';
import { businessTypeEntry } from '../rules/business-type.rules.js';
import {
  PERSON_TERM_FORMS,
  RESOURCE_TERM_FORMS,
} from '../terms/constants/term-forms.constants.js';

export const LOCATION_AUDIT_FIELDS: FieldDescriptor<Location>[] = [
  { key: 'name' },
  {
    key: 'businessType',
    // Labels live in the business type registry, not in the audit locale.
    format: (value) =>
      businessTypeEntry(value as BusinessType | null)?.label ??
      defaultFormat(value),
  },
  {
    key: 'personTerm',
    format: (value) =>
      value
        ? PERSON_TERM_FORMS[value as PersonTerm].plural
        : 'по виду деятельности',
  },
  {
    key: 'resourceTerm',
    format: (value) =>
      value
        ? RESOURCE_TERM_FORMS[value as ResourceTerm].plural
        : 'по виду деятельности',
  },
  { key: 'city' },
  { key: 'addressLine' },
  { key: 'phone' },
  { key: 'instagram' },
  { key: 'telegram' },
  { key: 'whatsapp' },
  { key: 'website' },
  { key: 'bookingSlug' },
  { key: 'googleReviewUrl' },
  { key: 'yandexReviewUrl' },
  { key: 'reviewsEnabled', i18n: 'booleanValue' },
  { key: 'advanceBookingWindowDays' },
  { key: 'slotIntervalMinutes' },
  { key: 'minimumBookingNoticeMinutes' },
  { key: 'waitlistCutoffMinutes' },
  { key: 'bookingVisibility', i18n: 'bookingVisibility' },
  { key: 'isBookingConfirmationRequired', i18n: 'booleanValue' },
  { key: 'clientChangesEnabled', i18n: 'booleanValue' },
  { key: 'clientChangeNoticeMinutes' },
  { key: 'anyStaffEnabled', i18n: 'booleanValue' },
  { key: 'anyStaffRule' },
  {
    key: 'priceRoundingStep',
    format: (value) => MoneyUtils.format(value as Prisma.Decimal),
  },
  { key: 'paymentTrackingMode', i18n: 'paymentTrackingMode' },
];
