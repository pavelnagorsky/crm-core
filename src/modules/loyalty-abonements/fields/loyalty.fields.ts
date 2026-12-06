import type { AbonementTemplate, Brand } from '@prisma/client';
import type { FieldDescriptor } from '../../audit/interfaces/field-descriptor.interface.js';

export const ABONEMENT_TEMPLATE_AUDIT_FIELDS: FieldDescriptor<AbonementTemplate>[] =
  [{ key: 'onSale', i18n: 'booleanValue' }];

export const ABONEMENT_SETTINGS_AUDIT_FIELDS: FieldDescriptor<Brand>[] = [
  { key: 'abonementNoShowWritesOff', i18n: 'booleanValue' },
];
