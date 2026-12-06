import type { Brand } from '@prisma/client';
import type { FieldDescriptor } from '../../audit/interfaces/field-descriptor.interface.js';

export const BUSINESS_AUDIT_FIELDS: FieldDescriptor<Brand>[] = [
  { key: 'name' },
  { key: 'logoFileId' },
  { key: 'legalName' },
  { key: 'taxId' },
  { key: 'legalAddress' },
];
