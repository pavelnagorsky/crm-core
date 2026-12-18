import type { Staff } from '@prisma/client';
import type { FieldDescriptor } from '../../audit/interfaces/field-descriptor.interface.js';

export const STAFF_AUDIT_FIELDS: FieldDescriptor<Staff>[] = [
  { key: 'name' },
  { key: 'kind', i18n: 'staffKind' },
  { key: 'roleTitle' },
  { key: 'description' },
  { key: 'phone' },
  { key: 'email' },
  { key: 'status', i18n: 'staffStatus' },
  { key: 'employmentType', i18n: 'employmentType' },
  { key: 'taxId' },
  { key: 'employeeNumber' },
  { key: 'payoutMethod', i18n: 'payoutMethod' },
  { key: 'payoutNote' },
  { key: 'avatarFileId' },
  { key: 'priceLevelId' },
  { key: 'onlineBooking', i18n: 'booleanValue' },
];
