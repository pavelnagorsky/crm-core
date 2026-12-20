import type { GroupSeries } from '@prisma/client';
import type { FieldDescriptor } from '../../audit/interfaces/field-descriptor.interface.js';

/** Fields of the rule that need a format in the journal; the rest are written as text. */
export const GROUP_SESSION_AUDIT_FIELDS: FieldDescriptor<GroupSeries>[] = [
  { key: 'endsOn', type: 'date' },
];
