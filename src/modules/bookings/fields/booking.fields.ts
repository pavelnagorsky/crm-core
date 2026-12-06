import { type Booking } from '@prisma/client';
import type { FieldDescriptor } from '../../audit/interfaces/field-descriptor.interface.js';

export const BOOKING_AUDIT_FIELDS: FieldDescriptor<Booking>[] = [
  { key: 'isCustomTime' },
  { key: 'startAt', type: 'datetime' },
  { key: 'endAt', type: 'datetime' },
  { key: 'clientFirstName' },
  { key: 'clientLastName' },
  { key: 'clientPhone' },
  { key: 'clientEmail' },
  { key: 'notes' },
  { key: 'internalNotes' },
  { key: 'trafficSource', i18n: 'trafficSource' },
  { key: 'trafficSourceDetail' },
];
