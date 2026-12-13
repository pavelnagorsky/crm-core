import type { Client } from '@prisma/client';
import type { FieldDescriptor } from '../../audit/interfaces/field-descriptor.interface.js';

export const CLIENT_AUDIT_FIELDS: FieldDescriptor<Client>[] = [
  { key: 'firstName' },
  { key: 'lastName' },
  { key: 'phone' },
  { key: 'email' },
  { key: 'birthDate', type: 'date' },
  { key: 'gender' },
  { key: 'notes' },
  { key: 'bannedAt', type: 'datetime' },
  { key: 'banReason' },
  { key: 'acquisitionSource', i18n: 'trafficSource' },
  { key: 'acquisitionSourceDetail' },
  { key: 'servicesDiscountPercent' },
  { key: 'productsDiscountPercent' },
  { key: 'referredById' },
];
